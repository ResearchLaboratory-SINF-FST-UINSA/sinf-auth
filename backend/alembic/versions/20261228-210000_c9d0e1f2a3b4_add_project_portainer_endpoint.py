"""Pilih environment Portainer per proyek deployment.

Tiap proyek bisa diarahkan ke environment (endpoint) Portainer yang
berbeda — standalone atau swarm. Kalau proyek tidak memilih, dipakai
default global dari konfigurasi deployment.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "c9d0e1f2a3b4"
down_revision = "b8c9d0e1f2a3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "deployment_projects",
        sa.Column("portainer_endpoint_id", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("deployment_projects", "portainer_endpoint_id")
