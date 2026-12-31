"""add wol_devices

Revision ID: acd5f86f2db3
Revises: c9d0e1f2a3b4
Create Date: 2026-12-31 15:15:05.781459

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'acd5f86f2db3'
down_revision: Union[str, None] = 'c9d0e1f2a3b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "wol_devices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("mac_address", sa.String(length=17), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("last_woken_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
    )
    op.create_index(op.f("ix_wol_devices_mac_address"), "wol_devices", ["mac_address"], unique=True)


def downgrade() -> None:
    op.drop_index(op.f("ix_wol_devices_mac_address"), table_name="wol_devices")
    op.drop_table("wol_devices")