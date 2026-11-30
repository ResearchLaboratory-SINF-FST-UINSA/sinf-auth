"""add_managed_scope_and_lab_to_roles

Revision ID: 7d3a1f8b2c50
Revises: 8acf15b4c208
Create Date: 2026-09-16 14:34:55.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7d3a1f8b2c50'
down_revision: Union[str, None] = '8acf15b4c208'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('roles', sa.Column('managed_scope', sa.String(length=100), nullable=True))
    op.add_column('roles', sa.Column('managed_lab', sa.String(length=100), nullable=True))


def downgrade() -> None:
    op.drop_column('roles', 'managed_lab')
    op.drop_column('roles', 'managed_scope')
