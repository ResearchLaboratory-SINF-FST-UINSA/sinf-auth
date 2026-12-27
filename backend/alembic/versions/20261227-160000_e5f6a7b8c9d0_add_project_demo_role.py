"""Tambah kolom role untuk kredensial demo.

`demo_role` menyimpan peran yang dimiliki akun demo — pemilihannya memakai
daftar role SINF (17 role) atau nilai bebas bila perlu peran khusus.

Revision ID: e5f6a7b8c9d0
Revises: c3d4e5f6a7b8
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision: str = "e5f6a7b8c9d0"
down_revision: str | None = "c3d4e5f6a7b8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "deployment_projects",
        sa.Column("demo_role", sa.String(length=100), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("deployment_projects", "demo_role")
