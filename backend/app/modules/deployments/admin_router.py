"""Router admin modul Service Form — App Deployment.

Endpoint di sini hanya boleh dipanggil SysAdmin:
- Eksekusi deploy, suspend, arsip.
- Set(always-active) dan input data lama.
- Impor master kode MK dari CSV.
- Status integrasi eksternal (GitHub/Portainer/Cloudflare/Docker secret).
"""
from __future__ import annotations

import csv
import io
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_current_user, get_db
from app.modules.admin.service import SettingsValidationError
from app.modules.deployments import app_sync, integrations
from app.modules.deployments.config import load_config, save_config, to_public
from app.modules.deployments.models import (
    STATUS_DEPLOYED,
    STATUS_PENDING_APPROVAL,
    STATUS_PROVISIONING,
    STATUS_READY_TO_DEPLOY,
    STATUS_REPO_READY,
    CourseCode,
    DeploymentProject,
)
from app.modules.deployments.permissions import is_admin
from app.modules.deployments.schemas import CourseCodeOut, ProjectOut
from app.modules.deployments.service import DeploymentError, DeploymentService
from app.modules.deployments.router import _project_out
from app.modules.users.models import User

admin_router = APIRouter(tags=["Admin Deployments"])


async def _current_user_row(db: AsyncSession, current_user: dict) -> User:
    res = await db.execute(
        select(User).where(User.keycloak_id == current_user["sub"])
    )
    user = res.scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User tidak ditemukan di database",
        )
    return user


# ======================================================================
# Integrasi
# ======================================================================

@admin_router.get("/integrations")
async def integration_status(
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Status konfigurasi tiap integrasi eksternal."""
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    return integrations.integration_status()


@admin_router.get("/portainer-endpoints")
async def portainer_endpoints(
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Daftar environment (endpoint) yang tersedia di Portainer.

    Admin pilih environment tujuan dari daftar ini — tiap environment
    punya tipe (standalone / swarm) dan status konektivitas.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    return {"endpoints": await integrations.portainer_list_endpoints()}


# ======================================================================
# Aksi lifecycle (deploy / suspend / archive / always-active)
# ======================================================================

@admin_router.post("/{project_id}/deploy", response_model=ProjectOut)
async def deploy_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Eksekusi deploy ke Portainer dan buat record Cloudflare."""
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya SysAdmin yang boleh mengeksekusi deploy",
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    service = DeploymentService(db)
    try:
        await service.deploy(project, actor_id=user.id)
    except DeploymentError as exc:
        # Jangan rollback: run berstatus "failed" + audit deploy_failed
        # harus tersimpan supaya pesan gagalnya bisa dibaca admin.
        try:
            await db.commit()
        except Exception:
            await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@admin_router.post("/{project_id}/suspend", response_model=ProjectOut)
async def suspend_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Hentikan container dan hapus record tunnel. Port tetap terikat."""
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    service = DeploymentService(db)
    try:
        await service.suspend(project, actor_id=user.id)
    except DeploymentError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@admin_router.post("/{project_id}/archive", response_model=ProjectOut)
async def archive_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Arsipkan proyek: data tetap ada, port dilepas."""
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    service = DeploymentService(db)
    try:
        await service.archive(project, actor_id=user.id)
    except DeploymentError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@admin_router.post("/{project_id}/always-active", response_model=ProjectOut)
async def set_always_active(
    project_id: uuid.UUID,
    active: bool = True,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Tandai aplikasi sebagai always-active (tidak di-suspend otomatis)."""
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    project.always_active = active
    service = DeploymentService(db)
    await service.audit(
        project.id, "project", "always_active", user.id, str(project.id),
        {"always_active": active},
    )
    await db.commit()
    return await _project_out(db, project.id, service)


@admin_router.post("/{project_id}/provision")
async def provision_project_resources(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Buat ulang resource proyek: repo GitHub, database, dan bucket.

    Dipakai kalau provisioning sebelumnya gagal (mis. GitHub sempat 5xx)
    atau resource sengaja dihapus.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya SysAdmin yang boleh menjalankan provisioning",
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    service = DeploymentService(db)
    was_stuck = project.status == STATUS_PROVISIONING
    if was_stuck:
        # Proyek yang menggantung di "provisioning" (mis. task lama yang
        # mati) dikembalikan ke antrean persetujuan lebih dulu.
        project.status = STATUS_PENDING_APPROVAL
        await db.flush()
    try:
        results = await service.provision_resources(project, actor_id=user.id)
    except DeploymentError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if was_stuck:
        project.status = STATUS_REPO_READY
        await service.audit(
            project.id, "project", "provisioned", user.id, str(project.id)
        )
    await db.commit()
    return {"ok": True, "results": results}


@admin_router.delete("/{project_id}")
async def delete_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Hapus proyek deployment beserta datanya (anggota, env, persetujuan).

    Aplikasi yang sedang berjalan harus diarsipkan dulu. Resource eksternal
    (repo GitHub, database aplikasi, bucket) tidak dihapus otomatis.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya SysAdmin yang boleh menghapus proyek",
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    service = DeploymentService(db)
    try:
        result = await service.delete_project(project, actor_id=user.id)
    except DeploymentError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    await db.commit()
    return result


@admin_router.post("/{project_id}/sync-app")
async def sync_portal_app(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Sinkronkan proyek deployment ke daftar aplikasi portal.

    Membuat atau memperbarui baris `external_applications` (dengan badge
    "Deployment") supaya kolomnya sama dengan aplikasi manual.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya SysAdmin yang boleh menyinkronkan aplikasi",
        )
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentProject).where(DeploymentProject.id == project_id)
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    service = DeploymentService(db)
    app = await app_sync.sync_portal_app(
        db,
        project,
        is_active=project.status in (STATUS_DEPLOYED, STATUS_READY_TO_DEPLOY),
    )
    await service.audit(
        project.id, "integration", "sync_app", user.id, str(project.id),
        {"app_slug": app.slug if app else None},
    )
    await db.commit()
    return {"ok": True, "app_slug": app.slug if app else None}


# ======================================================================
# Konfigurasi deployment (VM target, database, Portainer, secret)
# ======================================================================

@admin_router.get("/config")
async def get_deployment_config(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Konfigurasi runtime modul deployment.

    Nilai secret tidak dikembalikan — hanya status terisi/tidak.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    config = await load_config(db)
    return to_public(config)


@admin_router.put("/config")
async def update_deployment_config(
    payload: dict,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Simpan konfigurasi runtime modul deployment.

    Body memuat key konfigurasi apa adanya (lihat `config.SPEC`). Field
    secret yang dikosongkan (`""`) akan dihapus; yang tidak dikirim (`null`)
    tidak diubah.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    try:
        config = await save_config(db, payload)
    except SettingsValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    return to_public(config)


# ======================================================================
# Master kode MK
# ======================================================================

@admin_router.get("/course-codes", response_model=list[CourseCodeOut])
async def list_course_codes(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[CourseCodeOut]:
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    res = await db.execute(select(CourseCode).order_by(CourseCode.code))
    return [
        CourseCodeOut(code=c.code, name=c.name, short_code=c.short_code)
        for c in res.scalars().all()
    ]


@admin_router.post("/course-codes/import")
async def import_course_codes(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Impor master kode MK dari CSV.

    Header CSV: `code,name` dan opsional `short_code`. Baris yang kode-nya
    sudah ada diperbarui, bukan diduplikasi.
    """
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    raw = (await file.read()).decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    success = 0
    failed: list[dict] = []
    seen: set[str] = set()
    for index, row in enumerate(reader, start=2):
        code = (row.get("code") or "").strip()
        name = (row.get("name") or "").strip()
        short_code = (row.get("short_code") or "").strip() or None
        if not code or not name:
            failed.append({"row": index, "reason": "code atau name kosong"})
            continue
        if code in seen:
            failed.append({"row": index, "reason": f"kode '{code}' duplikat di file"})
            continue
        seen.add(code)
        res = await db.execute(select(CourseCode).where(CourseCode.code == code))
        existing = res.scalar_one_or_none()
        if existing is None:
            db.add(CourseCode(code=code, name=name, short_code=short_code))
        else:
            existing.name = name
            existing.short_code = short_code
        success += 1
    await db.commit()
    return {"success_rows": success, "failed_rows": len(failed), "errors": failed}
