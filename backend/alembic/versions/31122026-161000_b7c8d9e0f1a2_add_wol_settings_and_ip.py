"""add wol settings + device ip

Revision ID: b7c8d9e0f1a2
Revises: acd5f86f2db3
Create Date: 2026-12-31 16:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b7c8d9e0f1a2'
down_revision: Union[str, None] = 'acd5f86f2db3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # IP perangkat dipakai untuk probe TCP saat mengecek apakah mesin bangun.
    op.add_column(
        "wol_devices",
        sa.Column("ip_address", sa.String(length=45), nullable=True),
    )

    # Pengaturan global (baris tunggal id=1): auto ping + interval polling.
    op.create_table(
        "wol_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "auto_ping_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "poll_interval_seconds",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("5"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=True,
            server_default=sa.text("now()"),
        ),
    )
    op.execute(
        sa.text(
            "INSERT INTO wol_settings (id, auto_ping_enabled, poll_interval_seconds) "
            "VALUES (1, true, 5)"
        )
    )


def downgrade() -> None:
    op.drop_table("wol_settings")
    op.drop_column("wol_devices", "ip_address")
