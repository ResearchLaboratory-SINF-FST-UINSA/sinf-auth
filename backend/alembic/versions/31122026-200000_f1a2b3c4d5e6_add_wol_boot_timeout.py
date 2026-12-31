"""add wol per-device boot timeout

Revision ID: f1a2b3c4d5e6
Revises: e0f1a2b3c4d5
Create Date: 2026-12-31 20:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f1a2b3c4d5e6'
down_revision: Union[str, None] = 'e0f1a2b3c4d5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Batas waktu booting per perangkat (detik): PC biasa 120-240 detik,
    # server 300-600 detik.
    op.add_column(
        "wol_devices",
        sa.Column(
            "boot_timeout_seconds",
            sa.Integer(),
            nullable=True,
            server_default=sa.text("180"),
        ),
    )
    op.execute(
        "UPDATE wol_devices SET boot_timeout_seconds = 180 "
        "WHERE boot_timeout_seconds IS NULL"
    )


def downgrade() -> None:
    op.drop_column("wol_devices", "boot_timeout_seconds")
