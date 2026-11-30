"""Service untuk tabel `settings`.

Menyediakan:
- CRUD via repository pattern (`SettingsService(db)`)
- Cached lookup via `get_setting(key)` & `get_all_settings()` —
  cache di-invalidate otomatis pada setiap write/delete sehingga
  perubahan dari UI admin langsung berlaku untuk request berikutnya.
- Coercion nilai berdasarkan `type` (string/number/boolean/json)
  agar tipe primitif Python bisa dipakai downstream.

Cache sederhana per-proses: settings jarang ditulis tapi sering dibaca.
Untuk multi-worker, setiap worker punya cache-nya sendiri — pastikan
worker reload cache via `invalidate_cache()` (dipanggil otomatis oleh
service write methods) atau gunakan pubsub.
"""
from __future__ import annotations

import json
import threading
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.models import SETTING_TYPES, Setting


class SettingsValidationError(ValueError):
    """Error validasi nilai setting (mis. tipe tidak dikenal atau nilai
    tidak valid untuk type=number / boolean / json)."""


# Lock untuk thread-safety mutation cache. Async lock lebih cocok tapi
# cache dibaca sinkron di jalur non-async (mis. Pydantic Settings).
_cache_lock = threading.Lock()
_cache: dict[str, dict[str, Any]] = {}  # key → {value, type, ...}


def invalidate_cache() -> None:
    """Reset cache pemanggil publik. Dipanggil setelah setiap write."""
    with _cache_lock:
        _cache.clear()


def _coerce_value(value: str | None, type_: str) -> Any:
    """Coerce nilai string ke tipe primitif Python sesuai `type_`.

    - string  → str (apa adanya)
    - number  → float / int (auto-detect)
    - boolean → bool
    - json    → parsed JSON object/array (raises jika invalid)
    """
    if value is None:
        return None
    if type_ == "string":
        return value
    if type_ == "number":
        try:
            return int(value) if value.strip().lstrip("-").isdigit() else float(value)
        except ValueError:
            raise SettingsValidationError(f"Nilai {value!r} tidak valid untuk type=number")
    if type_ == "boolean":
        lowered = value.strip().lower()
        if lowered in ("true", "1", "yes", "on"):
            return True
        if lowered in ("false", "0", "no", "off"):
            return False
        raise SettingsValidationError(f"Nilai {value!r} tidak valid untuk type=boolean")
    if type_ == "json":
        try:
            return json.loads(value)
        except json.JSONDecodeError as exc:
            raise SettingsValidationError(f"JSON tidak valid: {exc.msg}") from exc
    raise SettingsValidationError(f"Type tidak dikenal: {type_!r}")


def _validate_type(type_: str) -> str:
    if type_ not in SETTING_TYPES:
        raise SettingsValidationError(
            f"type harus salah satu dari {SETTING_TYPES}, dapat {type_!r}"
        )
    return type_


class SettingsService:
    """CRUD + cache untuk tabel settings. Pattern sama dengan module
    lain: instantiate dengan session, call methods, caller manage
    transaction lifecycle."""

    def __init__(self, db: AsyncSession):
        self.db = db

    # ----- CRUD --------------------------------------------------------------

    async def list_all(self, *, include_secrets: bool = True) -> list[Setting]:
        res = await self.db.execute(
            select(Setting).order_by(Setting.group_, Setting.key)
        )
        items = list(res.scalars().all())
        return items

    async def get_by_id(self, setting_id) -> Setting | None:
        return await self.db.get(Setting, setting_id)

    async def get_by_key(self, key: str) -> Setting | None:
        res = await self.db.execute(select(Setting).where(Setting.key == key))
        return res.scalar_one_or_none()

    async def create(
        self,
        *,
        key: str,
        value: str | None,
        is_secret: bool,
        type_: str,
        group: str,
        description: str | None = None,
    ) -> Setting:
        _validate_type(type_)
        # Validasi coercion (raise kalau invalid).
        _coerce_value(value, type_)

        setting = Setting(
            key=key,
            value=value,
            is_secret=is_secret,
            type=type_,
            group_=group,
            description=description,
        )
        self.db.add(setting)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise
        await self.db.refresh(setting)
        invalidate_cache()
        return setting

    async def update(
        self,
        setting: Setting,
        *,
        value: str | None = None,
        type_: str | None = None,
        group: str | None = None,
        description: str | None = None,
        is_secret: bool | None = None,
    ) -> Setting:
        if type_ is not None:
            _validate_type(type_)
            setting.type = type_
            # Coerce ulang dengan type baru agar nilai konsisten.
            effective_value = value if value is not None else setting.value
            _coerce_value(effective_value, type_)
        if value is not None:
            setting.value = value
            # Coerce dengan type aktif (existing atau baru di-set).
            _coerce_value(setting.value, setting.type)
        if group is not None:
            setting.group_ = group
        if description is not None:
            setting.description = description
        if is_secret is not None:
            setting.is_secret = is_secret

        await self.db.commit()
        await self.db.refresh(setting)
        invalidate_cache()
        return setting

    async def delete(self, setting: Setting) -> None:
        await self.db.delete(setting)
        await self.db.commit()
        invalidate_cache()

    async def upsert_by_key(
        self,
        *,
        key: str,
        value: str | None,
        type_: str | None = None,
        group: str | None = None,
        description: str | None = None,
        is_secret: bool | None = None,
    ) -> Setting:
        """Convenience untuk FE: kalau key sudah ada, update valuenya;
        kalau belum, create entry baru. Berguna untuk form "save" yang
        mengirim banyak key sekaligus."""
        existing = await self.get_by_key(key)
        if existing is not None:
            return await self.update(
                existing,
                value=value,
                type_=type_,
                group=group,
                description=description,
                is_secret=is_secret,
            )
        # Buat baru — type wajib.
        if not type_:
            raise SettingsValidationError(
                f"type wajib untuk key baru {key!r}"
            )
        return await self.create(
            key=key,
            value=value,
            is_secret=is_secret or False,
            type_=type_,
            group=group or "general",
            description=description,
        )


# ---------------------------------------------------------------------------
# Cache-aware helpers (untuk dipakai non-FastAPI context seperti Settings)
# ---------------------------------------------------------------------------

async def get_cached_setting(key: str, db: AsyncSession) -> Any:
    """Ambil nilai setting, return dalam tipe primitif Python (sudah
    di-coerce). Cache dipakai agar request berulang tidak hit DB tiap kali.
    Cache di-invalidate otomatis pada write."""
    with _cache_lock:
        hit = _cache.get(key)
    if hit is not None:
        return _coerce_value(hit.get("value"), hit.get("type", "string"))

    service = SettingsService(db)
    setting = await service.get_by_key(key)
    if setting is None:
        return None

    with _cache_lock:
        _cache[key] = {
            "value": setting.value,
            "type": setting.type,
            "is_secret": setting.is_secret,
            "group": setting.group_,
        }
    return _coerce_value(setting.value, setting.type)
