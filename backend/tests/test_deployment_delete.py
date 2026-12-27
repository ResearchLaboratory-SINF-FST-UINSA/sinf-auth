"""Tes penghapusan proyek App Deployment.

Proyek yang dihapus harus ikut menghapus anggota, env var, persetujuan,
dan aplikasi portalnya.
"""
from __future__ import annotations

import uuid

from sqlalchemy import select

from app.core.database import AsyncSessionLocal, engine
from app.modules.deployments.models import (
    STATUS_DRAFT,
    STATUS_DEPLOYED,
    DeploymentApproval,
    DeploymentEnvVar,
    DeploymentMember,
    DeploymentProject,
)
from app.modules.deployments.service import DeploymentError, DeploymentService
from app.modules.users.models import ExternalApplication, User


async def _make_project(db, requester: User) -> DeploymentProject:
    project = DeploymentProject(
        app_name="Proyek Uji Hapus",
        category="tugas",
        scheme="kelompok",
        project_year=2026,
        purpose="uji",
        repo_name="tugas-IF2301-Proyek-Uji-Hapus-team-2026",
        requester_id=requester.id,
        status=STATUS_DRAFT,
    )
    db.add(project)
    await db.flush()
    db.add(DeploymentMember(project_id=project.id, user_id=requester.id))
    db.add(
        DeploymentEnvVar(project_id=project.id, key="APP_ENV", value="dev")
    )
    db.add(
        DeploymentApproval(
            project_id=project.id, stage=1, approver_type="admin", decision="pending"
        )
    )
    db.add(
        ExternalApplication(
            name="Proyek Uji Hapus",
            slug="tugas-if2301-proyek-uji-hapus-team-2026",
            app_url="https://uji.sinflab.my.id",
            source="deployment",
            deployment_project_id=project.id,
        )
    )
    await db.flush()
    return project


async def test_delete_project_menghapus_seluruh_relasi():
    async with AsyncSessionLocal() as db:
        requester = (await db.execute(select(User).limit(1))).scalars().first()
        assert requester is not None
        project = await _make_project(db, requester)
        project_id = project.id

        service = DeploymentService(db)
        result = await service.delete_project(project, actor_id=requester.id)
        await db.flush()

        assert result["deleted"] is True

        assert (
            await db.execute(
                select(DeploymentProject).where(DeploymentProject.id == project_id)
            )
        ).scalar_one_or_none() is None
        assert (
            await db.execute(
                select(DeploymentMember).where(
                    DeploymentMember.project_id == project_id
                )
            )
        ).scalars().all() == []
        assert (
            await db.execute(
                select(DeploymentEnvVar).where(
                    DeploymentEnvVar.project_id == project_id
                )
            )
        ).scalars().all() == []
        assert (
            await db.execute(
                select(DeploymentApproval).where(
                    DeploymentApproval.project_id == project_id
                )
            )
        ).scalars().all() == []
        assert (
            await db.execute(
                select(ExternalApplication).where(
                    ExternalApplication.deployment_project_id == project_id
                )
            )
        ).scalars().all() == []

        await db.rollback()
        await engine.dispose()


async def test_delete_project_menolak_aplikasi_yang_berjalan():
    async with AsyncSessionLocal() as db:
        requester = (await db.execute(select(User).limit(1))).scalars().first()
        project = await _make_project(db, requester)
        project.status = STATUS_DEPLOYED

        service = DeploymentService(db)
        try:
            await service.delete_project(project, actor_id=requester.id)
        except DeploymentError as exc:
            assert "diarsipkan" in str(exc)
        else:
            raise AssertionError(" should've raised DeploymentError")

        await db.rollback()
        await engine.dispose()
