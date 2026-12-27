"""add_app_version_and_descriptions

Menambah metadata aplikasi pada `external_applications`:

- `version`           — versi rilis aplikasi (mis. "v2.4.0").
- `short_description` — ringkasan singkat, tampil di bawah judul aplikasi.
- `full_description`  — deskripsi lengkap / panduan, tampil di modal info.

Revision ID: a1b2c3d4e5f6
Revises: d4e5f6a7b8c9
Create Date: 2026-12-27 10:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, None] = "d4e5f6a7b8c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "external_applications",
        sa.Column("version", sa.String(length=50), nullable=True),
    )
    op.add_column(
        "external_applications",
        sa.Column("short_description", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "external_applications",
        sa.Column("full_description", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("external_applications", "full_description")
    op.drop_column("external_applications", "short_description")
    op.drop_column("external_applications", "version")
