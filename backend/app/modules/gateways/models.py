"""Model untuk Remote Gateway — koneksi yang dibuat user sendiri.

Empat tabel:

- `gateways`   — satu record koneksi (SSH, RDP, DB, dsb.) milik satu user.
- `gateway_shares` — record gateway yang dibagikan ke user lain.
- `gateway_audit_log` — jejak aksi penting (buat, edit, share, reveal,
  reset kredensial, terbitnya sesi).
- `gateway_sessions` — sesi aktif yang sedang dibuka lewat broker.

Catatan desain kredensial:

- `credential_secret` SELALU ciphertext Fernet. Tidak ada endpoint yang
  mengembalikan kolom ini ke admin — hanya owner (lihat router).
- `credential_version` naik setiap kali secret dirotasi. Token sesi
  broker membawa versi ini, sehingga sesi lama otomatis invalid begitu
  kredensial berubah.

Catatan desain sesi:

- Token sesi membawa claim `sid` yang menunjuk baris `gateway_sessions`.
  Baris itu yang menyimpan masa hidup idle dan status pencabutan — JWT
  sendiri tidak bisa dicabut karena tidak menyimpan state.
- `expires_at` (idle) digeser tiap kali sesi disegarkan; `hard_expires_at`
  adalah batas mutlak yang tidak pernah digeser, sehingga token bocor
  tidak bisa dipakai selamanya.
"""
from __future__ import annotations

import time
import uuid

from sqlalchemy import (
    BigInteger,
    Boolean,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


# Tipe gateway = 7 tab di UI (lihat frontend/src/pages/gateways).
GATEWAY_TYPE_SSH = "ssh"
GATEWAY_TYPE_RDP = "rdp"
GATEWAY_TYPE_DB = "db"
GATEWAY_TYPE_COMPUTE = "compute"
GATEWAY_TYPE_CONTAINERS = "containers"
GATEWAY_TYPE_STORAGE = "storage"
GATEWAY_TYPE_TUNNEL = "tunnel"

GATEWAY_TYPES: tuple[str, ...] = (
    GATEWAY_TYPE_SSH,
    GATEWAY_TYPE_RDP,
    GATEWAY_TYPE_DB,
    GATEWAY_TYPE_COMPUTE,
    GATEWAY_TYPE_CONTAINERS,
    GATEWAY_TYPE_STORAGE,
    GATEWAY_TYPE_TUNNEL,
)

# Tipe kredensial yang bisa disimpan.
CREDENTIAL_TYPE_PASSWORD = "password"
CREDENTIAL_TYPE_PRIVATE_KEY = "private_key"
CREDENTIAL_TYPE_TOKEN = "token"
CREDENTIAL_TYPE_NONE = "none"

CREDENTIAL_TYPES: tuple[str, ...] = (
    CREDENTIAL_TYPE_PASSWORD,
    CREDENTIAL_TYPE_PRIVATE_KEY,
    CREDENTIAL_TYPE_TOKEN,
    CREDENTIAL_TYPE_NONE,
)

# Permission share. Default "use": penerima boleh memakai & melihat
# metadata, tidak boleh edit/hapus/reveal/share ulang.
SHARE_PERMISSION_USE = "use"

SHARE_PERMISSIONS: tuple[str, ...] = (SHARE_PERMISSION_USE,)

# Aksi yang dicatat di audit log.
AUDIT_CREATE = "create"
AUDIT_UPDATE = "update"
AUDIT_DELETE = "delete"
AUDIT_SHARE = "share"
AUDIT_UNSHARE = "unshare"
AUDIT_REVEAL = "reveal"
AUDIT_ROTATE = "rotate"
AUDIT_RESET_BY_ADMIN = "reset_by_admin"
AUDIT_SESSION_ISSUED = "session_issued"
AUDIT_SESSION_EXCHANGE = "session_exchange"
AUDIT_REVOKE_SESSIONS = "revoke_sessions"
AUDIT_SESSION_REFRESH = "session_refresh"
AUDIT_SESSION_CLOSE = "session_close"


class Gateway(Base):
    __tablename__ = "gateways"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    gateway_type: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    subtype: Mapped[str | None] = mapped_column(String(60), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    host: Mapped[str] = mapped_column(String(255), nullable=False)
    port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    login_username: Mapped[str | None] = mapped_column(String(100), nullable=True)

    credential_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # Ciphertext Fernet — tidak pernah dikirim apa adanya ke client.
    credential_secret: Mapped[str | None] = mapped_column(Text, nullable=True)
    credential_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    credential_updated_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Terisi saat admin mereset kredensial → owner melihat banner di UI.
    credential_reset_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    credential_reset_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    # Template koneksi tanpa secret (mis. postgresql://user@host:5432/db).
    connection_uri: Mapped[str | None] = mapped_column(Text, nullable=True)
    meta: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
    updated_at: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=lambda: int(time.time()),
        onupdate=lambda: int(time.time()),
    )

    owner = relationship("User", foreign_keys=[owner_id])
    shares = relationship(
        "GatewayShare",
        back_populates="gateway",
        cascade="all, delete-orphan",
    )


class GatewayShare(Base):
    __tablename__ = "gateway_shares"
    __table_args__ = (
        UniqueConstraint("gateway_id", "shared_with_id", name="uq_gateway_share"),
        Index("ix_gateway_shares_shared_with_id", "shared_with_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    gateway_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("gateways.id", ondelete="CASCADE"), nullable=False
    )
    shared_with_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    permission: Mapped[str] = mapped_column(
        String(20), nullable=False, default=SHARE_PERMISSION_USE
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )

    gateway = relationship("Gateway", back_populates="shares")
    shared_with = relationship("User", foreign_keys=[shared_with_id])
    sharer = relationship("User", foreign_keys=[created_by])


class GatewaySession(Base):
    """Sesi broker yang sedang hidup.

    Token sesi (JWT) menunjuk baris ini lewat claim `sid`. Karena JWT
    tidak menyimpan state, pencabutan dan perpanjangan idle harus
    dicatat di sini.
    """

    __tablename__ = "gateway_sessions"
    __table_args__ = (
        Index("ix_gateway_sessions_gateway_id", "gateway_id"),
        Index("ix_gateway_sessions_user_id", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    gateway_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("gateways.id", ondelete="CASCADE"), nullable=False
    )
    # Siapa yang membuka sesi (owner, penerima share, atau admin).
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Batas idle: digeser setiap kali sesi disegarkan.
    expires_at: Mapped[int] = mapped_column(BigInteger, nullable=False)
    # Batas mutlak: tidak pernah digeser, jadi token bocor punya umur
    # maksimum yang pasti.
    hard_expires_at: Mapped[int] = mapped_column(BigInteger, nullable=False)
    # Terisi saat sesi dicabut (user menekan "Putuskan sesi" atau admin
    # mencabut seluruh sesi gateway).
    revoked_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_seen_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )

    gateway = relationship("Gateway")
    user = relationship("User")


class GatewayAuditLog(Base):
    __tablename__ = "gateway_audit_logs"
    __table_args__ = (Index("ix_gateway_audit_logs_gateway_id", "gateway_id"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # SET NULL, bukan CASCADE: jejak audit tetap walau gateway dihapus.
    gateway_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("gateways.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )

    actor = relationship("User", foreign_keys=[actor_id])
