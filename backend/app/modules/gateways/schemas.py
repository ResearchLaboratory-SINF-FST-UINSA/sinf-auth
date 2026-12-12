"""Skema request/response untuk modul Remote Gateway.

Catatan: `GatewayOut` SENGAJA tidak punya field secret. Secret hanya
melewati `CredentialRevealOut` (owner saja) dan `SessionExchangeOut`
(service proxy SINF Gate saja, lewat header service-token).
"""
from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.modules.gateways.models import (
    CREDENTIAL_TYPES,
    GATEWAY_TYPES,
    SHARE_PERMISSIONS,
)


class GatewayBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    subtype: str | None = Field(default=None, max_length=60)
    description: str | None = None
    host: str = Field(min_length=1, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    login_username: str | None = Field(default=None, max_length=100)
    credential_type: str | None = None
    connection_uri: str | None = None
    meta: dict[str, Any] | None = None


class GatewayCreate(GatewayBase):
    gateway_type: str
    # Secret plaintext. Disimpan terenkripsi; tidak pernah dikembalikan
    # lagi kecuali lewat endpoint reveal (owner) atau tukar-token internal.
    credential_secret: str | None = None

    @field_validator("gateway_type")
    @classmethod
    def _validate_type(cls, v: str) -> str:
        if v not in GATEWAY_TYPES:
            raise ValueError(
                f"gateway_type harus salah satu dari {list(GATEWAY_TYPES)}"
            )
        return v

    @field_validator("credential_type")
    @classmethod
    def _validate_credential_type(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        if v not in CREDENTIAL_TYPES:
            raise ValueError(
                f"credential_type harus salah satu dari {list(CREDENTIAL_TYPES)}"
            )
        return v


class GatewayUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    subtype: str | None = Field(default=None, max_length=60)
    description: str | None = None
    host: str | None = Field(default=None, min_length=1, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    login_username: str | None = Field(default=None, max_length=100)
    credential_type: str | None = None
    credential_secret: str | None = None
    connection_uri: str | None = None
    meta: dict[str, Any] | None = None
    status: str | None = None
    is_active: bool | None = None

    @field_validator("credential_type")
    @classmethod
    def _validate_credential_type(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        if v not in CREDENTIAL_TYPES:
            raise ValueError(
                f"credential_type harus salah satu dari {list(CREDENTIAL_TYPES)}"
            )
        return v


class GatewayOwnerInfo(BaseModel):
    id: UUID
    username: str
    full_name: str
    email: str


class GatewayOut(BaseModel):
    id: UUID
    name: str
    gateway_type: str
    subtype: str | None = None
    description: str | None = None
    host: str
    port: int | None = None
    login_username: str | None = None
    credential_type: str | None = None
    # True bila record punya secret tersimpan (tanpa membocorkan isinya).
    has_credential: bool = False
    credential_version: int = 1
    credential_updated_at: int | None = None
    credential_reset_at: int | None = None
    connection_uri: str | None = None
    meta: dict[str, Any] | None = None
    status: str = "active"
    is_active: bool = True
    created_at: int
    updated_at: int

    owner_id: UUID
    owner: GatewayOwnerInfo | None = None
    # True bila caller adalah pemilik record.
    is_owner: bool = False
    # Permission share milik caller (None bila bukan_shared).
    shared_permission: str | None = None

    class Config:
        from_attributes = True


class GatewayCreatedOut(GatewayOut):
    """Respons create. `generated_credential` hanya terisi kalau server
    yang meng-generate secret — nilainya tidak bisa diambil lagi lewat
    API mana pun kecuali endpoint reveal (owner)."""

    generated_credential: str | None = None


class GatewayShareCreate(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    permission: str = "use"

    @field_validator("permission")
    @classmethod
    def _validate_permission(cls, v: str) -> str:
        if v not in SHARE_PERMISSIONS:
            raise ValueError(
                f"permission harus salah satu dari {list(SHARE_PERMISSIONS)}"
            )
        return v


class GatewayShareOut(BaseModel):
    id: UUID
    gateway_id: UUID
    permission: str
    created_at: int
    shared_with: GatewayOwnerInfo

    class Config:
        from_attributes = True


class CredentialRevealOut(BaseModel):
    id: UUID
    credential_type: str | None = None
    secret: str
    revealed_at: int


class GatewaySessionOut(BaseModel):
    gateway_id: UUID
    token: str
    expires_at: int
    # URL proxy gateway tempat token dipakai (jika host Sets known).
    session_url: str | None = None


class SessionExchangeRequest(BaseModel):
    token: str = Field(min_length=1)


class SessionRefreshOut(BaseModel):
    """Hasil penyegaran masa hidup sesi.

    `expires_at` = batas idle baru (yang digeser), `hard_expires_at` =
    batas mutlak yang tidak pernah digeser.
    """

    gateway_id: UUID
    expires_at: int
    hard_expires_at: int


class SessionCloseOut(BaseModel):
    """Hasil pencabutan sesi."""

    gateway_id: UUID
    revoked: bool
    message: str


class SessionExchangeOut(BaseModel):
    gateway_id: UUID
    # Tipe menentukan adapter yang dipakai proxy (ssh, rdp, db, ...).
    gateway_type: str
    name: str | None = None
    host: str
    port: int | None = None
    login_username: str | None = None
    credential_type: str | None = None
    secret: str | None = None


class GatewayAuditLogOut(BaseModel):
    id: UUID
    gateway_id: UUID | None = None
    actor_id: UUID | None = None
    action: str
    detail: str | None = None
    created_at: int

    class Config:
        from_attributes = True


class GatewayResetResult(BaseModel):
    """Hasil reset kredensial.

    `secret` sengaja TIDAK ada di sini — nilai baru hanya bisa diambil
    owner lewat endpoint reveal.
    """

    id: UUID
    credential_version: int
    credential_updated_at: int | None = None
    credential_reset_at: int | None = None
    message: str
