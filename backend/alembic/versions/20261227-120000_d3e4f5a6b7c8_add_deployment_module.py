"""add_deployment_module

Membuat tabel untuk modul Service Form — App Deployment (PRD bagian 1-32):

- course_codes            — master kode MK.
- deployment_projects     — record utama aplikasi.
- deployment_members      — anggota kelompok.
- deployment_services     — service per aplikasi (frontend/backend/worker).
- deployment_env_vars     — environment variable (nilai terenkripsi).
- deployment_env_versions — riwayat versi env.
- deployment_runs         — riwayat eksekusi deploy.
- deployment_approvals    — persetujuan tahap 1 & 2.
- deployment_extensions   — pengajuan perpanjangan masa aktif.
- port_allocations        — alokasi host port.
- deployment_audit_logs   — jejak audit.

Revision ID: d3e4f5a6b7c8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-27 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "d3e4f5a6b7c8"
down_revision: Union[str, None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _now() -> sa.text:
    return sa.text("0")


def upgrade() -> None:
    # ------------------------------------------------------------------
    # course_codes
    # ------------------------------------------------------------------
    op.create_table(
        "course_codes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("short_code", sa.String(length=32), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index("ix_course_codes_code", "course_codes", ["code"], unique=True)

    # ------------------------------------------------------------------
    # deployment_projects
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_projects",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        # Identitas & asal
        sa.Column("app_name", sa.String(length=100), nullable=False),
        sa.Column("category", sa.String(length=30), nullable=False),
        sa.Column("scheme", sa.String(length=20), nullable=False),
        sa.Column("course_code", sa.String(length=32), nullable=True),
        sa.Column("course_name", sa.String(length=150), nullable=True),
        sa.Column("project_year", sa.Integer(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False, server_default=""),
        sa.Column("target_users", postgresql.JSONB(), nullable=True),
        sa.Column("user_estimate", sa.String(length=20), nullable=False, server_default="lt_50"),
        sa.Column("benefits", postgresql.JSONB(), nullable=True),
        sa.Column("features", postgresql.JSONB(), nullable=True),
        # Timeline
        sa.Column("start_date", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("end_date", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("deadline", sa.BigInteger(), nullable=False, server_default="0"),
        # Repository
        sa.Column("repo_source", sa.String(length=20), nullable=False, server_default="new"),
        sa.Column("github_username", sa.String(length=100), nullable=True),
        sa.Column("repo_url", sa.String(length=255), nullable=True),
        sa.Column("repo_name", sa.String(length=150), nullable=False, server_default=""),
        sa.Column("repo_branch", sa.String(length=100), nullable=False, server_default="main"),
        # Database & storage
        sa.Column("db_types", postgresql.JSONB(), nullable=True),
        sa.Column("storage_types", postgresql.JSONB(), nullable=True),
        sa.Column("db_name", sa.String(length=150), nullable=True),
        sa.Column("db_user", sa.String(length=150), nullable=True),
        sa.Column("bucket_name", sa.String(length=150), nullable=True),
        sa.Column("s3_user", sa.String(length=150), nullable=True),
        # Orang
        sa.Column(
            "requester_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column(
            "group_leader_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column(
            "supervisor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        # Status & lifecycle
        sa.Column("status", sa.String(length=30), nullable=False, server_default="draft"),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("always_active", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_imported", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("total_extension_days", sa.Integer(), nullable=False, server_default="0"),
        # Tahap 2
        sa.Column("architecture", sa.String(length=30), nullable=True),
        sa.Column("build_method", sa.String(length=30), nullable=True),
        sa.Column("build_file", sa.String(length=255), nullable=True),
        sa.Column("subdomain", sa.String(length=63), nullable=True),
        sa.Column("custom_domain", sa.String(length=255), nullable=True),
        sa.Column("host_port", sa.Integer(), nullable=True),
        sa.Column("tunnel_status", sa.String(length=30), nullable=False, server_default="none"),
        sa.Column("cloudflare_record_id", sa.String(length=100), nullable=True),
        sa.Column("cors_origins", postgresql.JSONB(), nullable=True),
        sa.Column("demo_username", sa.String(length=150), nullable=True),
        sa.Column("demo_password", sa.Text(), nullable=True),
        sa.Column("demo_notes", sa.Text(), nullable=True),
        sa.Column("admin_notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
        sa.Column("updated_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index(
        "ix_deployment_projects_requester_id", "deployment_projects", ["requester_id"]
    )
    op.create_index("ix_deployment_projects_status", "deployment_projects", ["status"])
    op.create_index("ix_deployment_projects_subdomain", "deployment_projects", ["subdomain"])

    # ------------------------------------------------------------------
    # deployment_members
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_members",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column("is_leader", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("removed_at", sa.BigInteger(), nullable=True),
        sa.Column(
            "added_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
        sa.UniqueConstraint("project_id", "user_id", name="uq_dep_member"),
    )
    op.create_index("ix_deployment_members_project_id", "deployment_members", ["project_id"])
    op.create_index("ix_deployment_members_user_id", "deployment_members", ["user_id"])

    # ------------------------------------------------------------------
    # deployment_services
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_services",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=30), nullable=False),
        sa.Column("display_name", sa.String(length=100), nullable=False, server_default=""),
        sa.Column("build_file", sa.String(length=255), nullable=True),
        sa.Column("internal_port", sa.Integer(), nullable=True),
        sa.Column("health_url", sa.String(length=255), nullable=True),
        sa.Column("health_path", sa.String(length=255), nullable=False, server_default="/health"),
        sa.Column("health_timeout_ms", sa.Integer(), nullable=False, server_default="5000"),
        sa.Column("persistent_volume", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("volume_path", sa.String(length=255), nullable=True),
        sa.Column("volume_size_mb", sa.Integer(), nullable=True),
        sa.Column("cpu_limit", sa.Float(), nullable=True),
        sa.Column("memory_limit_mb", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index(
        "ix_deployment_services_project_id", "deployment_services", ["project_id"]
    )

    # ------------------------------------------------------------------
    # deployment_env_vars
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_env_vars",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("key", sa.String(length=150), nullable=False),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column("is_private", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
        sa.Column("updated_at", sa.BigInteger(), nullable=False, server_default=_now()),
        sa.UniqueConstraint("project_id", "key", name="uq_dep_env_key"),
    )
    op.create_index("ix_deployment_env_vars_project_id", "deployment_env_vars", ["project_id"])

    # ------------------------------------------------------------------
    # deployment_env_versions
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_env_versions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("changed_keys", postgresql.JSONB(), nullable=True),
        sa.Column(
            "actor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index(
        "ix_deployment_env_versions_project_id", "deployment_env_versions", ["project_id"]
    )

    # ------------------------------------------------------------------
    # deployment_runs
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("branch", sa.String(length=100), nullable=False, server_default="main"),
        sa.Column("commit_sha", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="pending"),
        sa.Column("log", sa.Text(), nullable=True),
        sa.Column(
            "actor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index("ix_deployment_runs_project_id", "deployment_runs", ["project_id"])

    # ------------------------------------------------------------------
    # deployment_approvals
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_approvals",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("stage", sa.Integer(), nullable=False),
        sa.Column(
            "approver_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("decision", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("decided_at", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index("ix_deployment_approvals_project_id", "deployment_approvals", ["project_id"])

    # ------------------------------------------------------------------
    # deployment_extensions
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_extensions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("supervisor_decision", sa.String(length=20), nullable=True),
        sa.Column("admin_decision", sa.String(length=20), nullable=True),
        sa.Column(
            "requested_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index(
        "ix_deployment_extensions_project_id", "deployment_extensions", ["project_id"]
    )
    op.create_index("ix_deployment_extensions_status", "deployment_extensions", ["status"])

    # ------------------------------------------------------------------
    # port_allocations
    # ------------------------------------------------------------------
    op.create_table(
        "port_allocations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("port", sa.Integer(), nullable=False),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("allocated_at", sa.BigInteger(), nullable=False, server_default=_now()),
        sa.Column("released_at", sa.BigInteger(), nullable=True),
    )
    op.create_index("ix_port_allocations_port", "port_allocations", ["port"], unique=True)
    op.create_index("ix_port_allocations_project_id", "port_allocations", ["project_id"])

    # ------------------------------------------------------------------
    # deployment_audit_logs
    # ------------------------------------------------------------------
    op.create_table(
        "deployment_audit_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("deployment_projects.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("entity", sa.String(length=40), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=True),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column(
            "actor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column("changes", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False, server_default=_now()),
    )
    op.create_index(
        "ix_deployment_audit_logs_project_id", "deployment_audit_logs", ["project_id"]
    )



def downgrade() -> None:
    op.drop_index("ix_deployment_audit_logs_project_id", table_name="deployment_audit_logs")
    op.drop_table("deployment_audit_logs")
    op.drop_index("ix_port_allocations_project_id", table_name="port_allocations")
    op.drop_index("ix_port_allocations_port", table_name="port_allocations")
    op.drop_table("port_allocations")
    op.drop_index("ix_deployment_extensions_status", table_name="deployment_extensions")
    op.drop_index("ix_deployment_extensions_project_id", table_name="deployment_extensions")
    op.drop_table("deployment_extensions")
    op.drop_index("ix_deployment_approvals_project_id", table_name="deployment_approvals")
    op.drop_table("deployment_approvals")
    op.drop_index("ix_deployment_runs_project_id", table_name="deployment_runs")
    op.drop_table("deployment_runs")
    op.drop_index("ix_deployment_env_versions_project_id", table_name="deployment_env_versions")
    op.drop_table("deployment_env_versions")
    op.drop_index("ix_deployment_env_vars_project_id", table_name="deployment_env_vars")
    op.drop_table("deployment_env_vars")
    op.drop_index("ix_deployment_services_project_id", table_name="deployment_services")
    op.drop_table("deployment_services")
    op.drop_index("ix_deployment_members_user_id", table_name="deployment_members")
    op.drop_index("ix_deployment_members_project_id", table_name="deployment_members")
    op.drop_table("deployment_members")
    op.drop_index("ix_deployment_projects_subdomain", table_name="deployment_projects")
    op.drop_index("ix_deployment_projects_status", table_name="deployment_projects")
    op.drop_index("ix_deployment_projects_requester_id", table_name="deployment_projects")
    op.drop_table("deployment_projects")
    op.drop_index("ix_course_codes_code", table_name="course_codes")
    op.drop_table("course_codes")
