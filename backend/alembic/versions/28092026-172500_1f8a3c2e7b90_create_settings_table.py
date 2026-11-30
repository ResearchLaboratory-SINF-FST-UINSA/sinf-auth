"""create_settings_table

Tambahkan tabel `settings` untuk konfigurasi live dari UI admin.
Memungkinkan admin mengubah nilai konfigurasi (site name, SMTP,
feature flag, dll.) tanpa restart service. Cache di aplikasi
mengambil dari tabel ini.

Revision ID: 1f8a3c2e7b90
Revises: 7d3a1f8b2c50
Create Date: 2026-09-28 17:25:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "1f8a3c2e7b90"
down_revision: Union[str, None] = "7d3a1f8b2c50"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "settings",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("key", sa.String(length=255), nullable=False),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column("is_secret", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("type", sa.String(length=50), nullable=False),
        # 'group' adalah reserved word di SQL standar → quoted identifier.
        # Argumen pertama `sa.Column(name, ...)` sudah menjadi nama kolom
        # di SQL, jadi JANGAN tambahkan `name="group"` (raise ArgumentError).
        sa.Column("group", sa.String(length=100), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.Column("updated_at", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key", name="uq_settings_key"),
    )
    op.create_index(op.f("ix_settings_key"), "settings", ["key"], unique=True)
    op.create_index(op.f("ix_settings_group"), "settings", ["group"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_settings_group"), table_name="settings")
    op.drop_index(op.f("ix_settings_key"), table_name="settings")
    op.drop_table("settings")
