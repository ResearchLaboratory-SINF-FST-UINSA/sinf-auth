"""add_app_manual_status

Menambah status manual per aplikasi, disetel admin dari halaman Admin:

- `manual_status`  — "maintenance" | "info" | NULL (NULL = pakai health check).
- `status_message` — teks yang ditampilkan ke user (mis. jadwal maintenance).

Status ini terpisah dari hasil health check: probe tetap berjalan seperti
biasanya, tapi tampilan portal mengutamakan status manual kalau ada.

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-27 11:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, None] = "a1b2c3d4e5f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "external_applications",
        sa.Column("manual_status", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "external_applications",
        sa.Column("status_message", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("external_applications", "status_message")
    op.drop_column("external_applications", "manual_status")
