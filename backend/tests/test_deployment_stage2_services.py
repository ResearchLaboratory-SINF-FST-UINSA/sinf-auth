"""Tes penyimpanan tahap 2 (spesifikasi service).

Baris service punya nama model yang sama dengan kelas service
(`DeploymentService`), jadi harus dipanggil lewat alias — kalau tidak,
penyimpanan tahap 2 gagal dengan TypeError.
"""
from __future__ import annotations

from sqlalchemy import select

from app.core.database import AsyncSessionLocal, engine
from app.modules.deployments.models import (
    STATUS_REPO_READY,
    DeploymentProject,
    DeploymentService as DeploymentServiceModel,
)
from app.modules.deployments.service import DeploymentService
from app.modules.users.models import User


async def test_save_stage2_menyimpan_service():
    async with AsyncSessionLocal() as db:
        requester = (await db.execute(select(User).limit(1))).scalars().first()
        assert requester is not None

        project = DeploymentProject(
            app_name="Proyek Uji Stage2",
            category="tugas",
            scheme="kelompok",
            project_year=2026,
            purpose="uji",
            repo_name="tugas-IF2301-Proyek-Uji-Stage2-team-2026",
            requester_id=requester.id,
            status=STATUS_REPO_READY,
        )
        db.add(project)
        await db.flush()

        service = DeploymentService(db)
        await service.save_stage2(
            project,
            {
                "services": [
                    {"name": "backend", "internal_port": 8000},
                    {"name": "frontend", "internal_port": 3000},
                ]
            },
            actor_id=requester.id,
        )
        await db.flush()

        rows = (
            await db.execute(
                select(DeploymentServiceModel).where(
                    DeploymentServiceModel.project_id == project.id
                )
            )
        ).scalars().all()
        assert {row.name for row in rows} == {"backend", "frontend"}
        assert all(row.project_id == project.id for row in rows)

        await db.rollback()
        await engine.dispose()


async def test_save_stage2_mengganti_service_lama():
    async with AsyncSessionLocal() as db:
        requester = (await db.execute(select(User).limit(1))).scalars().first()
        assert requester is not None

        project = DeploymentProject(
            app_name="Proyek Uji Stage2 Ganti",
            category="tugas",
            scheme="kelompok",
            project_year=2026,
            purpose="uji",
            repo_name="tugas-IF2301-Proyek-Uji-Stage2-Ganti-team-2026",
            requester_id=requester.id,
            status=STATUS_REPO_READY,
        )
        db.add(project)
        await db.flush()
        db.add(
            DeploymentServiceModel(
                project_id=project.id, name="backend", internal_port=8000
            )
        )
        await db.flush()

        service = DeploymentService(db)
        await service.save_stage2(
            project,
            {"services": [{"name": "frontend", "internal_port": 3000}]},
            actor_id=requester.id,
        )
        await db.flush()

        rows = (
            await db.execute(
                select(DeploymentServiceModel).where(
                    DeploymentServiceModel.project_id == project.id
                )
            )
        ).scalars().all()
        assert [row.name for row in rows] == ["frontend"]

        await db.rollback()
        await engine.dispose()
