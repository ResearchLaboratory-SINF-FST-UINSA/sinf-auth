import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

MAC_RE = re.compile(r"^[0-9A-F]{12}$")


def normalize_mac(value: str) -> str:
    """Bersihkan MAC address ke bentuk 12 hex digit tanpa separator."""
    clean = value.replace(":", "").replace("-", "").replace(".", "").strip().upper()
    if not MAC_RE.match(clean):
        raise ValueError("format MAC address tidak valid")
    return clean


SHUTDOWN_TYPES = ("windows", "linux", "proxmox")


class DeviceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    mac_address: str
    description: str | None = Field(default=None, max_length=255)
    ip_address: str | None = Field(default=None, max_length=45)
    # Batas waktu booting perangkat ini (detik).
    boot_timeout_seconds: int | None = Field(default=None, ge=30, le=1800)
    # Remote shutdown (opsional).
    shutdown_type: str | None = Field(default=None, max_length=20)
    shutdown_username: str | None = Field(default=None, max_length=120)
    shutdown_password: str | None = Field(default=None, max_length=512)
    shutdown_target: str | None = Field(default=None, max_length=120)

    @field_validator("mac_address")
    @classmethod
    def _normalize(cls, v: str) -> str:
        return normalize_mac(v)

    @field_validator("ip_address")
    @classmethod
    def _check_ip(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        return v.strip()

    @field_validator("shutdown_type")
    @classmethod
    def _check_shutdown_type(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        value = v.strip().lower()
        if value not in SHUTDOWN_TYPES:
            raise ValueError(
                "shutdown_type harus salah satu dari: " + ", ".join(SHUTDOWN_TYPES)
            )
        return value


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=255)
    ip_address: str | None = Field(default=None, max_length=45)
    is_active: bool | None = None
    boot_timeout_seconds: int | None = Field(default=None, ge=30, le=1800)
    shutdown_type: str | None = Field(default=None, max_length=20)
    shutdown_username: str | None = Field(default=None, max_length=120)
    shutdown_password: str | None = Field(default=None, max_length=512)
    shutdown_target: str | None = Field(default=None, max_length=120)

    @field_validator("ip_address")
    @classmethod
    def _check_ip(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        return v.strip()

    @field_validator("shutdown_type")
    @classmethod
    def _check_shutdown_type(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        value = v.strip().lower()
        if value not in SHUTDOWN_TYPES:
            raise ValueError(
                "shutdown_type harus salah satu dari: " + ", ".join(SHUTDOWN_TYPES)
            )
        return value


class DeviceOut(BaseModel):
    id: int
    name: str
    mac_address: str
    description: str | None
    ip_address: str | None
    is_active: bool
    # Batas waktu booting perangkat (detik) — default 180 detik.
    boot_timeout_seconds: int = 180
    last_woken_at: datetime | None
    last_shutdown_at: datetime | None
    created_at: datetime | None
    # Pemilik perangkat (user yang mendaftarkannya sendiri).
    owner_id: str | None = None
    owner_username: str | None = None
    # True bila perangkat ini milik caller.
    is_owner: bool = False
    # User yang device-nya di-assign ke caller.
    assigned_user_ids: list[str] = []
    # Remote shutdown. Password tidak pernah dikembalikan — hanya status
    # apakah sudah diisi.
    shutdown_type: str | None = None
    shutdown_username: str | None = None
    shutdown_target: str | None = None
    shutdown_password_set: bool = False

    model_config = {"from_attributes": True}


class WolUserOut(BaseModel):
    """User SINF — dipakai untuk memilih penerima assignment."""

    user_id: str
    username: str
    full_name: str
    email: str


class WolAssignmentUpdate(BaseModel):
    user_ids: list[str] = []


class WolSettingsOut(BaseModel):
    auto_ping_enabled: bool
    poll_interval_seconds: int
    updated_at: datetime | None

    model_config = {"from_attributes": True}


class WolSettingsUpdate(BaseModel):
    auto_ping_enabled: bool | None = None
    poll_interval_seconds: int | None = Field(default=None, ge=2, le=300)


class WolStatusOut(BaseModel):
    device_id: int
    mac_address: str
    ip_address: str | None
    awake: bool
    port: int | None = None
    latency_ms: float | None = None
    error: str | None = None
    checked_at: datetime
