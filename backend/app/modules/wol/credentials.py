"""Enkripsi kredensial remote (password) sebelum disimpan ke database.

Password shutdown tidak pernah dikembalikan lewat API — hanya disimpan
dalam bentuk terenkripsi (Fernet/AES-128-CBC) dan didekripsi ulang di
backend saat perintah shutdown dikirim ke agent.
"""

import base64
import hashlib
import logging

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

logger = logging.getLogger(__name__)

# Prefix penanda nilai yang sudah terenkripsi.
PREFIX = "enc::"


def _fernet() -> Fernet | None:
    """Siapkan cipher dari WOL_CREDENTIALS_KEY.

    Key boleh berupa Fernet key yang valid maupun passphrase bebas — yang
    bebas diturunkan jadi key lewat SHA-256 supaya tetap konsisten.
    """
    key = (settings.WOL_CREDENTIALS_KEY or "").strip()
    if not key:
        return None
    try:
        return Fernet(key.encode())
    except (ValueError, TypeError):
        digest = hashlib.sha256(key.encode()).digest()
        return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(plain: str | None) -> str | None:
    """Enkripsi nilai rahasia. Nilai kosong → None."""
    if plain is None or plain == "":
        return None
    cipher = _fernet()
    if cipher is None:
        raise RuntimeError(
            "WOL_CREDENTIALS_KEY belum diset — password remote tidak bisa disimpan aman"
        )
    return PREFIX + cipher.encrypt(plain.encode()).decode()


def decrypt_secret(value: str | None) -> str | None:
    """Dekripsi nilai yang disimpan. Nilai yang bukan terenkripsi dikembalikan apa adanya."""
    if value is None or value == "":
        return None
    if not value.startswith(PREFIX):
        return value
    cipher = _fernet()
    if cipher is None:
        raise RuntimeError(
            "WOL_CREDENTIALS_KEY belum diset — password remote tidak bisa dibaca"
        )
    try:
        return cipher.decrypt(value[len(PREFIX):].encode()).decode()
    except InvalidToken:
        logger.warning("Gagal mendekripsi kredensial WOL — key mungkin berubah.")
        return None


def mask_secret(value: str | None) -> str | None:
    """Representasi aman untuk ditampilkan di UI (masking, bukan plaintext)."""
    if not value:
        return None
    return "•" * 8
