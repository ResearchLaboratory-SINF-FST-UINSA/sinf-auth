"""add wol last shutdown timestamp

Revision ID: e0f1a2b3c4d5
Revises: d9e0f1a2b3c4
Create Date: 2026-12-31 19:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e0f1a2b3c4d5'
down_revision: Union[str, None] = 'd9e0f1a2b3c4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Waktu terakhir perintah shutdown dikirim — dipakai FE untuk
    # membedakan "baru dimatikan" dari "belum merespons".
    op.add_column(
        "wol_devices",
        sa.Column("last_shutdown_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("wol_devices", "last_shutdown_at")
