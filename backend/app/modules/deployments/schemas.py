"""Skema request/response modul Service Form — App Deployment.

Semua timestamp disimpan sebagai epoch detik (UTC) dan ditampilkan sebagai
WIB di lapisan FE.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.deployments.models import (
    ARCHITECTURES,
    BUILD_METHODS,
    CATEGORIES,
    SCHEMES,
    USER_ESTIMATES,
)

#: WIB = UTC+7 (tanpa DST).
WIB = timezone(timedelta(hours=7))


def to_wib(epoch: int | None) -> str | None:
    """Format epoch detik UTC sebagai string WIB (Asia/Jakarta)."""
    if not epoch:
        return None
    return (
        datetime.fromtimestamp(epoch, tz=timezone.utc)
        .astimezone(WIB)
        .strftime("%Y-%m-%d %H:%M")
    )


# ======================================================================
# Enum-ish constants yang dipakai FE
# ======================================================================

CATEGORY_LABELS = {
    "tugas": "Tugas Mata Kuliah",
    "penelitian": "Penelitian",
    "praktikum": "Praktikum",
    "mandiri": "Proyek Mandiri",
}

SCHEME_LABELS = {"individual": "Individu", "kelompok": "Kelompok"}

USER_ESTIMATE_LABELS = {
    "lt_50": "Kurang dari 50",
    "50_200": "50 – 200",
    "gt_200": "Lebih dari 200",
}

ARCHITECTURE_LABELS = {
    "single": "Single app",
    "frontend_backend": "Frontend + backend",
    "with_worker": "Tambah worker atau cron",
}

BUILD_METHOD_LABELS = {
    "dockerfile": "Dockerfile",
    "docker-compose": "docker-compose.yml",
    "nixpacks": "Nixpacks",
    "static": "Static",
}

SERVICE_LABELS = {
    "frontend": "Frontend",
    "backend": "Backend",
    "worker": "Worker / Cron",
}

STATUS_LABELS = {
    "draft": "Draft",
    "pending_approval": "Menunggu Persetujuan",
    "rejected": "Ditolak",
    "repo_ready": "Repo Ready",
    "ready_to_deploy": "Ready to Deploy",
    "deploying": "Deploying",
    "deployed": "Deployed",
    "suspended": "Suspended",
    "archived": "Archived",
}


# ======================================================================
# Tahap 1 — Inisiasi Proyek
# ======================================================================

class Stage1Create(BaseModel):
    category: str
    scheme: str
    course_code: str | None = None
    #: Username akun SINF Gate anggota kelompok (di-resolve ke user id).
    member_usernames: list[str] = Field(default_factory=list)
    #: Username akun SINF Gate dosen pembimbing (di-resolve ke user id).
    supervisor_username: str | None = None
    #: Username SINF Gate dosen pembimbing (boleh lebih dari satu).
    supervisor_usernames: list[str] = Field(default_factory=list)
    supervisor_id: str | None = None
    project_year: int | None = None

    app_name: str = Field(min_length=1, max_length=100)
    purpose: str = ""
    target_users: list[str] = Field(default_factory=list)
    user_estimate: str = "lt_50"
    benefits: list[str] = Field(default_factory=list)
    features: list[str] = Field(default_factory=list)

    start_date: int
    end_date: int
    deadline: int | None = None

    repo_source: str = "new"
    github_username: str | None = None
    repo_url: str | None = None
    repo_branch: str = "main"

    db_types: list[str] = Field(default_factory=list)
    storage_types: list[str] = Field(default_factory=list)

    is_imported: bool = False

    @field_validator("category")
    @classmethod
    def _check_category(cls, v: str) -> str:
        if v not in CATEGORIES:
            raise ValueError(f"Kategori harus salah satu dari: {', '.join(CATEGORIES)}")
        return v

    @field_validator("scheme")
    @classmethod
    def _check_scheme(cls, v: str) -> str:
        if v not in SCHEMES:
            raise ValueError(f"Skema harus salah satu dari: {', '.join(SCHEMES)}")
        return v

    @field_validator("user_estimate")
    @classmethod
    def _check_estimate(cls, v: str) -> str:
        if v not in USER_ESTIMATES:
            raise ValueError("Estimasi pengguna tidak valid")
        return v


class Stage1Update(BaseModel):
    category: str | None = None
    scheme: str | None = None
    course_code: str | None = None
    member_usernames: list[str] | None = None
    supervisor_username: str | None = None
    supervisor_usernames: list[str] | None = None
    supervisor_id: str | None = None
    project_year: int | None = None

    app_name: str | None = Field(default=None, max_length=100)
    purpose: str | None = None
    target_users: list[str] | None = None
    user_estimate: str | None = None
    benefits: list[str] | None = None
    features: list[str] | None = None

    start_date: int | None = None
    end_date: int | None = None
    deadline: int | None = None

    repo_source: str | None = None
    github_username: str | None = None
    repo_url: str | None = None
    repo_branch: str | None = None

    db_types: list[str] | None = None
    storage_types: list[str] | None = None


# ======================================================================
# Tahap 2 — Lengkapi dan Ajukan Deploy
# ======================================================================

class ServiceInput(BaseModel):
    name: str
    display_name: str | None = None
    build_file: str | None = None
    internal_port: int | None = Field(default=None, ge=1, le=65535)
    health_url: str | None = None
    health_path: str = "/health"
    health_timeout_ms: int = Field(default=5000, ge=500, le=120000)
    persistent_volume: bool = False
    volume_path: str | None = None
    volume_size_mb: int | None = Field(default=None, ge=1)
    cpu_limit: float | None = None
    memory_limit_mb: int | None = None

    @field_validator("name")
    @classmethod
    def _check_name(cls, v: str) -> str:
        if v not in ("frontend", "backend", "worker"):
            raise ValueError("Nama service harus frontend, backend, atau worker")
        return v


class EnvInput(BaseModel):
    key: str
    value: str | None = None


class Stage2Payload(BaseModel):
    architecture: str | None = None
    build_method: str | None = None
    build_file: str | None = None
    subdomain: str | None = None
    custom_domain: str | None = None
    icon_url: str | None = None
    cors_origins: list[str] = Field(default_factory=list)
    portainer_endpoint_id: int | None = None
    services: list[ServiceInput] = Field(default_factory=list)
    env_private: list[EnvInput] = Field(default_factory=list)
    env_system: list[EnvInput] = Field(default_factory=list)
    demo_username: str | None = None
    demo_password: str | None = None
    demo_role: str | None = None
    demo_notes: str | None = None
    admin_notes: str | None = None

    @field_validator("architecture")
    @classmethod
    def _check_arch(cls, v: str | None) -> str | None:
        if v is not None and v not in ARCHITECTURES:
            raise ValueError("Arsitektur tidak valid")
        return v

    @field_validator("build_method")
    @classmethod
    def _check_build(cls, v: str | None) -> str | None:
        if v is not None and v not in BUILD_METHODS:
            raise ValueError("Metode build tidak valid")
        return v


# ======================================================================
# Aksi
# ======================================================================

class DecisionPayload(BaseModel):
    note: str | None = None


class RejectPayload(BaseModel):
    reason: str = Field(min_length=1)


class ExtensionCreate(BaseModel):
    days: int = Field(ge=1, le=14)
    reason: str = Field(min_length=1)


class ExtensionDecision(BaseModel):
    decision: Literal["approved", "rejected"]
    note: str | None = None


class MemberPayload(BaseModel):
    user_id: str


# ======================================================================
# Response
# ======================================================================

class SupervisorOut(BaseModel):
    """Dosen pembimbing proyek."""

    id: str
    user_id: str
    username: str | None = None
    full_name: str | None = None
    email: str | None = None


class MemberOut(BaseModel):
    id: str
    user_id: str
    username: str | None = None
    full_name: str | None = None
    email: str | None = None
    is_leader: bool
    removed_at: int | None = None


class ServiceOut(BaseModel):
    id: str
    name: str
    display_name: str
    build_file: str | None = None
    internal_port: int | None = None
    health_url: str | None = None
    health_path: str
    health_timeout_ms: int
    persistent_volume: bool
    volume_path: str | None = None
    volume_size_mb: int | None = None
    cpu_limit: float | None = None
    memory_limit_mb: int | None = None


class EnvOut(BaseModel):
    key: str
    is_private: bool
    is_system: bool
    current_version: int
    """Nilai hanya diisi untuk baris non-private; baris private disamarkan."""
    value: str | None = None


class DatabaseCredentialsOut(BaseModel):
    """Kredensial database proyek — hanya untuk anggota proyek."""

    host: str | None = None
    port: int | None = None
    name: str | None = None
    user: str | None = None
    password: str | None = None
    url: str | None = None


class StorageCredentialsOut(BaseModel):
    """Kredensial object storage proyek (user IAM khusus proyek)."""

    endpoint: str | None = None
    region: str | None = None
    bucket: str | None = None
    access_key: str | None = None
    secret_key: str | None = None


class CredentialsOut(BaseModel):
    database: DatabaseCredentialsOut | None = None
    storage: StorageCredentialsOut | None = None


class CredentialsRotateIn(BaseModel):
    """Permintaan rotasi kredensial proyek."""

    rotate_db_password: bool = False
    rotate_storage_key: bool = False


class EnvVersionOut(BaseModel):
    version: int
    changed_keys: list[str]
    actor_id: str | None = None
    created_at: int


class AuditOut(BaseModel):
    id: str
    entity: str
    entity_id: str | None = None
    action: str
    actor_id: str | None = None
    changes: dict | None = None
    created_at: int


class ExtensionOut(BaseModel):
    id: str
    project_id: str
    days: int
    reason: str
    status: str
    supervisor_decision: str | None = None
    admin_decision: str | None = None
    requested_by: str | None = None
    created_at: int


class ProjectOut(BaseModel):
    id: str
    app_name: str
    category: str
    scheme: str
    course_code: str | None = None
    course_name: str | None = None
    project_year: int
    purpose: str
    target_users: list[str]
    user_estimate: str
    benefits: list[str]
    features: list[str]

    start_date: int
    end_date: int
    deadline: int
    start_date_wib: str | None = None
    end_date_wib: str | None = None
    deadline_wib: str | None = None

    repo_source: str
    github_username: str | None = None
    repo_url: str | None = None
    repo_name: str
    repo_branch: str

    db_types: list[str]
    storage_types: list[str]
    db_name: str | None = None
    db_user: str | None = None
    db_host: str | None = None
    db_port: int | None = None
    bucket_name: str | None = None
    s3_user: str | None = None

    requester_id: str
    requester_name: str | None = None
    group_leader_id: str | None = None
    supervisor_id: str | None = None
    supervisor_name: str | None = None
    supervisors: list[SupervisorOut] = Field(default_factory=list)

    status: str
    rejection_reason: str | None = None
    always_active: bool
    is_imported: bool
    total_extension_days: int

    architecture: str | None = None
    build_method: str | None = None
    build_file: str | None = None
    subdomain: str | None = None
    custom_domain: str | None = None
    icon_url: str | None = None
    host: str | None = None
    host_port: int | None = None
    portainer_endpoint_id: int | None = None
    tunnel_status: str
    cors_origins: list[str]

    demo_username: str | None = None
    demo_role: str | None = None
    has_demo_password: bool = False
    demo_notes: str | None = None
    admin_notes: str | None = None

    members: list[MemberOut] = []
    services: list[ServiceOut] = []
    env_vars: list[EnvOut] = []

    created_at: int
    updated_at: int


class HealthServiceOut(BaseModel):
    id: str
    name: str
    status: str
    latency_ms: int | None = None
    http_status: int | None = None
    message: str
    target: str


class HealthOut(BaseModel):
    status: str
    checked_at: int
    services: list[HealthServiceOut]


class CourseCodeOut(BaseModel):
    code: str
    name: str
    short_code: str | None = None


class RepoNamePreview(BaseModel):
    repo_name: str
    db_name: str | None = None
    bucket_name: str | None = None
