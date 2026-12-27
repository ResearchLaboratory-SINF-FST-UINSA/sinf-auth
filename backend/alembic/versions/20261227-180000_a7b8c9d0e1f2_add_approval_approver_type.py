"""Tipe approver pada baris persetujuan tahap 1.

Membuat baris approval tegas: "supervisor" (dosen pembimbing) dan "admin"
(persetujuan akhir). Baris lama (NULL) disimpulkan dari approver_id.

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision: str = "a7b8c9d0e1f2"
down_revision: str | None = "f6a7b8c9d0e1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "deployment_approvals",
        sa.Column("approver_type", sa.String(length=20), nullable=True),
    )
    # Baris lama tanpa approver_id adalah baris admin.
    op.execute(
        "UPDATE deployment_approvals SET approver_type = 'admin' "
        "WHERE approver_id IS NULL"
    )
    op.execute(
        "UPDATE deployment_approvals SET approver_type = 'supervisor' "
        "WHERE approver_id IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_column("deployment_approvals", "approver_type")
