"""add wol ownership and assignments

Revision ID: c8d9e0f1a2b3
Revises: b7c8d9e0f1a2
Create Date: 2026-12-31 16:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'c8d9e0f1a2b3'
down_revision: Union[str, None] = 'b7c8d9e0f1a2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Pemilik perangkat — devices yang dibuat user sendiri bersifat privat,
    # tapi admin tetap bisa melihat & mengelola semuanya.
    op.add_column(
        "wol_devices",
        sa.Column(
            "owner_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        op.f("ix_wol_devices_owner_id"), "wol_devices", ["owner_id"], unique=False
    )

    # Perangkat yang dibagikan/di-assign ke beberapa user.
    op.create_table(
        "wol_device_assignments",
        sa.Column("device_id", sa.Integer(), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "assigned_at",
            sa.DateTime(timezone=True),
            nullable=True,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(["device_id"], ["wol_devices.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("device_id", "user_id"),
    )
    op.create_index(
        op.f("ix_wol_device_assignments_user_id"),
        "wol_device_assignments",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_wol_device_assignments_user_id"),
        table_name="wol_device_assignments",
    )
    op.drop_table("wol_device_assignments")
    op.drop_index(op.f("ix_wol_devices_owner_id"), table_name="wol_devices")
    op.drop_column("wol_devices", "owner_id")
