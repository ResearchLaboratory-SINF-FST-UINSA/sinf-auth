"""Runtime config — membiarkan admin meng-override nilai tertentu dari
tabel `settings` (live, tanpa restart).

`Settings` (Pydantic) di-instantiate sekali dari env. Tapi beberapa field
— `APP_NAME`, `APP_VERSION`, dan lain-lain yang ingin admin ubah dari
UI — harus ikut berubah saat DB `settings` di-update. Helper di sini
menyediakan kedua-duanya: fallback ke env kalau DB tidak punya entry,
return nilai DB kalau ada.

Konvensi key DB → field BE:
    app.name     → APP_NAME
    app.version  → APP_VERSION
    site.tagline → SITE_TAGLINE
    smtp.from_name → SMTP_FROM_NAME
    alert.enabled  → ALERT_ENABLED
    alert.emails   → ALERT_EMAILS

Tambah sesuai kebutuhan di `LIVE_FIELDS`. Tidak semua field cocok
menjadi live — kredensial DB & Keycloak, SFTP host, dll. tetap
env-only demi keamanan & konsistensi runtime.

Mekanisme:
- `get_runtime_value(key, env_default)` baca dari cache modul
  `app.modules.admin.service._cache` (yang auto-invalidate saat tulis).
- Cache tidak pre-populate; lazy fetch via `get_cached_setting(key, db)`.
  Untuk jalur non-async (seperti startup hook), pakai `set_cache_from()`
  yang hasilnya sudah di-prepopulated.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.modules.admin.service import (
    _cache as _settings_cache,
    invalidate_cache as _invalidate_settings_cache,
)
from app.core.config import settings

logger = logging.getLogger(__name__)


# Mapping DB key → attribute name di `settings`. Pakai mapping eksplisit
# agar tidak ada "field apapun bisa di-override" tanpa sengaja.
#
# Hanya field yang PYDANTIC membaca di tiap request (bukan sekali saat
# import) yang bisa live-update tanpa restart. Untuk field seperti
# LOG_LEVEL / CORS / Keycloak realm yang di-load sekali, perubahan di DB
# butuh restart — tapi tetap berguna untuk visibility & dokumentasi via
# UI.
LIVE_FIELDS: dict[str, str] = {
    "app.name": "APP_NAME",
    "app.version": "APP_VERSION",
    "site.tagline": "SITE_TAGLINE",

    "smtp.host": "SMTP_HOST",
    "smtp.port": "SMTP_PORT",
    "smtp.user": "SMTP_USER",
    "smtp.pass": "SMTP_PASS",
    "smtp.secure": "SMTP_SECURE",


    "smtp.from_name": "SMTP_FROM_NAME",
    "smtp.from_email": "SMTP_FROM_EMAIL",
    "smtp.reply_to_name": "SMTP_REPLY_TO_NAME",

    # Monitoring / alerting aplikasi — dibaca per-iteration oleh background
    # monitor, jadi harus live-update dari Admin UI tanpa restart.
    "alert.enabled": "ALERT_ENABLED",
    "alert.emails": "ALERT_EMAILS",
    "alert.interval_minutes": "ALERT_INTERVAL_MINUTES",
    "alert.renotify_hours": "ALERT_RENOTIFY_HOURS",
    "alert.notify_recovery": "ALERT_NOTIFY_RECOVERY",
    "alert.notify_degraded": "ALERT_NOTIFY_DEGRADED",
    # Brand — dipakai FE via /api/settings/public, tapi BE-side
    # cache juga ikut ter-populate (berguna untuk Open Graph metadata
    # kalau BE serve HTML di masa depan).
    "app.description": "APP_DESCRIPTION",
    "app.url": "APP_URL",
    "app.favicon_url": "APP_FAVICON_URL",
    "app.logo_url": "APP_LOGO_URL",
    "app.og_image": "APP_OG_IMAGE",
}


# Sentinel untuk menunjukkan "tidak ada di cache, jangan fallback env".
_NO_VALUE: Any = object()


# ---------------------------------------------------------------------------
# Cache helpers (thin wrappers, agar modul ini tidak import service tiap kali)
# ---------------------------------------------------------------------------

def _read_cache(key: str) -> Any:
    """Ambil entry cache secara atomic. Return _NO_VALUE kalau tidak ada."""
    cached = _settings_cache.get(key)
    if cached is None:
        return _NO_VALUE
    return cached.get("value")


def _write_cache(key: str, value: Any, type_: str, group: str, is_secret: bool) -> None:
    _settings_cache[key] = {
        "value": value,
        "type": type_,
        "group": group,
        "is_secret": is_secret,
    }


# ---------------------------------------------------------------------------
# Public helpers
# ---------------------------------------------------------------------------

def get_runtime_value(key: str, env_default: Any) -> Any:
    """Ambil nilai live untuk `key`. Return nilai DB kalau ada di cache,
    else `env_default` (nilai dari env/instance Pydantic).

    Pure sync, tidak butuh DB session — membaca dari in-memory cache yang
    di-invalidate oleh service tiap kali ada write ke tabel settings.
    """
    cached = _read_cache(key)
    if cached is _NO_VALUE:
        return env_default
    return cached


def get_app_name() -> str:
    """Convenience: APP_NAME override-aware."""
    return get_runtime_value("app.name", settings.APP_NAME)


def get_app_version() -> str:
    return get_runtime_value("app.version", settings.APP_VERSION)


def get_smtp_from_name() -> str:
    return get_runtime_value("smtp.from_name", settings.SMTP_FROM_NAME)


def get_smtp_from_email() -> str:
    return get_runtime_value("smtp.from_email", settings.SMTP_FROM_EMAIL)


def get_smtp_reply_to_name() -> str:
    return get_runtime_value("smtp.reply_to_name", settings.SMTP_REPLY_TO_NAME)

def get_smtp_host() -> str:
    return get_runtime_value("smtp.host", settings.SMTP_HOST)


def get_smtp_port() -> int:
    # Konversi ke int karena nilai dari DB mungkin berupa string
    return int(get_runtime_value("smtp.port", settings.SMTP_PORT))


def get_smtp_user() -> str:
    return get_runtime_value("smtp.user", settings.SMTP_USER)


def get_smtp_pass() -> str:
    return get_runtime_value("smtp.pass", settings.SMTP_PASS)


def get_smtp_secure() -> bool:
    val = get_runtime_value("smtp.secure", settings.SMTP_SECURE)
    # Handle parsing boolean jika nilai dari DB tersimpan sebagai string "true"/"false"
    if isinstance(val, str):
        return val.lower() in ("true", "1", "yes", "t")
    return bool(val)


def _parse_bool(value: Any) -> bool:
    """Parse nilai setting boolean.

    Nilai dari DB disimpan sebagai string (kolom TEXT), jadi "false" harus
    di-parse eksplisit — `bool("false")` bernilai True. Kalau value sudah
    bool (dari env/Pydantic), dipakai langsung.
    """
    if isinstance(value, str):
        return value.strip().lower() in ("true", "1", "yes", "on", "t")
    return bool(value)


def _parse_int(value: Any, default: int) -> int:
    """Parse nilai setting integer.

    Nilai dari DB bisa berupa string ("5" atau "5.0"). Kalau tidak bisa
    diparse, fall back ke `default` supaya monitor tidak crash karena
    setting yang salah ketik di Admin UI.
    """
    try:
        return int(float(str(value).strip()))
    except (TypeError, ValueError):
        return default


def get_alert_enabled() -> bool:
    return _parse_bool(get_runtime_value("alert.enabled", settings.ALERT_ENABLED))


def get_alert_emails() -> list[str]:
    raw = get_runtime_value("alert.emails", settings.ALERT_EMAILS) or ""
    return [e.strip() for e in str(raw).split(",") if e.strip()]


def get_alert_interval_minutes() -> int:
    raw = get_runtime_value("alert.interval_minutes", settings.ALERT_INTERVAL_MINUTES)
    return _parse_int(raw, settings.ALERT_INTERVAL_MINUTES)


def get_alert_renotify_hours() -> int:
    raw = get_runtime_value("alert.renotify_hours", settings.ALERT_RENOTIFY_HOURS)
    return _parse_int(raw, settings.ALERT_RENOTIFY_HOURS)


def get_alert_notify_recovery() -> bool:
    return _parse_bool(get_runtime_value("alert.notify_recovery", settings.ALERT_NOTIFY_RECOVERY))


def get_alert_notify_degraded() -> bool:
    return _parse_bool(get_runtime_value("alert.notify_degraded", settings.ALERT_NOTIFY_DEGRADED))


# ---------------------------------------------------------------------------
# Hydration (startup + manual refresh)
# ---------------------------------------------------------------------------

async def hydrate_from_db(db) -> None:
    """Pre-populate cache `app.modules.admin.service._cache` dengan semua
    row dari tabel settings. Aman dipanggil beberapa kali — invalidasi dulu.

    Dipanggil dari `app.main` saat startup sehingga request pertama sudah
    pakai nilai DB (kalau ada), bukan menunggu lazy-fetch per-request.
    """
    from sqlalchemy import select
    from app.modules.admin.models import Setting

    _invalidate_settings_cache()

    try:
        res = await db.execute(select(Setting))
        items = list(res.scalars().all())
    except Exception:
        # DB belum siap / tabel belum ada. Skip; cache akan ter-populate
        # saat lazy call berikutnya (kalau memang ada setting live).
        logger.warning("hydrate_from_db gagal membaca tabel settings", exc_info=True)
        return

    for s in items:
        if s.key in LIVE_FIELDS:
            _write_cache(
                key=s.key,
                value=s.value,
                type_=s.type,
                group=s.group_,
                is_secret=s.is_secret,
            )

    logger.info("hydrate_from_db: %d entries dimuat ke cache", len(items))


def sync_hydrate_from_db_sync(db_url_sync: str) -> None:
    """Versi sync untuk CLI tools (mis. alembic) atau background worker.
    Pakai sync engine + SELECT."""
    from sqlalchemy import create_engine, select
    from app.modules.admin.models import Setting

    _invalidate_settings_cache()
    engine = create_engine(db_url_sync, future=True)
    with engine.connect() as conn:
        try:
            rows = conn.execute(select(Setting)).scalars().all()
        except Exception:
            logger.warning("sync_hydrate gagal", exc_info=True)
            return
        for s in rows:
            if s.key in LIVE_FIELDS:
                _write_cache(
                    key=s.key,
                    value=s.value,
                    type_=s.type,
                    group=s.group_,
                    is_secret=s.is_secret,
                )
    engine.dispose()


# Helper untuk delete cache manual (mis. test).
def reset_runtime_cache() -> None:
    _invalidate_settings_cache()


# Re-export agar admin.service tidak perlu di-import lagi di tempat lain.
__all__ = [
    "LIVE_FIELDS",
    "get_runtime_value",
    "get_app_name",
    "get_app_version",

    "get_smtp_host",         # Tambahkan
    "get_smtp_port",         # Tambahkan
    "get_smtp_user",         # Tambahkan
    "get_smtp_pass",         # Tambahkan
    "get_smtp_secure",
    
    "get_smtp_from_name",
    "get_smtp_from_email",
    "get_smtp_reply_to_name",

    "get_alert_enabled",
    "get_alert_emails",
    "get_alert_interval_minutes",
    "get_alert_renotify_hours",
    "get_alert_notify_recovery",
    "get_alert_notify_degraded",
    "hydrate_from_db",
    "reset_runtime_cache",
]


# Untuk use langsung dari scripts tanpa runtime event loop.
def run_async(coro):
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            # Sudah di dalam event loop lain — biasaya tidak relevan.
            return None
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    return loop.run_until_complete(coro) if loop and not loop.is_closed() else asyncio.run(coro)
