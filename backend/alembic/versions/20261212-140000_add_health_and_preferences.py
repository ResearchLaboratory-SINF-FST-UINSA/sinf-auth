"""add_health_and_preferences

Menambahkan fitur health-check aplikasi dan preferensi tampilan per user:

- `external_applications` — 4 kolom health (enable, URL, path, timeout).
- `user_app_preferences`  — preferensi kategori/bookmark/urutan per user.
- `app_health_states`     — status kesehatan terakhir per aplikasi, dipakai
                           sebagai dasar deteksi transisi untuk alert email.

Revision ID: c1e2f3a4b5d6
Revises: b2c4d6e8f0a1
Create Date: 2026-12-12 14:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "c1e2f3a4b5d6"
down_revision: Union[str, None] = "b2c4d6e8f0a1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -- Health check per aplikasi --------------------------------------
    op.add_column(
        "external_applications",
        sa.Column("health_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    op.add_column(
        "external_applications",
        sa.Column("health_url", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "external_applications",
        sa.Column("health_path", sa.String(length=255), nullable=False, server_default="/health"),
    )
    op.add_column(
        "external_applications",
        sa.Column("health_timeout_ms", sa.Integer(), nullable=False, server_default="5000"),
    )

    # -- Preferensi tampilan per user ------------------------------------
    op.create_table(
        "user_app_preferences",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("categories", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("app_categories", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("favorites", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("sort_mode", sa.String(length=20), nullable=False),
        sa.Column("view_mode", sa.String(length=10), nullable=False),
        sa.Column("updated_at", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_user_app_preferences_user_id"),
        "user_app_preferences",
        ["user_id"],
        unique=True,
    )

    # -- Status kesehatan terakhir per aplikasi ---------------------------
    op.create_table(
        "app_health_states",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("app_id", sa.UUID(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("http_status", sa.Integer(), nullable=True),
        sa.Column("target", sa.String(length=255), nullable=True),
        sa.Column("last_checked_at", sa.BigInteger(), nullable=False),
        sa.Column("last_changed_at", sa.BigInteger(), nullable=False),
        sa.Column("last_notified_at", sa.BigInteger(), nullable=True),
        sa.Column("notified_status", sa.String(length=20), nullable=True),
        sa.ForeignKeyConstraint(["app_id"], ["external_applications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_app_health_states_app_id"),
        "app_health_states",
        ["app_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_app_health_states_app_id"), table_name="app_health_states")
    op.drop_table("app_health_states")
    op.drop_index(op.f("ix_user_app_preferences_user_id"), table_name="user_app_preferences")
    op.drop_table("user_app_preferences")

    op.drop_column("external_applications", "health_timeout_ms")
    op.drop_column("external_applications", "health_path")
    op.drop_column("external_applications", "health_url")
    op.drop_column("external_applications", "health_enabled")
