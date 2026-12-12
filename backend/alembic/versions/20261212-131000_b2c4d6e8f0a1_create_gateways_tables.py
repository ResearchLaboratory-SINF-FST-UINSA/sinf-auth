"""create_gateways_tables

Tambahkan tabel untuk modul Remote Gateway:

- `gateways`           — koneksi milik user (SSH, RDP, DB, dsb.). Secret
                         kredensial disimpan sebagai ciphertext Fernet.
- `gateway_shares`     — gateway yang dibagikan ke user lain (permission
                         default `use`).
- `gateway_audit_logs` — jejak aksi penting. `gateway_id` pakai ON DELETE
                         SET NULL supaya jejak tetap ada walau gateway
                         dihapus.

Revision ID: b2c4d6e8f0a1
Revises: 1f8a3c2e7b90
Create Date: 2026-12-12 13:10:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "b2c4d6e8f0a1"
down_revision: Union[str, None] = "1f8a3c2e7b90"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "gateways",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("owner_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("gateway_type", sa.String(length=30), nullable=False),
        sa.Column("subtype", sa.String(length=60), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("host", sa.String(length=255), nullable=False),
        sa.Column("port", sa.Integer(), nullable=True),
        sa.Column("login_username", sa.String(length=100), nullable=True),
        sa.Column("credential_type", sa.String(length=20), nullable=True),
        # Ciphertext Fernet — tidak pernah disimpan sebagai plaintext.
        sa.Column("credential_secret", sa.Text(), nullable=True),
        sa.Column(
            "credential_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("credential_updated_at", sa.BigInteger(), nullable=True),
        sa.Column("credential_reset_at", sa.BigInteger(), nullable=True),
        sa.Column("credential_reset_by", sa.UUID(), nullable=True),
        sa.Column("connection_uri", sa.Text(), nullable=True),
        sa.Column("meta", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "status", sa.String(length=20), nullable=False, server_default=sa.text("'active'")
        ),
        sa.Column(
            "is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.Column("updated_at", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["credential_reset_by"], ["users.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_gateways_gateway_type"), "gateways", ["gateway_type"], unique=False)
    op.create_index(op.f("ix_gateways_owner_id"), "gateways", ["owner_id"], unique=False)

    op.create_table(
        "gateway_shares",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("gateway_id", sa.UUID(), nullable=False),
        sa.Column("shared_with_id", sa.UUID(), nullable=False),
        sa.Column(
            "permission", sa.String(length=20), nullable=False, server_default=sa.text("'use'")
        ),
        sa.Column("created_by", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["gateway_id"], ["gateways.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["shared_with_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("gateway_id", "shared_with_id", name="uq_gateway_share"),
    )
    op.create_index(
        op.f("ix_gateway_shares_shared_with_id"),
        "gateway_shares",
        ["shared_with_id"],
        unique=False,
    )

    op.create_table(
        "gateway_audit_logs",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("gateway_id", sa.UUID(), nullable=True),
        sa.Column("actor_id", sa.UUID(), nullable=True),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["gateway_id"], ["gateways.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_gateway_audit_logs_gateway_id"),
        "gateway_audit_logs",
        ["gateway_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_gateway_audit_logs_gateway_id"), table_name="gateway_audit_logs")
    op.drop_table("gateway_audit_logs")
    op.drop_index(op.f("ix_gateway_shares_shared_with_id"), table_name="gateway_shares")
    op.drop_table("gateway_shares")
    op.drop_index(op.f("ix_gateways_owner_id"), table_name="gateways")
    op.drop_index(op.f("ix_gateways_gateway_type"), table_name="gateways")
    op.drop_table("gateways")
