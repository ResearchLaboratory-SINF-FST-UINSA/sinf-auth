"""Kolom sumber aplikasi + kolom tunnel untuk aplikasi portal.

- `external_applications` menyimpan asal aplikasi (manual / deployment),
  proyek deployment asal, serta host/port lokal, subdomain, dan status
  tunnel untuk 连接 ke Cloudflare Tunnel.
- `deployment_projects` menyimpan `icon_url` dan `host` supaya kolomnya
  sama dengan aplikasi portal.

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision: str = "b8c9d0e1f2a3"
down_revision: str | None = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "external_applications",
        sa.Column(
            "source", sa.String(length=20), nullable=False, server_default="manual"
        ),
    )
    op.add_column(
        "external_applications",
        sa.Column("deployment_project_id", sa.UUID(), nullable=True),
    )
    op.add_column(
        "external_applications", sa.Column("host", sa.String(length=255), nullable=True)
    )
    op.add_column(
        "external_applications", sa.Column("port", sa.Integer(), nullable=True)
    )
    op.add_column(
        "external_applications", sa.Column("subdomain", sa.String(length=63), nullable=True)
    )
    op.add_column(
        "external_applications",
        sa.Column(
            "tunnel_status", sa.String(length=30), nullable=False, server_default="none"
        ),
    )
    op.add_column(
        "external_applications",
        sa.Column("cloudflare_record_id", sa.String(length=100), nullable=True),
    )
    op.create_index(
        "ix_external_applications_deployment_project_id",
        "external_applications",
        ["deployment_project_id"],
    )
    op.create_index(
        "ix_external_applications_subdomain",
        "external_applications",
        ["subdomain"],
    )

    op.add_column(
        "deployment_projects", sa.Column("icon_url", sa.String(length=255), nullable=True)
    )
    op.add_column(
        "deployment_projects", sa.Column("host", sa.String(length=255), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("deployment_projects", "host")
    op.drop_column("deployment_projects", "icon_url")
    op.drop_index("ix_external_applications_subdomain", table_name="external_applications")
    op.drop_index(
        "ix_external_applications_deployment_project_id",
        table_name="external_applications",
    )
    op.drop_column("external_applications", "cloudflare_record_id")
    op.drop_column("external_applications", "tunnel_status")
    op.drop_column("external_applications", "subdomain")
    op.drop_column("external_applications", "port")
    op.drop_column("external_applications", "host")
    op.drop_column("external_applications", "deployment_project_id")
    op.drop_column("external_applications", "source")
