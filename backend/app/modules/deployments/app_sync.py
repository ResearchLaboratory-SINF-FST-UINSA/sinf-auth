"""
Sinkronisasi aplikasi hasil App Deployment ke daftar aplikasi portal.

Aplikasi hasil deployment harus muncul di halaman admin "App Configuration"
dengan kolom yang sama seperti aplikasi manual (URL, ikon, host/port,
subdomain). Modul ini menjaga kedua sisi tetap sinkron:

- `sync_portal_app` — membuat atau memperbarui baris `external_applications`
  dari proyek deployment.
- `set_app_inactive` — menonaktifkan baris aplikasi saat proyek di-suspend
  atau di-arsip.

Kolom `source` membedakan asal aplikasi: "manual" (didaftarkan admin) atau
"deployment" (dibuat modul App Deployment).
"""
from __future__ import annotations

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.modules.deployments.models import DeploymentMember, DeploymentProject
from app.modules.users.models import (
    ApplicationAllowedRole,
    ExternalApplication,
    Role,
    User,
    UserRole,
)

SOURCE_MANUAL = "manual"
SOURCE_DEPLOYMENT = "deployment"


def deployment_host(config) -> str:
    """Host tempat aplikasi hasil deployment berjalan."""
    from app.modules.deployments.config import TARGET_VM

    if config.target == TARGET_VM and config.vm_host:
        return config.vm_host
    url = (config.portainer_url or settings.DEPLOY_PORTAINER_URL or "").strip()
    if url:
        raw = url.split("://", 1)[-1]
        raw = raw.split("/", 1)[0]
        if "@" in raw:
            raw = raw.split("@", 1)[1]
        return raw.split(":", 1)[0]
    return ""


def app_url_for(project: DeploymentProject) -> str:
    """URL publik aplikasi hasil deployment."""
    if project.custom_domain:
        return f"https://{project.custom_domain}"
    if project.subdomain:
        return f"https://{project.subdomain}.{settings.DEPLOY_SUBDOMAIN_DOMAIN}"
    return ""


async def _unique_slug(
    db: AsyncSession, base: str, project_id: uuid.UUID
) -> str:
    """Slug unik untuk baris aplikasi — repo name bisa bentrok dengan app manual."""
    slug = base or "app"
    taken = (
        await db.execute(
            select(ExternalApplication.id).where(
                ExternalApplication.slug == slug,
                ExternalApplication.deployment_project_id != project_id,
            )
        )
    ).scalar_one_or_none()
    if taken is None:
        return slug
    return f"{slug}-{str(project_id)[:6]}"


async def _sync_allowed_roles(
    db: AsyncSession, app: ExternalApplication, project: DeploymentProject
) -> None:
    """App hasil deployment bisa diakses oleh anggota tim proyek.

    Role diambil dari tabel `user_roles` untuk pemohon dan seluruh anggota
    kelompok yang masih aktif. Kalau tim belum punya role di DB, admin bisa
    menetakkannya lewat tombol "Atur Akses" di halaman aplikasi.
    """
    res_members = await db.execute(
        select(DeploymentMember.user_id).where(
            DeploymentMember.project_id == project.id,
            DeploymentMember.removed_at.is_(None),
        )
    )
    member_ids = [project.requester_id] + list(res_members.scalars().all())
    res = await db.execute(
        select(Role)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(
            UserRole.user_id.in_(list(dict.fromkeys(member_ids))),
            UserRole.revoked_at.is_(None),
        )
    )
    roles = list(res.scalars().all())
    await db.execute(
        delete(ApplicationAllowedRole).where(
            ApplicationAllowedRole.application_id == app.id
        )
    )
    for role in roles:
        db.add(
            ApplicationAllowedRole(application_id=app.id, role_id=role.id)
        )
    await db.flush()


async def sync_portal_app(
    db: AsyncSession,
    project: DeploymentProject,
    *,
    is_active: bool = True,
    host: str | None = None,
) -> ExternalApplication | None:
    """Buat/perbarui baris aplikasi portal untuk satu proyek deployment."""
    res = await db.execute(
        select(ExternalApplication).where(
            ExternalApplication.deployment_project_id == project.id
        )
    )
    app = res.scalars().first()
    if app is None:
        app = ExternalApplication(
            name=project.app_name,
            slug=await _unique_slug(db, project.repo_name or "", project.id),
            app_url="",
            source=SOURCE_DEPLOYMENT,
            deployment_project_id=project.id,
            display_order=0,
        )
        db.add(app)
        await db.flush()

    app.name = project.app_name
    app.slug = await _unique_slug(db, project.repo_name or app.slug, project.id)
    app.app_url = app_url_for(project)
    app.icon_url = project.icon_url
    app.host = host if host is not None else project.host
    app.port = project.host_port
    app.subdomain = project.subdomain
    app.tunnel_status = project.tunnel_status
    app.cloudflare_record_id = project.cloudflare_record_id
    app.is_active = is_active
    app.source = SOURCE_DEPLOYMENT
    app.deployment_project_id = project.id
    if app.host and app.port and not app.health_url:
        app.health_url = f"http://{app.host}:{app.port}"
        app.health_enabled = True
    await db.flush()

    await _sync_allowed_roles(db, app, project)
    return app


async def set_app_inactive(
    db: AsyncSession, project: DeploymentProject
) -> None:
    """Nonaktifkan aplikasi portal saat proyek disuspend/diarsipkan."""
    res = await db.execute(
        select(ExternalApplication).where(
            ExternalApplication.deployment_project_id == project.id
        )
    )
    app = res.scalars().first()
    if app is None:
        return
    app.is_active = False
    app.tunnel_status = project.tunnel_status or "removed"
    await db.flush()


async def owner_of(
    db: AsyncSession, app: ExternalApplication
) -> User | None:
    """Pemilik proyek deployment (untuk sinkronisasi role akses)."""
    if not app.deployment_project_id:
        return None
    res = await db.execute(
        select(User).join(
            DeploymentProject, DeploymentProject.requester_id == User.id
        ).where(DeploymentProject.id == app.deployment_project_id)
    )
    return res.scalars().first()
