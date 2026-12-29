"""Model untuk modul Service Form — App Deployment.

Satu record `DeploymentProject` mewakili satu aplikasi dari proyek dimulai
sampai di-suspend dan di-arsipkan. Record ini menghubungkan repo GitHub,
database, bucket, subdomain, port host, dan status kesehatan tiap service.

Tabel yang dibuat modul ini:
- `course_codes`             — master kode MK (diisi admin lewat impor CSV).
- `deployment_projects`      — record utama aplikasi.
- `deployment_members`       — anggota kelompok (serta ketua).
- `deployment_services`      — service per aplikasi (frontend/backend/worker).
- `deployment_env_vars`      — environment variable (nilai terenkripsi).
- `deployment_env_versions`  — riwayat versi perubahan env.
- `deployment_runs`          — riwayat eksekusi deploy.
- `deployment_approvals`     — persetujuan tahap 1 dan tahap 2.
- `deployment_extensions`    — pengajuan perpanjangan masa aktif.
- `port_allocations`         — alokasi host port.
- `deployment_audit_logs`    — jejak audit perubahan penting.

Catatan umum:
- Waktu disimpan sebagai epoch detik (BigInteger) dalam UTC, ditampilkan
  sebagai WIB di lapisan FE — konsisten dengan tabel lain di schema ini.
- Nilai rahasia (env private, password demo) disimpan terenkripsi via
  `app.core.crypto.encrypt_secret`; kolomnya hanya berisi ciphertext.
"""
from __future__ import annotations

import time
import uuid

from sqlalchemy import (
    BigInteger,
    Boolean,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


# ======================================================================
# Konstanta status & enumerasi
# ======================================================================

STATUS_DRAFT = "draft"
STATUS_PENDING_APPROVAL = "pending_approval"
STATUS_REJECTED = "rejected"
STATUS_PROVISIONING = "provisioning"
STATUS_REPO_READY = "repo_ready"
STATUS_READY_TO_DEPLOY = "ready_to_deploy"
STATUS_DEPLOYING = "deploying"
STATUS_DEPLOYED = "deployed"
STATUS_SUSPENDED = "suspended"
STATUS_ARCHIVED = "archived"

PROJECT_STATUSES: tuple[str, ...] = (
    STATUS_DRAFT,
    STATUS_PENDING_APPROVAL,
    STATUS_REJECTED,
    STATUS_PROVISIONING,
    STATUS_REPO_READY,
    STATUS_READY_TO_DEPLOY,
    STATUS_DEPLOYING,
    STATUS_DEPLOYED,
    STATUS_SUSPENDED,
    STATUS_ARCHIVED,
)

CATEGORY_TUGAS = "tugas"
CATEGORY_PENELITIAN = "penelitian"
CATEGORY_PRAKTIKUM = "praktikum"
CATEGORY_MANDIRI = "mandiri"

CATEGORIES: tuple[str, ...] = (
    CATEGORY_TUGAS,
    CATEGORY_PENELITIAN,
    CATEGORY_PRAKTIKUM,
    CATEGORY_MANDIRI,
)

#: Kategori yang wajib memakai kode MK.
CATEGORIES_REQUIRING_CODE: tuple[str, ...] = (
    CATEGORY_TUGAS,
    CATEGORY_PENELITIAN,
    CATEGORY_PRAKTIKUM,
)

SCHEME_INDIVIDUAL = "individual"
SCHEME_KELOMPOK = "kelompok"
SCHEMES: tuple[str, ...] = (SCHEME_INDIVIDUAL, SCHEME_KELOMPOK)

ARCH_SINGLE = "single"
ARCH_FRONTEND_BACKEND = "frontend_backend"
ARCH_WITH_WORKER = "with_worker"
ARCHITECTURES: tuple[str, ...] = (ARCH_SINGLE, ARCH_FRONTEND_BACKEND, ARCH_WITH_WORKER)

BUILD_DOCKERFILE = "dockerfile"
BUILD_COMPOSE = "docker-compose"
BUILD_NIXPACKS = "nixpacks"
BUILD_STATIC = "static"
BUILD_METHODS: tuple[str, ...] = (
    BUILD_DOCKERFILE,
    BUILD_COMPOSE,
    BUILD_NIXPACKS,
    BUILD_STATIC,
)

SERVICE_FRONTEND = "frontend"
SERVICE_BACKEND = "backend"
SERVICE_WORKER = "worker"

USER_ESTIMATE_SMALL = "lt_50"
USER_ESTIMATE_MEDIUM = "50_200"
USER_ESTIMATE_LARGE = "gt_200"
USER_ESTIMATES: tuple[str, ...] = (
    USER_ESTIMATE_SMALL,
    USER_ESTIMATE_MEDIUM,
    USER_ESTIMATE_LARGE,
)


class CourseCode(Base):
    """Master kode mata kuliah — sumber dropdown kode MK."""

    __tablename__ = "course_codes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    # Kode pendek yang dipakai di nama repo, mis. "IF2301". Kalau kosong,
    # dipakai `code` apa adanya.
    short_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )


class DeploymentProject(Base):
    """Record utama satu aplikasi."""

    __tablename__ = "deployment_projects"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )

    # -- Identitas & asal (tahap 1) -------------------------------------
    app_name: Mapped[str] = mapped_column(String(100), nullable=False)
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    scheme: Mapped[str] = mapped_column(String(20), nullable=False)
    course_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    course_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    project_year: Mapped[int] = mapped_column(Integer, nullable=False)

    purpose: Mapped[str] = mapped_column(Text, nullable=False, default="")
    target_users: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)
    user_estimate: Mapped[str] = mapped_column(
        String(20), nullable=False, default=USER_ESTIMATE_SMALL
    )
    benefits: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)
    features: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)

    # -- Timeline (epoch detik UTC) -------------------------------------
    start_date: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    end_date: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    deadline: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)

    # -- Repository ------------------------------------------------------
    repo_source: Mapped[str] = mapped_column(String(20), nullable=False, default="new")
    github_username: Mapped[str | None] = mapped_column(String(100), nullable=True)
    repo_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    repo_name: Mapped[str] = mapped_column(String(150), nullable=False, default="")
    repo_branch: Mapped[str] = mapped_column(
        String(100), nullable=False, default="main"
    )

    # -- Database & storage ---------------------------------------------
    db_types: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)
    storage_types: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)
    db_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    db_user: Mapped[str | None] = mapped_column(String(150), nullable=True)
    db_host: Mapped[str | None] = mapped_column(String(150), nullable=True)
    db_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Ciphertext Fernet password user database proyek.
    db_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    bucket_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    s3_user: Mapped[str | None] = mapped_column(String(150), nullable=True)
    s3_access_key: Mapped[str | None] = mapped_column(String(150), nullable=True)
    s3_secret_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    s3_policy_name: Mapped[str | None] = mapped_column(String(150), nullable=True)

    # -- Orang ------------------------------------------------------------
    requester_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True
    )
    group_leader_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    supervisor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )

    # -- Status & lifecycle ----------------------------------------------
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default=STATUS_DRAFT, index=True
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    always_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_imported: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    total_extension_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )

    # -- Tahap 2: spesifikasi teknis -------------------------------------
    architecture: Mapped[str | None] = mapped_column(String(30), nullable=True)
    build_method: Mapped[str | None] = mapped_column(String(30), nullable=True)
    build_file: Mapped[str | None] = mapped_column(String(255), nullable=True)
    subdomain: Mapped[str | None] = mapped_column(String(63), nullable=True, index=True)
    #: Ikon aplikasi (URL) — disamakan dengan kolom ikon pada aplikasi portal.
    icon_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    #: Host tempat aplikasi berjalan (dipakai untuk Cloudflare Tunnel).
    host: Mapped[str | None] = mapped_column(String(255), nullable=True)
    custom_domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    host_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: Id environment Portainer tujuan (standalone atau swarm). Kosong →
    #: pakai default global dari konfigurasi deployment.
    portainer_endpoint_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tunnel_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="none"
    )
    cloudflare_record_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    cors_origins: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)

    # -- Tahap 2: kredensial demo & catatan ------------------------------
    demo_username: Mapped[str | None] = mapped_column(String(150), nullable=True)
    demo_role: Mapped[str | None] = mapped_column(String(100), nullable=True)
    demo_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    demo_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    admin_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
    updated_at: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=lambda: int(time.time()),
        onupdate=lambda: int(time.time()),
    )

    # `lazy="selectin"` — relasi dimuat otomatis saat proyek diambil,
    # termasuk lewat `db.get()`. Tanpa ini, lazy load di dalam async
    # (mis. task provisioning di latar belakang) melempar MissingGreenlet.
    members = relationship(
        "DeploymentMember",
        back_populates="project",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    supervisors = relationship(
        "DeploymentSupervisor",
        back_populates="project",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    services = relationship(
        "DeploymentService",
        back_populates="project",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    env_vars = relationship(
        "DeploymentEnvVar",
        back_populates="project",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class DeploymentMember(Base):
    """Anggota kelompok. `removed_at` terisi bila dikeluarkan."""

    __tablename__ = "deployment_members"
    __table_args__ = (UniqueConstraint("project_id", "user_id", name="uq_dep_member"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True
    )
    is_leader: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    removed_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    added_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )

    project = relationship("DeploymentProject", back_populates="members")
    # `user_id` dan `added_by` sama-sama menunjuk ke `users` — join-nya
    # harus eksplisit supaya SQLAlchemy tidak ambigu.
    user = relationship("User", foreign_keys=[user_id], lazy="selectin")


class DeploymentSupervisor(Base):
    """Dosen pembimbing. Satu proyek boleh punya lebih dari satu."""

    __tablename__ = "deployment_project_supervisors"
    __table_args__ = (
        UniqueConstraint("project_id", "user_id", name="uq_dep_supervisor"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )

    project = relationship("DeploymentProject", back_populates="supervisors")
    user = relationship("User", foreign_keys=[user_id], lazy="selectin")


class DeploymentService(Base):
    """Satu service dalam aplikasi (frontend, backend, atau worker).

    Health check tiap service mengikuti standar yang sama dengan probe
    `app.modules.users.health_service`: HTTP 200-399 = Online, 4xx/5xx =
    Gangguan, TCP gagal = Mati.
    """

    __tablename__ = "deployment_services"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(30), nullable=False)
    display_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    build_file: Mapped[str | None] = mapped_column(String(255), nullable=True)
    internal_port: Mapped[int | None] = mapped_column(Integer, nullable=True)

    health_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    health_path: Mapped[str] = mapped_column(
        String(255), nullable=False, default="/health", server_default="/health"
    )
    health_timeout_ms: Mapped[int] = mapped_column(
        Integer, nullable=False, default=5000, server_default="5000"
    )

    persistent_volume: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    volume_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    volume_size_mb: Mapped[int | None] = mapped_column(Integer, nullable=True)

    cpu_limit: Mapped[float | None] = mapped_column(nullable=True)
    memory_limit_mb: Mapped[int | None] = mapped_column(Integer, nullable=True)

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )

    project = relationship("DeploymentProject", back_populates="services")


class DeploymentEnvVar(Base):
    """Environment variable satu aplikasi.

    `value` berisi ciphertext untuk baris private. Baris sistem (blok 1)
    disimpan apa adanya karena isinya memang harus terlihat admin.
    """

    __tablename__ = "deployment_env_vars"
    __table_args__ = (UniqueConstraint("project_id", "key", name="uq_dep_env_key"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    key: Mapped[str] = mapped_column(String(150), nullable=False)
    value: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_private: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    current_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
    updated_at: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=lambda: int(time.time()),
        onupdate=lambda: int(time.time()),
    )

    project = relationship("DeploymentProject", back_populates="env_vars")


class DeploymentEnvVersion(Base):
    """Riwayat versi perubahan env. Hanya metadata — nilai tidak disimpan."""

    __tablename__ = "deployment_env_versions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    changed_keys: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )


class DeploymentRun(Base):
    """Riwayat eksekusi deploy."""

    __tablename__ = "deployment_runs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    branch: Mapped[str] = mapped_column(String(100), nullable=False, default="main")
    commit_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending")
    log: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )


class DeploymentApproval(Base):
    """Persetujuan tahap 1 (dosen pembimbing → admin) dan tahap 2 (admin)."""

    __tablename__ = "deployment_approvals"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    stage: Mapped[int] = mapped_column(Integer, nullable=False)
    approver_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    decision: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending"
    )
    #: "supervisor" atau "admin". NULL = baris lama, disimpulkan dari
    #: approver_id (NULL = admin).
    approver_type: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )


class DeploymentExtension(Base):
    """Pengajuan perpanjangan masa aktif.

    Total perpanjangan kumulatif satu proyek dibatasi 14 hari. Persetujuan
    berurutan: dosen pembimbing, lalu admin.
    """

    __tablename__ = "deployment_extensions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    days: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", index=True
    )
    supervisor_decision: Mapped[str | None] = mapped_column(String(20), nullable=True)
    admin_decision: Mapped[str | None] = mapped_column(String(20), nullable=True)
    requested_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )


class PortAllocation(Base):
    """Alokasi host port. Port tetap terikat saat Suspended, dilepas saat Archived."""

    __tablename__ = "port_allocations"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    port: Mapped[int] = mapped_column(Integer, unique=True, index=True, nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    allocated_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
    released_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class DeploymentAuditLog(Base):
    """Jejak audit perubahan penting."""

    __tablename__ = "deployment_audit_logs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("deployment_projects.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    entity: Mapped[str] = mapped_column(String(40), nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    changes: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
