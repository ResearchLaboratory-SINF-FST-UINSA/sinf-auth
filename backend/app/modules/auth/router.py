import re
import logging
import httpx
import jwt
from fastapi import APIRouter, HTTPException, status, Depends, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession
from app.common.dependencies import get_db, get_current_user
from app.common.http import safe_json_dict
from app.core.config import settings
from app.core.logging import get_logger
from app.modules.auth.schemas import (
    LoginRequest,
    RegisterRequest,
    RequestPasswordReset,
    ConfirmPasswordReset,
    ClaimRoleRequest,
    RefreshRequest,
    ResendOtpRequest,
)
from app.modules.auth.service import AuthService
from app.modules.auth.sso import (
    SSO_COOKIE_PATH,
    SSO_NEXT_COOKIE,
    SSO_STATE_COOKIE,
    backchannel_logout,
    build_authorization_url,
    build_end_session_url,
    build_sso_config,
    exchange_code_for_tokens,
    generate_state,
    is_safe_next_url,
)
from app.modules.users.service import UserService
from app.modules.users.repository import UserRepository
from app.modules.auth.schemas import LogoutRequest, VerifyOTPRequest
from sqlalchemy import select, or_


logger = get_logger(__name__)


router = APIRouter()

@router.post("/login")
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    # 1. Cari user di database lokal (bisa login via username ATAU email)
    from app.modules.users.models import User

    stmt = select(User).where(
        or_(User.username == payload.username, User.email == payload.username)
    )
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username/email atau password salah"
        )

    if not user.is_email_verified or user.status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun belum aktif atau email belum diverifikasi"
        )

    # 2. Selalu gunakan username asli yang terdaftar di Keycloak
    data = {
        "client_id": settings.KEYCLOAK_CLIENT_ID,
        "grant_type": "password",
        "username": user.username,  # Pasti sesuai dengan username Keycloak
        "password": payload.password,
        "scope": "openid profile email",
    }
    if settings.KEYCLOAK_CLIENT_SECRET:
        data["client_secret"] = settings.KEYCLOAK_CLIENT_SECRET

    async with httpx.AsyncClient() as client:
        res = await client.post(
            settings.token_endpoint,
            data=data,
            headers={"Content-Type": "application/x-www-form-urlencoded"}
        )

    if res.status_code != 200:
        error_info = safe_json_dict(res)
        # Print ke log console untuk debugging
        print(f"Keycloak Login Error: {error_info}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=error_info.get("error_description", error_info.get("error", "Autentikasi gagal"))
        )

    # 3. Catat login history. Best-effort: kalau DB write gagal, login
    #    tetap dianggap sukses — user tidak boleh ditolak hanya karena
    #    tabel audit sedang bermasalah.
    try:
        # IP: prefer X-Forwarded-For (di belakang proxy/load balancer)
        # sebelum fallback ke client.host. Empty string dianggap None.
        xff = request.headers.get("x-forwarded-for", "")
        ip = xff.split(",")[0].strip() if xff else None
        if not ip and request.client:
            ip = request.client.host
        device = (request.headers.get("user-agent") or "")[:100]
        await UserRepository(db).add_login_history(
            user_id=user.id, ip_address=ip, device=device
        )
    except Exception:
        logger.exception(
            "Gagal catat login_history (user=%s). Login tetap dilanjutkan.",
            user.username,
        )

    return safe_json_dict(res)

@router.post("/refresh")
async def refresh_token(payload: RefreshRequest):
    # Proxy grant_type=refresh_token ke Keycloak. FE tidak boleh hit
    # Keycloak langsung karena confidential client butuh client_secret
    # yang tidak boleh bocor ke browser.
    data = {
        "client_id": settings.KEYCLOAK_CLIENT_ID,
        "grant_type": "refresh_token",
        "refresh_token": payload.refresh_token,
    }
    if settings.KEYCLOAK_CLIENT_SECRET:
        data["client_secret"] = settings.KEYCLOAK_CLIENT_SECRET

    async with httpx.AsyncClient() as client:
        res = await client.post(
            settings.token_endpoint,
            data=data,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    if res.status_code != 200:
        error_info = safe_json_dict(res)
        # Print ke log console untuk debugging
        print(f"Keycloak Refresh Error: {error_info}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=error_info.get("error_description", error_info.get("error", "Refresh gagal")),
        )

    return safe_json_dict(res)

@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_db)):
    service = AuthService(db)
    return await service.register(payload)

@router.get("/check-email")
async def check_email_availability(email: str, db: AsyncSession = Depends(get_db)):
    """Cek ketersediaan email untuk pendaftaran. Tidak autenticate — endpoint
    publik supaya halaman register bisa kasih info real-time saat user mengetik."""
    if not email or len(email) > 254:
        return {"available": False, "reason": "invalid", "message": "Format email tidak valid."}
    # Validasi format dasar agar tidak dipakai sebagai enum endpoint.
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return {"available": False, "reason": "invalid", "message": "Format email tidak valid."}
    from app.modules.users.models import User
    stmt = select(User.id).where(User.email == email).limit(1)
    res = await db.execute(stmt)
    taken = res.scalar_one_or_none() is not None
    return {
        "available": not taken,
        "reason": "taken" if taken else "free",
        "message": "Email sudah terdaftar." if taken else "Email tersedia.",
    }

@router.get("/check-username")
async def check_username_availability(username: str, db: AsyncSession = Depends(get_db)):
    """Cek ketersediaan username untuk pendaftaran. Publik, rate-limit idealnya
    di-handle nginx/ingress (tidak di sini agar konsisten dengan check-email)."""
    from app.modules.users.models import User
    if not username:
        return {"available": False, "reason": "invalid", "message": "Username tidak boleh kosong."}
    if len(username) < 3 or len(username) > 50:
        return {"available": False, "reason": "invalid", "message": "Username harus 3–50 karakter."}
    if not re.match(r"^[a-zA-Z0-9._-]+$", username):
        return {"available": False, "reason": "invalid", "message": "Username hanya boleh huruf, angka, titik, strip."}
    stmt = select(User.id).where(
        or_(User.username == username, User.email == username)
    ).limit(1)
    res = await db.execute(stmt)
    taken = res.scalar_one_or_none() is not None
    return {
        "available": not taken,
        "reason": "taken" if taken else "free",
        "message": "Username sudah dipakai." if taken else "Username tersedia.",
    }

@router.post("/password/forgot")
async def forgot_password(payload: RequestPasswordReset, db: AsyncSession = Depends(get_db)):
    service = AuthService(db)
    return await service.request_password_reset(payload.email)

@router.post("/password/reset")
async def reset_password(payload: ConfirmPasswordReset, db: AsyncSession = Depends(get_db)):
    service = AuthService(db)
    return await service.confirm_password_reset(payload)

@router.post("/claim-role")
async def claim_role(
    payload: ClaimRoleRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    service = UserService(db)
    return await service.submit_role_claim(
        keycloak_id=current_user["sub"],
        role_id=payload.role_id,
        reason=payload.reason,
        supporting_doc_url=payload.supporting_doc_url
    )



@router.post("/verify-otp")
async def verify_registration_otp(payload: VerifyOTPRequest, db: AsyncSession = Depends(get_db)):
    service = AuthService(db)
    return await service.verify_registration_otp(payload.email, payload.otp_code)

@router.post("/resend-otp")
async def resend_otp(payload: ResendOtpRequest, db: AsyncSession = Depends(get_db)):
    """Kirim ulang kode OTP aktivasi akun atau reset password.

    Untuk 'register' dan 'reset' keduanya: cari user, generate OTP baru,
    invalidasi OTP lama (jika sebelumnya ditahan oleh tipe yang sama), dan
    kirim email. Kalau email tidak terdaftar, return 200 dengan pesan umum
    supaya tidak bocor daftar user (anti-enumeration). Rate-limit idealnya
    dipasang di nginx/ingress, bukan di sini."""
    service = AuthService(db)
    return await service.resend_otp(payload.email, payload.purpose)


# =============================================================================
# Logout — invalidate refresh_token (back-channel) + return Keycloak
# end-session URL (front-channel) supaya SSO session ikut terminate.
# =============================================================================

@router.post("/logout")
async def logout(payload: LogoutRequest, request: Request):
    """Logout dari aplikasi DAN dari Keycloak SSO.

    Langkah:
    1. Back-channel: kalau `refresh_token` diberikan, minta Keycloak
       invalidate via POST /protocol/openid-connect/logout. Best-effort —
       gagal di sini tidak menggagalkan logout lokal.
    2. Front-channel: bangun URL Keycloak end-session dengan
       `post_logout_redirect_uri={FRONTEND_BASE_URL}/sso/logout-callback`.
       FE navigate ke URL itu, Keycloak terminate SSO session, lalu redirect
       balik ke FE untuk clear state lokal.
    """
    cfg = build_sso_config(request)
    next_url = (
        payload.next
        if payload.next and is_safe_next_url(payload.next, settings.cors_origin_list)
        else "/login"
    )

    # 1. Back-channel: invalidate refresh_token di Keycloak.
    if payload.refresh_token:
        ok = await backchannel_logout(payload.refresh_token)
        if ok:
            logger.info("logout: refresh_token invalidated at Keycloak")
        else:
            # Bukan error fatal — FE masih bisa lanjut ke front-channel
            # untuk terminate SSO session. refresh_token yang "stale" akan
            # expired sendiri atau ditolak pada penggunaan berikutnya.
            logger.warning(
                "logout: Keycloak back-channel logout gagal; "
                "front-channel tetap dijalankan"
            )

    # 2. Front-channel: bangun URL Keycloak end-session.
    from urllib.parse import quote as _quote
    post_logout_uri = (
        f"{cfg.frontend_base_url}/sso/logout-callback"
        f"?next={_quote(next_url, safe='')}"
    )
    end_session_url = build_end_session_url(cfg, post_logout_redirect_uri=post_logout_uri)

    return {
        "status": "ok",
        "keycloak_end_session_url": end_session_url,
        "next": next_url,
    }


# =============================================================================
# SSO — OIDC Authorization Code Flow via Keycloak hosted login page
# =============================================================================

@router.get("/sso/login")
async def sso_login(request: Request, next: str | None = None) -> RedirectResponse:
    """Step 1: redirect user ke halaman login Keycloak.

    Browser → BE → 302 Keycloak. Set `state` sebagai HTTPOnly cookie
    untuk verifikasi CSRF di callback. `next` adalah path FE tujuan akhir
    (mis. `/dashboard`), divalidasi agar tidak jadi open-redirect.
    """
    cfg = build_sso_config(request)
    state = generate_state()

    # Sanitasi `next`: hanya izinkan relative path atau origin yg ada
    # di CORS_ORIGINS. Default ke "/dashboard" kalau kosong/ilegal.
    next_url = next if next and is_safe_next_url(next, settings.cors_origin_list) else "/dashboard"

    # SameSite=Lax cukup karena redirect dari Keycloak adalah top-level
    # navigation (GET). HTTPOnly supaya JS tidak bisa mencuri state.
    redirect = RedirectResponse(
        url=build_authorization_url(cfg, state), status_code=302
    )
    redirect.set_cookie(
        SSO_STATE_COOKIE,
        state,
        max_age=300,            # 5 menit — callback harus cepat
        httponly=True,
        secure=not settings.is_development,
        samesite="lax",
        path=SSO_COOKIE_PATH,   # hanya terkirim ke endpoint SSO
    )
    redirect.set_cookie(
        SSO_NEXT_COOKIE,
        next_url,
        max_age=300,
        httponly=True,
        secure=not settings.is_development,
        samesite="lax",
        path=SSO_COOKIE_PATH,
    )
    logger.info("sso.login: redirecting user to Keycloak (next=%s)", next_url)
    return redirect


@router.get("/sso/callback")
async def sso_callback(
    request: Request,
    response: Response,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
) -> RedirectResponse:
    """Step 2: tangani redirect balik dari Keycloak.

    1. Kalau Keycloak mengembalikan `error`, arahkan user kembali ke FE
       dengan pesan error di query string (bukan fragment, supaya FE
       bisa membaca dengan `useSearchParams`).
    2. Verifikasi `state` cocok dengan cookie (anti-CSRF).
    3. Tukar `code` dengan token di Keycloak token endpoint.
    4. Catat login_history (best-effort).
    5. Redirect ke `{FRONTEND_BASE_URL}/sso/callback` dengan token
       di URL fragment — FE yang akan menyimpan token ke cookie dan
       mengarahkan user ke `next` URL.
    """
    cfg = build_sso_config(request)
    allowed_origins = settings.cors_origin_list

    # 1. Error path — Keycloak bisa mengembalikan error_description.
    if error:
        logger.warning("sso.callback: Keycloak returned error=%s desc=%s", error, error_description)
        return _redirect_with_error(
            cfg.frontend_base_url, error_description or error, allowed_origins
        )

    if not code or not state:
        return _redirect_with_error(
            cfg.frontend_base_url, "Parameter code/state tidak lengkap dari Keycloak.", allowed_origins
        )

    # 2. Verifikasi state. Cookie harus persis sama dengan query param.
    cookie_state = request.cookies.get(SSO_STATE_COOKIE, "")
    if not cookie_state or cookie_state != state:
        logger.warning("sso.callback: state mismatch (cookie=%r, query=%r)", bool(cookie_state), bool(state))
        return _redirect_with_error(
            cfg.frontend_base_url, "State tidak valid — kemungkinan CSRF.", allowed_origins
        )

    # 3. Tukar code → token.
    try:
        tokens = await exchange_code_for_tokens(cfg, code)
    except HTTPException as exc:
        return _redirect_with_error(cfg.frontend_base_url, str(exc.detail), allowed_origins)

    # 4. Catat login_history. Best-effort: decode token untuk ambil
    #    username, kalau decode gagal cukup skip — tidak boleh block login.
    next_url = request.cookies.get(SSO_NEXT_COOKIE) or "/dashboard"
    if not is_safe_next_url(next_url, allowed_origins):
        next_url = "/dashboard"

    try:
        # from app.core.keycloak import decode_token
        claims = jwt.decode(tokens["access_token"], options={"verify_signature": False, "verify_exp": False})
        keycloak_sub = claims.get("sub")
        email = claims.get("email")
        username = claims.get("preferred_username") or email or keycloak_sub
        full_name = claims.get("name") or claims.get("given_name") or username
        if keycloak_sub and email:
            from app.core.database import AsyncSessionLocal
            from app.modules.users.models import User, Role, UserRole
            from sqlalchemy import select as _select

            xff = request.headers.get("x-forwarded-for", "")
            ip = xff.split(",")[0].strip() if xff else None
            if not ip and request.client:
                ip = request.client.host
            device = (request.headers.get("user-agent") or "")[:100]

            async with AsyncSessionLocal() as db:
                # Cari user berdasarkan keycloak_id ATAU email
                stmt = _select(User).where(
                    (User.keycloak_id == keycloak_sub) | (User.email == email)
                )
                res = await db.execute(stmt)
                user = res.scalar_one_or_none()

                # === [JIT PROVISIONING] ===
                if user is None:
                    # User baru dari Keycloak: Buatkan record di DB Lokal
                    user = User(
                        keycloak_id=keycloak_sub,
                        username=username,
                        email=email,
                        full_name=full_name,
                        status="ACTIVE",
                        is_email_verified=True,
                    )
                    db.add(user)
                    await db.flush()  # Dapatkan user.id

                    # Berikan role default (misal: Tamu / Mahasiswa)
                    role_res = await db.execute(_select(Role).where(Role.code == "MAIN_Role_TamuUmum"))
                    role = role_res.scalar_one_or_none()
                    if role:
                        db.add(UserRole(user_id=user.id, role_id=role.id, assigned_by=user.id))
                    
                    await db.commit()
                    logger.info("sso.callback: Auto-provisioned user baru %s (%s)", username, email)
                else:
                    # Sync keycloak_id jika sebelumnya user daftar manual tapi keycloak_id belum terhubung
                    if not user.keycloak_id:
                        user.keycloak_id = keycloak_sub
                        user.is_email_verified = True
                        user.status = "ACTIVE"
                        await db.commit()

                # Catat history login
                await UserRepository(db).add_login_history(
                    user_id=user.id, ip_address=ip, device=device
                )
    except Exception:
        logger.exception("sso.callback: gagal sync user / catat login_history (login tetap dilanjutkan)")

    # 5. Bangun URL fragment berisi token. Fragment tidak pernah dikirim
    #    ke server, hanya browser, sehingga lebih aman dari URL query.
    fragment = {
        "access_token": tokens.get("access_token", ""),
        "refresh_token": tokens.get("refresh_token", ""),
        "token_type": tokens.get("token_type", "Bearer"),
        "expires_in": str(tokens.get("expires_in", 900)),
        "refresh_expires_in": str(tokens.get("refresh_expires_in", 604800)),
        "next": next_url,
    }
    from urllib.parse import urlencode as _urlencode
    fe_url = f"{cfg.frontend_base_url}/sso/callback#{_urlencode(fragment)}"

    redirect = RedirectResponse(url=fe_url, status_code=302)
    # Bersihkan cookie state — sudah dipakai.
    redirect.delete_cookie(SSO_STATE_COOKIE, path=SSO_COOKIE_PATH)
    redirect.delete_cookie(SSO_NEXT_COOKIE, path=SSO_COOKIE_PATH)
    logger.info("sso.callback: success, redirecting user to FE (next=%s)", next_url)
    return redirect


def _redirect_with_error(frontend_base: str, message: str, _allowed: list[str]) -> RedirectResponse:
    """Bangun redirect ke FE dengan pesan error. Pakai path `/login` (bukan
    `/sso/callback`) supaya handler error umum FE bisa menampilkan
    notifikasi. Limit 200 char supaya URL tidak terlalu panjang."""
    safe_msg = (message or "SSO gagal")[:200]
    from urllib.parse import quote_plus
    fe_url = f"{frontend_base}/login?sso_error={quote_plus(safe_msg)}"
    redirect = RedirectResponse(url=fe_url, status_code=302)
    redirect.delete_cookie(SSO_STATE_COOKIE, path=SSO_COOKIE_PATH)
    redirect.delete_cookie(SSO_NEXT_COOKIE, path=SSO_COOKIE_PATH)
    return redirect