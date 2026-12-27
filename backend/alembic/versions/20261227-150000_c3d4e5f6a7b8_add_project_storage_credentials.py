"""Tambah kolom kredensial object storage per proyek.

`s3_access_key`/`s3_policy_name` menyimpan user IAM Silo khusus proyek,
`s3_secret_key` berisi ciphertext Fernet secret key-nya.

Revision ID: c3d4e5f6a7b8
Revises: f5a6b7c8d9e0
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision: str = "c3d4e5f6a7b8"
down_revision: str | None = "f5a6b7c8d9e0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "deployment_projects",
        sa.Column("s3_access_key", sa.String(length=150), nullable=True),
    )
    op.add_column(
        "deployment_projects",
        sa.Column("s3_secret_key", sa.Text(), nullable=True),
    )
    op.add_column(
        "deployment_projects",
        sa.Column("s3_policy_name", sa.String(length=150), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("deployment_projects", "s3_policy_name")
    op.drop_column("deployment_projects", "s3_secret_key")
    op.drop_column("deployment_projects", "s3_access_key")
