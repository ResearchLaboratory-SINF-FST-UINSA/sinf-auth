"""create_gateway_sessions

Menambah tabel `gateway_sessions` — registri sesi broker yang sedang hidup.

Sebelum tabel ini, token sesi murni stateless (JWT) sehingga:
- tidak bisa dicabut sebelum kedaluwarsa,
- tidak ada cara Nabi tahu sesi mana yang aktif.

Sekarang setiap token membawa claim `sid` yang menunjuk baris di tabel
ini. Baris tersebut menyimpan:

- `expires_at`      — batas idle, digeser tiap sesi disegarkan,
- `hard_expires_at` — batas mutlak yang tidak pernah digeser,
- `revoked_at`      — terisi saat sesi dicabut.

Revision ID: d4e5f6a7b8c9
Revises: c1e2f3a4b5d6
Create Date: 2026-12-12 23:40:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, None] = "c1e2f3a4b5d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "gateway_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "gateway_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("gateways.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.BigInteger(), nullable=False),
        sa.Column("hard_expires_at", sa.BigInteger(), nullable=False),
        sa.Column("revoked_at", sa.BigInteger(), nullable=True),
        sa.Column("last_seen_at", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
    )
    op.create_index(
        "ix_gateway_sessions_gateway_id",
        "gateway_sessions",
        ["gateway_id"],
    )
    op.create_index(
        "ix_gateway_sessions_user_id",
        "gateway_sessions",
        ["user_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_gateway_sessions_user_id", table_name="gateway_sessions")
    op.drop_index("ix_gateway_sessions_gateway_id", table_name="gateway_sessions")
    op.drop_table("gateway_sessions")
