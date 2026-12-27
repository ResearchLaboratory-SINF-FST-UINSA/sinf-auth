import uuid
import time
from sqlalchemy import (
    String,
    BigInteger,
    Boolean,
    Text,
    Integer,
    ForeignKey,
    text,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    keycloak_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    username: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    email: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    user_type: Mapped[str] = mapped_column(String(30), default="Internal")
    status: Mapped[str] = mapped_column(String(30), default="ACTIVE")
    created_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()), nullable=False)
    updated_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()), onupdate=lambda: int(time.time()), nullable=False)
    deleted_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    is_email_verified: Mapped[bool] = mapped_column(Boolean, default=False)

    # Relasi
    student_profile = relationship("StudentProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    employee_profile = relationship("EmployeeProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    user_roles = relationship("UserRole", back_populates="user", foreign_keys="UserRole.user_id")
    role_requests = relationship("RoleRequest", back_populates="user", foreign_keys="RoleRequest.user_id")
    login_histories = relationship("LoginHistory", back_populates="user", cascade="all, delete-orphan")
    verifications = relationship("EmailVerification", back_populates="user", cascade="all, delete-orphan")


class StudentProfile(Base):
    __tablename__ = "student_profiles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False)
    nim: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    study_program: Mapped[str] = mapped_column(String(100), default="Sistem Informasi", nullable=False)
    batch_year: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))

    user = relationship("User", back_populates="student_profile")


class EmployeeProfile(Base):
    __tablename__ = "employee_profiles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False)
    nip: Mapped[str | None] = mapped_column(String(50), unique=True, nullable=True)
    nidn: Mapped[str | None] = mapped_column(String(50), unique=True, nullable=True)
    type: Mapped[str] = mapped_column(String(30), nullable=False)  # Dosen | Laboran | Staf
    department: Mapped[str] = mapped_column(String(100), default="Sistem Informasi", nullable=False)
    created_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))

    user = relationship("User", back_populates="employee_profile")


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    keycloak_group_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approver_role_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("roles.id"), nullable=True)
    is_self_claimable: Mapped[bool] = mapped_column(Boolean, default=True)
    # Scope filter untuk halaman manajemen pengguna:
    #   managed_scope → nama program studi yang dicakup (untuk KetuaProdi)
    #   managed_lab   → nama departemen/lab yang dicakup (untuk KetuaLab,
    #                    menggunakan kolom EmployeeProfile.department sebagai
    #                    acuan sampai ada tabel labs terpisah)
    managed_scope: Mapped[str | None] = mapped_column(String(100), nullable=True)
    managed_lab: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))

    approver_role = relationship("Role", remote_side=[id])


class UserRole(Base):
    __tablename__ = "user_roles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    role_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("roles.id"), nullable=False)
    assigned_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    assigned_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))
    revoked_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    user = relationship("User", back_populates="user_roles", foreign_keys=[user_id])
    role = relationship("Role")
    assigner = relationship("User", foreign_keys=[assigned_by])


class RoleRequest(Base):
    __tablename__ = "role_requests"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    role_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("roles.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="pending")  # pending | approved | rejected
    supporting_doc_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    rejection_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))

    user = relationship("User", back_populates="role_requests", foreign_keys=[user_id])
    role = relationship("Role")
    reviewer = relationship("User", foreign_keys=[reviewed_by])


class ExternalApplication(Base):
    __tablename__ = "external_applications"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    app_url: Mapped[str] = mapped_column(String(255), nullable=False)
    icon_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    # Metadata aplikasi (ditampilkan di kartu aplikasi portal)
    version: Mapped[str | None] = mapped_column(String(50), nullable=True)
    short_description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    full_description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Status manual yang disetel admin (memtenance/info), terpisah dari
    # hasil health check. `manual_status` = "maintenance" | "info" | NULL.
    manual_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Asal aplikasi: "manual" (didaftarkan admin) atau "deployment"
    # (dibuat otomatis oleh modul App Deployment).
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, default="manual", server_default=text("'manual'")
    )
    #: Proyek App Deployment asal (kalau source = "deployment").
    deployment_project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True, index=True
    )

    # Koneksi lokal untuk Cloudflare Tunnel (penting untuk app manual:
    # tunnel meneruskan subdomain ke host:port ini).
    host: Mapped[str | None] = mapped_column(String(255), nullable=True)
    port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    subdomain: Mapped[str | None] = mapped_column(
        String(63), nullable=True, index=True
    )
    tunnel_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="none", server_default=text("'none'")
    )
    cloudflare_record_id: Mapped[str | None] = mapped_column(
        String(100), nullable=True
    )

    # Health check
    health_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    health_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    health_path: Mapped[str] = mapped_column(String(255), default="/health", server_default="/health")
    health_timeout_ms: Mapped[int] = mapped_column(Integer, default=5000, server_default="5000")

    allowed_roles = relationship("ApplicationAllowedRole", back_populates="application", cascade="all, delete-orphan")


class ApplicationAllowedRole(Base):
    __tablename__ = "application_allowed_roles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    application_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("external_applications.id"), nullable=False)
    role_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("roles.id"), nullable=False)

    application = relationship("ExternalApplication", back_populates="allowed_roles")
    role = relationship("Role")


class LoginHistory(Base):
    __tablename__ = "login_history"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    device: Mapped[str | None] = mapped_column(String(100), nullable=True)
    login_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))

    user = relationship("User", back_populates="login_histories")


class EmailVerification(Base):
    __tablename__ = "email_verifications"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    email: Mapped[str] = mapped_column(String(100), nullable=False)
    otp_code: Mapped[str] = mapped_column(String(6), nullable=False)
    type: Mapped[str] = mapped_column(String(30), nullable=False)
    expires_at: Mapped[int] = mapped_column(BigInteger, nullable=False)
    is_used: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[int] = mapped_column(BigInteger, default=lambda: int(time.time()))

    user = relationship("User", back_populates="verifications")


class UserAppPreference(Base):
    """Preferensi tampilan aplikasi milik satu user (kategori, bookmark, urutan)."""

    __tablename__ = "user_app_preferences"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)

    categories: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True, default=list)
    app_categories: Mapped[dict | None] = mapped_column(JSONB, nullable=True, default=dict)
    favorites: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)

    sort_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="default")
    view_mode: Mapped[str] = mapped_column(String(10), nullable=False, default="grid")

    updated_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=lambda: int(time.time()))


class AppHealthState(Base):
    """Status kesehatan terakhir per aplikasi — dasar deteksi transisi untuk alert."""

    __tablename__ = "app_health_states"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    app_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("external_applications.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)

    status: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target: Mapped[str | None] = mapped_column(String(255), nullable=True)

    last_checked_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_changed_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_notified_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    notified_status: Mapped[str | None] = mapped_column(String(20), nullable=True)