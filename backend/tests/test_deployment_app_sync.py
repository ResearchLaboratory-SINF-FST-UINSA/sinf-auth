"""Tes sinkronisasi App Deployment ke daftar aplikasi portal.

Cek kolom yang harus sama antara aplikasi hasil deployment dan aplikasi
manual: URL, ikon, target lokal (host:port), dan subdomain.
"""
from __future__ import annotations

import pytest
from sqlalchemy import select

from app.core.database import AsyncSessionLocal, engine
from app.modules.deployments import app_sync
from app.modules.deployments.models import DeploymentProject
from app.modules.users.models import ExternalApplication


async def _make_project(db) -> DeploymentProject:
    """Buat proyek sementara (tanpa commit) untukNeeds diuji sinkronisasinya."""
    res = await db.execute(select(DeploymentProject).limit(1))
    existing = res.scalars().first()
    assert existing is not None, "butuh minimal satu proyek deployment"
    return existing


async def test_sync_portal_app_menyamakan_kolom():
    async with AsyncSessionLocal() as db:
        project = await _make_project(db)
        project.subdomain = "uji-kolom"
        project.custom_domain = None
        project.icon_url = "https://contoh.sinflab.my.id/ikon.png"
        project.host = "10.20.30.40"
        project.host_port = 30080

        app = await app_sync.sync_portal_app(db, project, is_active=True)
        await db.flush()

        assert app.source == app_sync.SOURCE_DEPLOYMENT
        assert app.deployment_project_id == project.id
        assert app.icon_url == "https://contoh.sinflab.my.id/ikon.png"
        assert app.host == "10.20.30.40"
        assert app.port == 30080
        assert app.subdomain == "uji-kolom"
        assert app.app_url == "https://uji-kolom.sinflab.my.id"
        assert app.is_active is True

        # Idempoten: panggil dua kali tetap satu baris aplikasi.
        again = await app_sync.sync_portal_app(db, project, is_active=True)
        await db.flush()
        assert again.id == app.id
        rows = (
            await db.execute(
                select(ExternalApplication).where(
                    ExternalApplication.deployment_project_id == project.id
                )
            )
        ).scalars().all()
        assert len(rows) == 1

        await db.rollback()
        # Koneksi pool terikat ke event loop test ini; lepaskan supaya test
        # berikutnya tidak memakai koneksi yang sudah dipakai loop lain.
        await engine.dispose()


async def test_set_app_inactive():
    async with AsyncSessionLocal() as db:
        project = await _make_project(db)
        app = await app_sync.sync_portal_app(db, project, is_active=True)
        await db.flush()
        assert app.is_active is True

        await app_sync.set_app_inactive(db, project)
        await db.flush()
        assert app.is_active is False

        await db.rollback()
        await engine.dispose()
