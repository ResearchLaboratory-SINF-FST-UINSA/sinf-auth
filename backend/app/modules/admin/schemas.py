from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

# --- Schemas Role ---
class RoleCreate(BaseModel):
    code: str
    name: str
    description: str | None = None
    keycloak_group_id: str | None = None
    approver_role_id: UUID | None = None
    is_self_claimable: bool = False
    managed_scope: str | None = None
    managed_lab: str | None = None

class RoleUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    keycloak_group_id: str | None = None
    approver_role_id: UUID | None = None
    is_self_claimable: bool | None = None
    managed_scope: str | None = None
    managed_lab: str | None = None

# --- Schemas External App ---
#
# Konfigurasi health-check per aplikasi (dipakai health monitor untuk
# probe target aplikasi). Kolomnya sudah ada di
# `app/modules/users/models.py::ExternalApplication`:
#   health_enabled (bool, default true), health_url (nullable),
#   health_path (default '/health'), health_timeout_ms (default 5000).

HEALTH_TIMEOUT_MS_MAX = 120_000  # 2 menit

#: Status manual yang boleh disetel admin per aplikasi (di luar health check).
MANUAL_STATUS_VALUES = ("maintenance", "info")


class _ManualStatusMixin(BaseModel):
    """Status manual + pesan yang ditampilkan ke user.

    `manual_status`:
      - `None` → pakai status hasil health check.
      - `"maintenance"` → aplikasi sedang pemeliharaan; badge menampilkan
        "Maintenance" dan pesan status ikut ditampilkan.
      - `"info"` → status health tetap ditampilkan, pesan jadi catatan tambahan.
    """

    manual_status: str | None = None
    status_message: str | None = None

    @field_validator("manual_status")
    @classmethod
    def _check_manual_status(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip().lower()
        if not v:
            return None
        if v not in MANUAL_STATUS_VALUES:
            raise ValueError(
                f"manual_status harus salah satu dari: {', '.join(MANUAL_STATUS_VALUES)}"
            )
        return v


class _HealthFieldsBase(BaseModel):
    """Field + validasi health yang dipakai bersama oleh `AppCreate` dan
    `AppUpdate`.

    Validasi:
    - `health_timeout_ms` harus > 0 dan <= 120000 (2 menit).
    - `health_path` harus diawali `/` (kalau diisi).
    - `health_url` (kalau diisi) harus http/https DAN punya host.
    - `health_enabled=False` → `health_url` boleh kosong (probe dimatikan).
    """

    health_enabled: bool = True
    health_url: str | None = Field(default=None, max_length=255)
    health_path: str = Field(default="/health", max_length=255)
    health_timeout_ms: int = Field(
        default=5000, gt=0, le=HEALTH_TIMEOUT_MS_MAX
    )

    @field_validator("health_url")
    @classmethod
    def _check_health_url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            # URL kosong = probe pakai app_url + health_path (atau dimatikan).
            return None
        try:
            parsed = urlsplit(v)
            hostname = parsed.hostname
            parsed.port  # validasi port (raises ValueError kalau bukan angka)
        except ValueError as exc:  # mis. port tidak valid
            raise ValueError(f"health_url tidak valid: {exc}") from exc
        if parsed.scheme not in ("http", "https"):
            raise ValueError("health_url harus memakai scheme http:// atau https://")
        if not parsed.netloc or not hostname or not hostname.strip():
            raise ValueError("health_url harus memuat host yang valid")
        return v

    @field_validator("health_path")
    @classmethod
    def _check_health_path(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v.startswith("/"):
            raise ValueError("health_path harus diawali '/'")
        return v


class AppCreate(_HealthFieldsBase, _ManualStatusMixin):
    name: str
    slug: str
    app_url: str
    icon_url: str | None = None
    # Koneksi lokal + subdomain untuk Cloudflare Tunnel.
    host: str | None = Field(default=None, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    subdomain: str | None = Field(default=None, max_length=63)
    display_order: int = 0
    is_active: bool = True
    # Metadata tampilan di portal (opsional — FE pakai fallback kalau kosong).
    version: str | None = Field(default=None, max_length=50)
    short_description: str | None = Field(default=None, max_length=255)
    full_description: str | None = None


class AppUpdate(_HealthFieldsBase, _ManualStatusMixin):
    """Partial update — field yang tidak dikirim tidak di-reset.

    Router memakai `model_dump(exclude_unset=True)` sehingga hanya field
    yang benar-benar dikirim yang ditulis ke DB.
    """

    name: str | None = None
    slug: str | None = None
    app_url: str | None = None
    icon_url: str | None = None
    host: str | None = Field(default=None, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    subdomain: str | None = Field(default=None, max_length=63)
    display_order: int | None = None
    is_active: bool | None = None
    version: str | None = Field(default=None, max_length=50)
    short_description: str | None = Field(default=None, max_length=255)
    full_description: str | None = None
    health_enabled: bool | None = None
    health_url: str | None = Field(default=None, max_length=255)
    health_path: str | None = Field(default=None, max_length=255)
    health_timeout_ms: int | None = Field(
        default=None, gt=0, le=HEALTH_TIMEOUT_MS_MAX
    )

    @model_validator(mode="after")
    def _reject_null_required_health_fields(self):
        """Kolom `health_enabled`, `health_path` & `health_timeout_ms` NOT NULL
        di DB, jadi update eksplisit `null` harus ditolak (422), bukan ditulis
        NULL (yang akan jadi IntegrityError 500)."""
        if "health_enabled" in self.model_fields_set and self.health_enabled is None:
            raise ValueError("health_enabled tidak boleh null")
        if "health_path" in self.model_fields_set and self.health_path is None:
            raise ValueError("health_path tidak boleh null")
        if (
            "health_timeout_ms" in self.model_fields_set
            and self.health_timeout_ms is None
        ):
            raise ValueError("health_timeout_ms tidak boleh null")
        return self

# --- Schemas Role-App Mapping ---
class AssignRolesToAppRequest(BaseModel):
    role_ids: list[UUID]


# --- Schemas Settings (konfigurasi live) -------------------------------------
#
# Model ini menyimpan konfigurasi runtime aplikasi (nama situs, SMTP,
# feature flag, dsb.) yang dapat diubah admin dari UI tanpa restart.
# Secret (password, token) ditandai `is_secret=True` dan di-mask pada
# response kecuali caller adalah admin yang sedang menulis nilainya.

SETTING_TYPES = ("string", "number", "boolean", "json")


class SettingCreate(BaseModel):
    """Create entry settings baru. `key` harus unik (constraint DB)."""
    key: str = Field(min_length=1, max_length=255)
    value: str | None = None
    is_secret: bool = False
    type: str  # divalidasi di router (lihat SETTING_TYPES)
    group: str = Field(min_length=1, max_length=100)
    description: str | None = None


class SettingUpdate(BaseModel):
    """Update nilai/deskripsi. Tidak boleh mengubah `key` (identifier)."""
    value: str | None = None
    type: str | None = None  # divalidasi di router
    group: str | None = Field(default=None, max_length=100)
    description: str | None = None
    is_secret: bool | None = None


class SettingOut(BaseModel):
    """Response shape. Field `value` di-mask jika `is_secret=True`
    supaya tidak bocor lewat list endpoint atau log FE."""
    id: UUID
    key: str
    # Masked value: tampilkan hanya indicator, nilainya tetap dikirim
    # kalau admin sedang update (lihat flag `reveal`).
    value: str | None
    is_secret: bool
    type: str
    group: str
    description: str | None
    created_at: int
    updated_at: int