"""Tes task provisioning di latar belakang.

Proyek yang diambil lewat `db.get()` (tanpa eager load manual) harus
bisa dipakai di dalam coroutine async — termasuk menghitung daftar
collaborator GitHub.
"""
from __future__ import annotations

import pytest
from sqlalchemy import select

from app.core.database import AsyncSessionLocal, engine
from app.modules.deployments.models import DeploymentProject
from app.modules.deployments.service import DeploymentService


async def test_collaborator_usernames_bisa_dipakai_setelah_db_get():
    """Lazy load di async melempar MissingGreenlet — relasi harus otomatis."""
    async with AsyncSessionLocal() as db:
        project = (
            await db.execute(select(DeploymentProject).limit(1))
        ).scalars().first()
        assert project is not None, "butuh minimal satu proyek deployment"

        # Sengaja tanpa selectinload — seperti di task latar belakang.
        loaded = await db.get(DeploymentProject, project.id)
        names = await DeploymentService(db)._collaborator_usernames(loaded)
        assert isinstance(names, list)
        assert all(isinstance(n, str) for n in names)

        await db.rollback()
        await engine.dispose()


async def test_timeout_provisioning_terdefinisi():
    """Batas waktu provisioning harus ada supaya tidak menggantung selamanya."""
    from app.modules.deployments.service import PROVISIONING_TIMEOUT_SECONDS

    assert 60 <= PROVISIONING_TIMEOUT_SECONDS <= 1800
