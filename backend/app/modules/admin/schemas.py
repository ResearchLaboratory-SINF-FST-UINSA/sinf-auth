from uuid import UUID
from pydantic import BaseModel, Field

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
class AppCreate(BaseModel):
    name: str
    slug: str
    app_url: str
    icon_url: str | None = None
    display_order: int = 0
    is_active: bool = True

class AppUpdate(BaseModel):
    name: str | None = None
    slug: str | None = None
    app_url: str | None = None
    icon_url: str | None = None
    display_order: int | None = None
    is_active: bool | None = None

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