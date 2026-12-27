"""Tambah kolom kredensial database per proyek.

`db_host`/`db_port` dipakai untuk menyuntikkan env DB ke aplikasi,
`db_password` berisi ciphertext Fernet password user database proyek.

Revision ID: f5a6b7c8d9e0
Revises: e4f5a6b7c8d9
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision: str = "f5a6b7c8d9e0"
down_revision: str | None = "e4f5a6b7c8d9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "deployment_projects",
        sa.Column("db_host", sa.String(length=150), nullable=True),
    )
    op.add_column(
        "deployment_projects",
        sa.Column("db_port", sa.Integer(), nullable=True),
    )
    op.add_column(
        "deployment_projects",
        sa.Column("db_password", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("deployment_projects", "db_password")
    op.drop_column("deployment_projects", "db_port")
    op.drop_column("deployment_projects", "db_host")
