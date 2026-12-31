"""SSO (Single Sign-On) via Keycloak hosted login page.

Alur OIDC Authorization Code:

    FE  ──► GET /api/auth/sso/login?next=/dashboard
    BE       │
            ├─ generate state (CSRF protection), set HTTPOnly cookie
            └─ 302 → Keycloak /protocol/openid-connect/auth?...

    User  ─► login di halaman Keycloak (browser)
    KC     ─► 302 → /api/auth/sso/callback?code=...&state=...
    BE         │
               ├─ verifikasi state (cookie == query)
               ├─ POST ke token endpoint tukar code → tokens
               ├─ catat login_history
               └─ 302 → {FRONTEND_BASE_URL}/sso/callback#access_token=...

    FE  (SsoCallbackPage)
        └─ parse fragment → persistTokens() → navigate /dashboard

Dipakai oleh `app/modules/auth/router.py`.
"""
from __future__ import annotations

from app.common.http import safe_json_dict
import secrets
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException, Request, status

from app.core.config import settings


# Nama cookie state SSO. Beda dengan cookie sesi biasa karena
# domain/path/scope bisa dibatasi. Diset HTTPOnly supaya JS tidak bisa
# membaca/memodifikasi (anti-CSRF & anti-XSS).
SSO_STATE_COOKIE = "sinf_sso_state"
SSO_NEXT_COOKIE = "sinf_sso_next"

# Path cookie dibatasi ke endpoint SSO saja. Ikut settings.API_PREFIX supaya
# cookie tetap terkirim kalau prefix API diubah (mis. /api → /api/v1).
SSO_COOKIE_PATH = f"{settings.API_PREFIX}/auth/sso"


@dataclass(frozen=True)
class SsoConfig:
    """Konfigurasi turunan untuk satu request SSO.

    Disimpan sebagai dataclass agar tidak rebuild URL berkali-kali dan
    agar mudah di-mock di unit test.
    """

    client_id: str
    auth_endpoint: str
    token_endpoint: str
    redirect_uri: str
    frontend_base_url: str
    scope: str = "openid profile email"


def build_sso_config(request: Request | None = None) -> SsoConfig:
    """Susun konfigurasi SSO. Pakai env kalau ada, fallback ke request
    headers (Host) untuk path relatif di belakang reverse-proxy.

    - `SSO_REDIRECT_URI`  : URL callback BE yang didaftarkan di Keycloak
    - `FRONTEND_BASE_URL` : origin FE yang akan menerima token via fragment
    """
    redirect_uri = settings.SSO_REDIRECT_URI
    if not redirect_uri and request is not None:
        scheme = request.headers.get("x-forwarded-proto") or request.url.scheme
        host = request.headers.get("x-forwarded-host") or (
            request.headers.get("host") or request.url.netloc
        )
        if host:
            redirect_uri = f"{scheme}://{host}{SSO_COOKIE_PATH}/callback"

    frontend_base = settings.FRONTEND_BASE_URL
    if not frontend_base and request is not None:
        referer = request.headers.get("referer")
        if referer:
            # Pakai origin dari Referer agar FE & BE bisa beda host.
            from urllib.parse import urlparse
            parsed = urlparse(referer)
            if parsed.scheme and parsed.netloc:
                frontend_base = f"{parsed.scheme}://{parsed.netloc}"

    if not frontend_base:
        # Fallback terakhir: pakai CORS_ORIGINS pertama.
        origins = settings.cors_origin_list
        if origins and origins != ["*"]:
            frontend_base = origins[0]

    if not redirect_uri:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "SSO_REDIRECT_URI belum dikonfigurasi. Set di .env atau "
                "pastikan request memiliki Host/X-Forwarded-Host."
            ),
        )
    if not frontend_base:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "FRONTEND_BASE_URL belum dikonfigurasi dan tidak bisa "
                "di-infer dari request. Set di .env."
            ),
        )

    return SsoConfig(
        client_id=settings.KEYCLOAK_CLIENT_ID,
        auth_endpoint=settings.keycloak_auth_endpoint,
        token_endpoint=settings.token_endpoint,
        redirect_uri=redirect_uri,
        frontend_base_url=frontend_base.rstrip("/"),
    )


def generate_state() -> str:
    """Token CSRF. Cukup panjang untuk tidak ke-brute-force."""
    return secrets.token_urlsafe(32)


def build_authorization_url(cfg: SsoConfig, state: str) -> str:
    """Bentuk URL authorize Keycloak (OIDC)."""
    params = {
        "client_id": cfg.client_id,
        "redirect_uri": cfg.redirect_uri,
        "response_type": "code",
        "scope": cfg.scope,
        "state": state,
    }
    return f"{cfg.auth_endpoint}?{urlencode(params)}"


async def exchange_code_for_tokens(
    cfg: SsoConfig, code: str
) -> dict[str, Any]:
    """Tukar authorization code → token Keycloak.

    Raise HTTPException 502 kalau Keycloak mengembalikan error.
    """
    data = {
        "grant_type": "authorization_code",
        "client_id": cfg.client_id,
        "code": code,
        "redirect_uri": cfg.redirect_uri,
    }
    if settings.KEYCLOAK_CLIENT_SECRET:
        data["client_secret"] = settings.KEYCLOAK_CLIENT_SECRET

    async with httpx.AsyncClient(timeout=10.0) as client:
        res = await client.post(
            cfg.token_endpoint,
            data=data,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    if res.status_code != 200:
        # Jangan bocor detail internal ke user. Catat ke log, lempar generic.
        try:
            err = res.json()
        except Exception:
            err = {"error": res.text[:200]}
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=(
                err.get("error_description")
                or err.get("error")
                or "Gagal menukar authorization code dengan Keycloak."
            ),
        )
    return safe_json_dict(res)


async def backchannel_logout(refresh_token: str) -> bool:
    """Invalidate refresh_token di Keycloak (back-channel logout RFC 7009).

    Keycloak men-support endpoint POST /protocol/openid-connect/logout
    dengan grant_type=refresh_token. Sukses kalau 200/204, gagal selain itu.
    Best-effort: caller tidak boleh gagal hanya karena Keycloak menolak —
    sesi lokal FE akan di-bersihkan oleh /sso/logout-callback.
    """
    data = {
        "client_id": settings.KEYCLOAK_CLIENT_ID,
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
    }
    if settings.KEYCLOAK_CLIENT_SECRET:
        data["client_secret"] = settings.KEYCLOAK_CLIENT_SECRET

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(
                settings.keycloak_logout_endpoint,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        return res.status_code in (200, 204)
    except Exception:
        return False


def build_end_session_url(
    cfg: SsoConfig, post_logout_redirect_uri: str
) -> str:
    """Bentuk URL Keycloak end-session (OIDC RP-Initiated Logout).

    Browser akan diarahkan ke URL ini, Keycloak terminate SSO session,
    lalu redirect balik ke `post_logout_redirect_uri`. Disimpan di SsoConfig
    agar state konsisten dengan flow SSO lain.
    """
    params: dict[str, str] = {
        "client_id": cfg.client_id,
        "post_logout_redirect_uri": post_logout_redirect_uri,
    }
    return f"{settings.keycloak_logout_endpoint}?{urlencode(params)}"


def is_safe_next_url(next_url: str, allowed_origins: list[str]) -> bool:
    """Cegah open-redirect: `next` hanya boleh ke origin yang sama dengan
    FE (atau relatif path). Return True kalau aman dipakai.
    """
    if not next_url:
        return False
    # Relative path (mulai dengan "/", bukan "//") — aman selama bukan
    # protocol-relative URL.
    if next_url.startswith("/") and not next_url.startswith("//"):
        return True
    # Absolute URL: harus cocok dengan salah satu origin FE.
    from urllib.parse import urlparse
    try:
        parsed = urlparse(next_url)
    except Exception:
        return False
    if not parsed.scheme or not parsed.netloc:
        return False
    candidate = f"{parsed.scheme}://{parsed.netloc}"
    for origin in allowed_origins:
        if origin == "*" or origin == candidate:
            return True
    return False
