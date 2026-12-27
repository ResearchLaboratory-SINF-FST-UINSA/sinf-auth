"""Tabel dosen pembimbing per proyek.

Satu proyek boleh punya lebih dari satu dosen pembimbing. Kolom
`deployment_projects.supervisor_id` tetap dipakai sebagai pembimbing
utama (approver tahap 1).

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision: str = "f6a7b8c9d0e1"
down_revision: str | None = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "deployment_project_supervisors",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("project_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["deployment_projects.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "project_id", "user_id", name="uq_dep_supervisor"
        ),
    )
    op.create_index(
        "ix_deployment_project_supervisors_project_id",
        "deployment_project_supervisors",
        ["project_id"],
    )
    op.create_index(
        "ix_deployment_project_supervisors_user_id",
        "deployment_project_supervisors",
        ["user_id"],
    )


def downgrade() -> None:
    op.drop_table("deployment_project_supervisors")
