"""Kriptografi untuk modul Remote Gateway.

Tiga hal yang ditangani modul ini:

1. **Secret kredensial at-rest** — dienkripsi dengan Fernet (simetris,
   dari dependency `cryptography` yang sudah ada). Secret plaintext hanya
   pernah ada di memori server, tidak pernah disimpan ke DB dan tidak
   pernah dikirim ke admin.

2. **Token sesi gateway** — ditandatangani HS256 (PyJWT) dengan key yang
   diturunkan dari master key. Claim `cv` (credential_version) membuat
   token lama otomatis invalid saat owner/admin merotasi kredensial —
   tanpa perlu tabel session.

3. **Service token** — shared secret untuk endpoint tukar-token internal
   (`/api/gateways/internal/session-exchange`) yang dipakai service proxy
   SINF Gate untuk mengambil secret tanpa secret yang pernah sampai ke browser.

Master key dibaca dari env `GATEWAY_SECRET_KEY` (Fernet key, base64url 32
byte). Di production key WAJIB ada — konfigurasi salah harus gagal saat
startup, bukan saat ada user yang butuh kredensial.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import threading
import time
from typing import Any

import jwt
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

# Token sesi untuk broker gateway.
SESSION_TOKEN_TYPE = "gw-session"
SESSION_TOKEN_ALG = "HS256"

# Panjang secret yang di-generate server (password acak untuk reset).
GENERATED_SECRET_LENGTH = 24

_lock = threading.Lock()
_ephemeral_key: bytes | None = None


class GatewayCryptoError(RuntimeError):
    """Kegagalan konfigurasi atau operasi kriptografi gateway."""


def _validate_fernet_key(raw: str) -> bytes:
    """Pastikan key adalah Fernet key yang valid (32 byte base64url)."""
    try:
        decoded = base64.urlsafe_b64decode(raw.encode())
    except Exception as exc:  # noqa: BLE001 — pesan error memang untuk operator
        raise GatewayCryptoError(
            "GATEWAY_SECRET_KEY bukan base64url yang valid"
        ) from exc
    if len(decoded) != 32:
        raise GatewayCryptoError(
            f"GATEWAY_SECRET_KEY harus berisi 32 byte (dapat {len(decoded)} byte)"
        )
    return raw.encode()


def master_key() -> bytes:
    """Master key untuk enkripsi secret + penurunan key token sesi.

    Production: `GATEWAY_SECRET_KEY` wajib diisi. Development/staging:
    boleh kosong → key ephemeral di-generate (data gateway lama tidak bisa
    dibaca lagi setelah restart, karena itu ada warning eksplisit).
    """
    global _ephemeral_key

    raw = (settings.GATEWAY_SECRET_KEY or "").strip()
    if raw:
        return _validate_fernet_key(raw)

    if settings.is_production:
        raise GatewayCryptoError(
            "GATEWAY_SECRET_KEY wajib diisi pada APP_ENV=production. "
            "Generate dengan: python -c \"from cryptography.fernet import Fernet;"
            " print(Fernet.generate_key().decode())\""
        )

    with _lock:
        if _ephemeral_key is None:
            _ephemeral_key = Fernet.generate_key()
            logger.warning(
                "GATEWAY_SECRET_KEY tidak diset — memakai key ephemeral. "
                "Secret gateway yang sudah tersimpan TIDAK akan bisa dibaca "
                "setelah backend restart."
            )
        return _ephemeral_key


def encrypt_secret(plain: str | None) -> str | None:
    """Enkripsi secret ke ciphertext Fernet. `None`/`""` → `None`."""
    if plain is None or plain == "":
        return None
    return Fernet(master_key()).encrypt(plain.encode()).decode()


def decrypt_secret(cipher: str | None) -> str | None:
    """Dekripsi ciphertext Fernet. `None` → `None`.

    Value yang tidak bisa didekripsi (mis. key berganti) → `None`, bukan
    exception, supaya pemanggil bisa menandai kredensial perlu di-reset.
    """
    if not cipher:
        return None
    try:
        return Fernet(master_key()).decrypt(cipher.encode()).decode()
    except InvalidToken:
        logger.warning("Secret gateway gagal didekripsi — key tidak cocok atau data rusak")
        return None


def session_signing_key() -> bytes:
    """Key HMAC untuk token sesi (turunan dari master key)."""
    return hashlib.sha256(b"sinf-gateway-session:" + master_key()).digest()


def generate_secret(length: int = GENERATED_SECRET_LENGTH) -> str:
    """Secret acak yang aman (dipakai saat reset kredensial)."""
    return secrets.token_urlsafe(length)


def issue_session_token(
    *,
    gateway_id: str,
    user_id: str,
    credential_version: int,
    session_id: str,
    ttl_minutes: int | None = None,
    hard_ttl_minutes: int | None = None,
) -> tuple[str, int, int]:
    """Terbitkan token sesi broker.

    Returns `(token, idle_expires_at, hard_expires_at)`.

    `session_id` menjadi claim `sid` — penunjuk baris `gateway_sessions`
    yang menyimpan status pencabutan dan masa hidup idle. Tanpa claim ini
    token tidak bisa dicabut sebelum kedaluwarsa.

    `hard_ttl_minutes` adalah batas mutlak yang tidak digeser saat sesi
    disegarkan; melewati batas itu token dianggap kedaluwarsa walau
    masih diputar ulang.
    """
    ttl = ttl_minutes if ttl_minutes is not None else settings.GATEWAY_SESSION_TTL_MINUTES
    hard_ttl = (
        hard_ttl_minutes
        if hard_ttl_minutes is not None
        else settings.GATEWAY_SESSION_HARD_TTL_MINUTES
    )
    now = int(time.time())
    expires_at = now + max(1, ttl) * 60
    hard_expires_at = now + max(1, hard_ttl) * 60
    payload: dict[str, Any] = {
        "typ": SESSION_TOKEN_TYPE,
        "sub": user_id,
        "gw": gateway_id,
        "cv": credential_version,
        "sid": session_id,
        "iat": now,
        "exp": hard_expires_at,
    }
    token = jwt.encode(payload, session_signing_key(), algorithm=SESSION_TOKEN_ALG)
    return token, expires_at, hard_expires_at


def decode_session_token(token: str) -> dict[str, Any]:
    """Verifikasi + decode token sesi. Raise `GatewayCryptoError` bila invalid."""
    try:
        payload = jwt.decode(
            token,
            session_signing_key(),
            algorithms=[SESSION_TOKEN_ALG],
        )
    except jwt.PyJWTError as exc:
        raise GatewayCryptoError(f"Token sesi tidak valid: {exc}") from exc
    if payload.get("typ") != SESSION_TOKEN_TYPE:
        raise GatewayCryptoError("Token bukan token sesi gateway")
    return payload


def verify_service_token(candidate: str | None) -> bool:
    """Bandingkan header `X-Service-Token` dengan env (timing-safe)."""
    expected = (settings.GATEWAY_SERVICE_TOKEN or "").strip()
    if not expected or not candidate:
        return False
    return hmac.compare_digest(expected, candidate.strip())
