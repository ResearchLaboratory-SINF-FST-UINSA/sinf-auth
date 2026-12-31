"""add wol shutdown credentials

Revision ID: d9e0f1a2b3c4
Revises: c8d9e0f1a2b3
Create Date: 2026-12-31 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd9e0f1a2b3c4'
down_revision: Union[str, None] = 'c8d9e0f1a2b3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Remote shutdown: platform (windows/linux/proxmox), kredensial login,
    # dan target khusus (mis. VMID Proxmox). Password disimpan terenkripsi.
    op.add_column(
        "wol_devices",
        sa.Column("shutdown_type", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "wol_devices",
        sa.Column("shutdown_username", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "wol_devices",
        sa.Column("shutdown_password", sa.String(length=512), nullable=True),
    )
    op.add_column(
        "wol_devices",
        sa.Column("shutdown_target", sa.String(length=120), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("wol_devices", "shutdown_target")
    op.drop_column("wol_devices", "shutdown_password")
    op.drop_column("wol_devices", "shutdown_username")
    op.drop_column("wol_devices", "shutdown_type")
