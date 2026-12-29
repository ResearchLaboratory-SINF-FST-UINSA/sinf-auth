"""Router modul Service Form — App Deployment.

Endpoint di bawah `/api/deployments` dipakai user (pemohon, ketua, anggota)
dan approver. Endpoint admin ada di router terpisah (`admin_router.py`)
yang di-mount di `/api/admin/deployments`.
"""
from __future__ import annotations

import uuid

from fastapi import BackgroundTasks, APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.common.dependencies import get_current_user, get_db
from app.modules.deployments.models import (
    CourseCode,
    DeploymentApproval,
    DeploymentAuditLog,
    DeploymentEnvVersion,
    DeploymentExtension,
    DeploymentProject,
    DeploymentSupervisor,
    STATUS_DRAFT,
    STATUS_REJECTED,
)
from app.modules.deployments.permissions import is_admin, is_supervisor
from app.modules.deployments.schemas import (
    ARCHITECTURE_LABELS,
    BUILD_METHOD_LABELS,
    CATEGORY_LABELS,
    SCHEME_LABELS,
    SERVICE_LABELS,
    STATUS_LABELS,
    USER_ESTIMATE_LABELS,
    AuditOut,
    CourseCodeOut,
    CredentialsOut,
    CredentialsRotateIn,
    DecisionPayload,
    EnvOut,
    EnvVersionOut,
    ExtensionCreate,
    ExtensionDecision,
    ExtensionOut,
    HealthOut,
    MemberOut,
    MemberPayload,
    ProjectOut,
    RejectPayload,
    RepoNamePreview,
    SupervisorOut,
    ServiceOut,
    Stage1Create,
    Stage1Update,
    Stage2Payload,
    to_wib,
)
from app.modules.deployments.service import provision_in_background, DeploymentError, DeploymentService
from app.modules.users.models import User

router = APIRouter(tags=["Deployments"])


# ======================================================================
# Helpers
# ======================================================================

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


def _err(exc: DeploymentError) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


def _can_manage(project: DeploymentProject, user: User, *, admin: bool) -> bool:
    """Pemohon, ketua kelompok, dan admin boleh mengubah tahap 1/2."""
    if admin:
        return True
    return user.id in (project.requester_id, project.group_leader_id)


async def _load(db: AsyncSession, project_id: uuid.UUID) -> DeploymentProject:
    """Ambil proyek beserta relasinya (eager load — SQLAlchemy async tidak
    boleh melakukan lazy load di luar greenlet)."""
    res = await db.execute(
        select(DeploymentProject)
        .where(DeploymentProject.id == project_id)
        .options(
            selectinload(DeploymentProject.members),
            selectinload(DeploymentProject.services),
            selectinload(DeploymentProject.env_vars),
            selectinload(DeploymentProject.supervisors).selectinload(
                DeploymentSupervisor.user
            ),
        )
    )
    project = res.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Proyek tidak ditemukan"
        )
    return project


async def _project_out(
    db: AsyncSession, project_id: uuid.UUID, service: DeploymentService
) -> ProjectOut:
    """Susun response lengkap untuk satu proyek."""
    project = await _load(db, project_id)
    requester = await db.get(User, project.requester_id)
    supervisor = (
        await db.get(User, project.supervisor_id) if project.supervisor_id else None
    )
    supervisor_rows: list[SupervisorOut] = []
    for sup in project.supervisors:
        sup_user = sup.user or await db.get(User, sup.user_id)
        supervisor_rows.append(
            SupervisorOut(
                id=str(sup.id),
                user_id=str(sup.user_id),
                username=sup_user.username if sup_user else None,
                full_name=sup_user.full_name if sup_user else None,
                email=sup_user.email if sup_user else None,
            )
        )
    members: list[MemberOut] = []
    for m in project.members:
        member_user = await db.get(User, m.user_id)
        members.append(
            MemberOut(
                id=str(m.id),
                user_id=str(m.user_id),
                username=member_user.username if member_user else None,
                full_name=member_user.full_name if member_user else None,
                email=member_user.email if member_user else None,
                is_leader=m.is_leader,
                removed_at=m.removed_at,
            )
        )
    services = [
        ServiceOut(
            id=str(s.id),
            name=s.name,
            display_name=s.display_name or s.name,
            build_file=s.build_file,
            internal_port=s.internal_port,
            health_url=s.health_url,
            health_path=s.health_path,
            health_timeout_ms=s.health_timeout_ms,
            persistent_volume=s.persistent_volume,
            volume_path=s.volume_path,
            volume_size_mb=s.volume_size_mb,
            cpu_limit=s.cpu_limit,
            memory_limit_mb=s.memory_limit_mb,
        )
        for s in project.services
    ]
    env_vars = [
        EnvOut(
            key=v.key,
            is_private=v.is_private,
            is_system=v.is_system,
            current_version=v.current_version,
            # Baris private tidak pernah mengirim nilai — hanya statusnya.
            value=None if v.is_private else v.value,
        )
        for v in project.env_vars
    ]
    return ProjectOut(
        id=str(project.id),
        app_name=project.app_name,
        category=project.category,
        scheme=project.scheme,
        course_code=project.course_code,
        course_name=project.course_name,
        project_year=project.project_year,
        purpose=project.purpose,
        target_users=project.target_users or [],
        user_estimate=project.user_estimate,
        benefits=project.benefits or [],
        features=project.features or [],
        start_date=project.start_date,
        end_date=project.end_date,
        deadline=project.deadline,
        start_date_wib=to_wib(project.start_date),
        end_date_wib=to_wib(project.end_date),
        deadline_wib=to_wib(project.deadline),
        repo_source=project.repo_source,
        github_username=project.github_username,
        repo_url=project.repo_url,
        repo_name=project.repo_name,
        repo_branch=project.repo_branch,
        db_types=project.db_types or [],
        storage_types=project.storage_types or [],
        db_name=project.db_name,
        db_user=project.db_user,
        db_host=project.db_host,
        db_port=project.db_port,
        bucket_name=project.bucket_name,
        s3_user=project.s3_user,
        requester_id=str(project.requester_id),
        requester_name=requester.full_name if requester else None,
        group_leader_id=str(project.group_leader_id) if project.group_leader_id else None,
        supervisor_id=str(project.supervisor_id) if project.supervisor_id else None,
        supervisor_name=supervisor.full_name if supervisor else None,
        supervisors=supervisor_rows,
        status=project.status,
        rejection_reason=project.rejection_reason,
        always_active=project.always_active,
        is_imported=project.is_imported,
        total_extension_days=project.total_extension_days,
        architecture=project.architecture,
        build_method=project.build_method,
        build_file=project.build_file,
        subdomain=project.subdomain,
        custom_domain=project.custom_domain,
        icon_url=project.icon_url,
        host=project.host,
        host_port=project.host_port,
        portainer_endpoint_id=project.portainer_endpoint_id,
        tunnel_status=project.tunnel_status,
        cors_origins=project.cors_origins or [],
        demo_username=project.demo_username,
        demo_role=project.demo_role,
        has_demo_password=bool(project.demo_password),
        demo_notes=project.demo_notes,
        admin_notes=project.admin_notes,
        members=members,
        services=services,
        env_vars=env_vars,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


# ======================================================================
# Metadata & master data
# ======================================================================

@router.get("/meta")
async def get_meta() -> dict:
    """Konstanta & label yang dipakai FE agar tidak diduplikasi."""
    return {
        "categories": CATEGORY_LABELS,
        "schemes": SCHEME_LABELS,
        "user_estimates": USER_ESTIMATE_LABELS,
        "architectures": ARCHITECTURE_LABELS,
        "build_methods": BUILD_METHOD_LABELS,
        "services": SERVICE_LABELS,
        "statuses": STATUS_LABELS,
    }


@router.get("/course-codes", response_model=list[CourseCodeOut])
async def list_course_codes(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[CourseCodeOut]:
    res = await db.execute(
        select(CourseCode).where(CourseCode.is_active == True).order_by(CourseCode.code)
    )
    return [
        CourseCodeOut(code=c.code, name=c.name, short_code=c.short_code)
        for c in res.scalars().all()
    ]


@router.get("/repo-name-preview", response_model=RepoNamePreview)
async def preview_repo_name(
    category: str,
    scheme: str,
    app_name: str,
    year: int,
    course_code: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> RepoNamePreview:
    """Preview nama repo (dan nama turunan) tanpa menyimpan."""
    service = DeploymentService(db)
    repo_name = await service.compute_repo_name(
        category=category,
        scheme=scheme,
        app_name=app_name,
        year=year,
        course_code=course_code,
    )
    from app.modules.deployments.naming import bucket_name_for, db_name_for

    return RepoNamePreview(
        repo_name=repo_name,
        db_name=db_name_for(repo_name),
        bucket_name=bucket_name_for(repo_name),
    )


# ======================================================================
# List & detail
# ======================================================================

@router.get("", response_model=list[ProjectOut])
async def list_projects(
    status_filter: str | None = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[ProjectOut]:
    """Proyek milik user. Admin melihat semua proyek."""
    user = await _current_user_row(db, current_user)
    admin = is_admin(current_user)
    service = DeploymentService(db)
    projects = await service.list_for_user(
        user.id, is_admin=admin, status=status_filter
    )
    out: list[ProjectOut] = []
    for p in projects:
        out.append(await _project_out(db, p.id, service))
    return out


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Anda tidak punya akses ke proyek ini",
        )
    service = DeploymentService(db)
    return await _project_out(db, project.id, service)


def _can_view(project: DeploymentProject, user: User, admin: bool) -> bool:
    if admin:
        return True
    if user.id in (project.requester_id, project.group_leader_id):
        return True
    if user.id == project.supervisor_id:
        return True
    if any(sup.user_id == user.id for sup in project.supervisors):
        return True
    return any(
        m.user_id == user.id and m.removed_at is None for m in project.members
    )


def _can_see_credentials(project: DeploymentProject, user: User, admin: bool) -> bool:
    """Kredensial service hanya untuk tim proyek (bukan pembimbing)."""
    if admin:
        return True
    if user.id in (project.requester_id, project.group_leader_id):
        return True
    return any(
        m.user_id == user.id and m.removed_at is None for m in project.members
    )


@router.get("/users/search")
async def search_users(
    q: str = Query("", max_length=100),
    role: str = Query("", max_length=60),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[dict]:
    """Cari user SINF untuk dipilih sebagai dosen pembimbing atau anggota.

    `role` berupa potongan nama role, misalnya `dosen` untuk mencari
    dosen & dosen mata kuliah.
    """
    await _current_user_row(db, current_user)
    from app.modules.users.models import Role, UserRole

    term = (q or "").strip()
    role_term = (role or "").strip()
    stmt = (
        select(User, UserRole, Role)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(UserRole.is_active.is_(True), UserRole.revoked_at.is_(None))
    )
    if term:
        pattern = f"%{term}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(pattern),
                User.full_name.ilike(pattern),
                User.email.ilike(pattern),
            )
        )
    if role_term:
        stmt = stmt.where(
            or_(
                Role.name.ilike(f"%{role_term}%"),
                Role.code.ilike(f"%{role_term}%"),
            )
        )
    stmt = stmt.order_by(User.full_name).limit(30)
    rows = (await db.execute(stmt)).all()

    seen: dict[str, dict] = {}
    for user, _user_role, user_role in rows:
        entry = seen.get(user.username)
        if entry is None:
            entry = {
                "username": user.username,
                "full_name": user.full_name,
                "email": user.email,
                "roles": [],
            }
            seen[user.username] = entry
        entry["roles"].append(user_role.name)
    return list(seen.values())


@router.get("/{project_id}/credentials", response_model=CredentialsOut)
async def get_credentials(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> CredentialsOut:
    """Lihat kredensial service milik proyek (database & object storage)."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_see_credentials(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya anggota proyek yang bisa melihat kredensial",
        )
    service = DeploymentService(db)
    return CredentialsOut(**service.project_credentials(project))


@router.put("/{project_id}/credentials", response_model=CredentialsOut)
async def rotate_credentials(
    project_id: uuid.UUID,
    payload: CredentialsRotateIn,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> CredentialsOut:
    """Putar kredensial proyek: password database & secret key object storage."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_see_credentials(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya anggota proyek yang bisa memutar kredensial",
        )
    if not (payload.rotate_db_password or payload.rotate_storage_key):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pilih minimal satu kredensial untuk diputar",
        )
    service = DeploymentService(db)
    try:
        result = await service.rotate_credentials(
            project,
            rotate_db_password=payload.rotate_db_password,
            rotate_storage_key=payload.rotate_storage_key,
            actor_id=user.id,
        )
    except DeploymentError as exc:
        await db.rollback()
        raise _err(exc) from exc
    await db.commit()
    return CredentialsOut(**result["credentials"])


# ======================================================================
# Tahap 1
# ======================================================================

@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: Stage1Create,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Buat record tahap 1 baru (status Draft)."""
    user = await _current_user_row(db, current_user)
    service = DeploymentService(db)
    try:
        project = await service.create_draft(
            payload=payload.model_dump(),
            requester_id=user.id,
            is_admin=is_admin(current_user),
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@router.put("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: uuid.UUID,
    payload: Stage1Update,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemohon, ketua kelompok, atau admin yang bisa mengubah",
        )
    service = DeploymentService(db)
    try:
        await service.update_stage1(
            project,
            payload.model_dump(exclude_unset=True),
            actor_id=user.id,
            is_admin=is_admin(current_user),
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@router.delete("/{project_id}", status_code=status.HTTP_200_OK)
async def delete_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Hapus proyek deployment.

    Pemohon (atau ketua kelompok) hanya boleh menghapus proyek yang belum
    diajukan atau sudah ditolak. Admin boleh menghapus proyek mana pun
    Except yang sedang berjalan (arsipkan dulu).
    """
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    admin = is_admin(current_user)
    if not _can_manage(project, user, admin=admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemohon, ketua kelompok, atau admin yang bisa menghapus",
        )
    if not admin and project.status not in (STATUS_DRAFT, STATUS_REJECTED):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Proyek yang sudah diajukan tidak bisa dihapus — hubungi admin",
        )
    service = DeploymentService(db)
    try:
        result = await service.delete_project(project, actor_id=user.id)
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return result


@router.post("/{project_id}/submit", response_model=ProjectOut)
async def submit_stage1(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Ajukan tahap 1 untuk disetujui."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemohon, ketua kelompok, atau admin yang bisa mengajukan",
        )
    service = DeploymentService(db)
    try:
        await service.submit_stage1(project, actor_id=user.id)
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@router.post("/{project_id}/approve", response_model=ProjectOut)
async def approve(
    project_id: uuid.UUID,
    payload: DecisionPayload,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Setujui tahap 1 (dosen pembimbing → admin) atau tahap 2 (admin)."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    admin = is_admin(current_user)
    service = DeploymentService(db)
    needs_provisioning = False
    try:
        if project.status == "pending_approval":
            needs_provisioning = await service.approve_stage1(
                project,
                approver_id=user.id,
                is_admin=admin,
                note=payload.note,
            )
        elif project.status == "ready_to_deploy":
            if not admin:
                raise DeploymentError("Persetujuan tahap 2 hanya untuk admin")
            await service.approve_stage2(
                project, approver_id=user.id, note=payload.note
            )
        else:
            raise DeploymentError("Proyek tidak sedang menunggu persetujuan")
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    if needs_provisioning:
        # Repo, database, dan bucket disiapkan setelah respons terkirim —
        # approve tidak lagi menunggu proses yang bisa 15 detik lebih.
        background_tasks.add_task(
            provision_in_background, project.id, user.id
        )
    return await _project_out(db, project.id, service)


@router.post("/{project_id}/reject", response_model=ProjectOut)
async def reject(
    project_id: uuid.UUID,
    payload: RejectPayload,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    supervisor_ok = user.id == project.supervisor_id or any(
        sup.user_id == user.id for sup in project.supervisors
    )
    if not (is_admin(current_user) or supervisor_ok):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya admin atau dosen pembimbing yang bisa menolak",
        )
    service = DeploymentService(db)
    try:
        await service.reject_stage1(
            project, approver_id=user.id, reason=payload.reason
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


# ======================================================================
# Tahap 2
# ======================================================================

@router.put("/{project_id}/stage2", response_model=ProjectOut)
async def save_stage2(
    project_id: uuid.UUID,
    payload: Stage2Payload,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemohon, ketua kelompok, atau admin yang bisa mengisi tahap 2",
        )
    service = DeploymentService(db)
    try:
        await service.save_stage2(
            project, payload.model_dump(exclude_unset=True), actor_id=user.id
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@router.post("/{project_id}/stage2/submit", response_model=ProjectOut)
async def submit_stage2(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemohon, ketua kelompok, atau admin yang bisa mengajukan",
        )
    service = DeploymentService(db)
    try:
        await service.submit_stage2(project, actor_id=user.id)
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


# ======================================================================
# Env
# ======================================================================

@router.get("/{project_id}/env", response_model=list[EnvOut])
async def list_env(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[EnvOut]:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    return [
        EnvOut(
            key=v.key,
            is_private=v.is_private,
            is_system=v.is_system,
            current_version=v.current_version,
            value=None if v.is_private else v.value,
        )
        for v in project.env_vars
    ]


@router.put("/{project_id}/env/{key}", response_model=list[EnvOut])
async def set_env(
    project_id: uuid.UUID,
    key: str,
    value: str,
    is_private: bool = Query(default=True),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[EnvOut]:
    """Simpan/ubah satu env var. Setiap perubahan membuat versi baru."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    service = DeploymentService(db)
    try:
        await service.set_env_var(
            project, key=key, value=value, is_private=is_private, actor_id=user.id
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return [
        EnvOut(
            key=v.key,
            is_private=v.is_private,
            is_system=v.is_system,
            current_version=v.current_version,
            value=None if v.is_private else v.value,
        )
        for v in project.env_vars
    ]


@router.delete("/{project_id}/env/{key}", response_model=list[EnvOut])
async def delete_env(
    project_id: uuid.UUID,
    key: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[EnvOut]:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    service = DeploymentService(db)
    try:
        await service.delete_env_var(project, key=key, actor_id=user.id)
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return [
        EnvOut(
            key=v.key,
            is_private=v.is_private,
            is_system=v.is_system,
            current_version=v.current_version,
            value=None if v.is_private else v.value,
        )
        for v in project.env_vars
    ]


@router.get("/{project_id}/env/versions", response_model=list[EnvVersionOut])
async def list_env_versions(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[EnvVersionOut]:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    service = DeploymentService(db)
    versions = await service.env_versions(project.id)
    return [
        EnvVersionOut(
            version=v.version,
            changed_keys=v.changed_keys or [],
            actor_id=str(v.actor_id) if v.actor_id else None,
            created_at=v.created_at,
        )
        for v in versions
    ]


# ======================================================================
# Anggota
# ======================================================================

@router.post("/{project_id}/members", response_model=ProjectOut)
async def add_member(
    project_id: uuid.UUID,
    payload: MemberPayload,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    try:
        target = uuid.UUID(payload.user_id)
    except ValueError as exc:
        raise _err(DeploymentError("User id tidak valid")) from exc
    service = DeploymentService(db)
    try:
        await service.add_member(project, user_id=target, actor_id=user.id)
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


@router.delete("/{project_id}/members/{user_id}", response_model=ProjectOut)
async def remove_member(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ProjectOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    service = DeploymentService(db)
    try:
        await service.remove_member(project, user_id=user_id, actor_id=user.id)
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    return await _project_out(db, project.id, service)


# ======================================================================
# Perpanjangan
# ======================================================================

@router.get("/{project_id}/extensions", response_model=list[ExtensionOut])
async def list_extensions(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[ExtensionOut]:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    res = await db.execute(
        select(DeploymentExtension)
        .where(DeploymentExtension.project_id == project_id)
        .order_by(DeploymentExtension.created_at.desc())
    )
    return [
        ExtensionOut(
            id=str(e.id),
            project_id=str(e.project_id),
            days=e.days,
            reason=e.reason,
            status=e.status,
            supervisor_decision=e.supervisor_decision,
            admin_decision=e.admin_decision,
            requested_by=str(e.requested_by) if e.requested_by else None,
            created_at=e.created_at,
        )
        for e in res.scalars().all()
    ]


@router.post("/{project_id}/extensions", response_model=ExtensionOut)
async def request_extension(
    project_id: uuid.UUID,
    payload: ExtensionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ExtensionOut:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_manage(project, user, admin=is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    service = DeploymentService(db)
    try:
        ext = await service.request_extension(
            project,
            days=payload.days,
            reason=payload.reason,
            actor_id=user.id,
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    await db.refresh(ext)
    return ExtensionOut(
        id=str(ext.id),
        project_id=str(ext.project_id),
        days=ext.days,
        reason=ext.reason,
        status=ext.status,
        supervisor_decision=ext.supervisor_decision,
        admin_decision=ext.admin_decision,
        requested_by=str(ext.requested_by) if ext.requested_by else None,
        created_at=ext.created_at,
    )


@router.post("/extensions/{extension_id}/decide", response_model=ExtensionOut)
async def decide_extension(
    extension_id: uuid.UUID,
    payload: ExtensionDecision,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> ExtensionOut:
    """Persetujuan perpanjangan: dosen pembimbing dulu, lalu admin."""
    user = await _current_user_row(db, current_user)
    res = await db.execute(
        select(DeploymentExtension).where(DeploymentExtension.id == extension_id)
    )
    ext = res.scalar_one_or_none()
    if ext is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pengajuan perpanjangan tidak ditemukan",
        )
    service = DeploymentService(db)
    try:
        await service.decide_extension(
            ext,
            decision=payload.decision,
            actor_id=user.id,
            is_admin=is_admin(current_user),
            is_supervisor_role=is_supervisor(current_user),
            note=payload.note,
        )
    except DeploymentError as exc:
        raise _err(exc) from exc
    await db.commit()
    await db.refresh(ext)
    return ExtensionOut(
        id=str(ext.id),
        project_id=str(ext.project_id),
        days=ext.days,
        reason=ext.reason,
        status=ext.status,
        supervisor_decision=ext.supervisor_decision,
        admin_decision=ext.admin_decision,
        requested_by=str(ext.requested_by) if ext.requested_by else None,
        created_at=ext.created_at,
    )


# ======================================================================
# Health & audit
# ======================================================================

@router.get("/{project_id}/health", response_model=HealthOut)
async def project_health(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> HealthOut:
    """Probe health tiap service lalu agregasi jadi status aplikasi."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    service = DeploymentService(db)
    result = await service.health(project)
    return HealthOut(**result)


@router.get("/{project_id}/audit", response_model=list[AuditOut])
async def project_audit(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[AuditOut]:
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    res = await db.execute(
        select(DeploymentAuditLog)
        .where(DeploymentAuditLog.project_id == project_id)
        .order_by(DeploymentAuditLog.created_at.desc())
    )
    return [
        AuditOut(
            id=str(a.id),
            entity=a.entity,
            entity_id=a.entity_id,
            action=a.action,
            actor_id=str(a.actor_id) if a.actor_id else None,
            changes=a.changes,
            created_at=a.created_at,
        )
        for a in res.scalars().all()
    ]


@router.get("/{project_id}/approvals", response_model=list[dict])
async def project_approvals(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
) -> list[dict]:
    """Riwayat persetujuan (tahap 1 & 2)."""
    user = await _current_user_row(db, current_user)
    project = await _load(db, project_id)
    if not _can_view(project, user, is_admin(current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Akses ditolak"
        )
    res = await db.execute(
        select(DeploymentApproval)
        .where(DeploymentApproval.project_id == project_id)
        .order_by(DeploymentApproval.created_at.asc())
    )
    return [
        {
            "id": str(a.id),
            "stage": a.stage,
            "decision": a.decision,
            "note": a.note,
            "approver_id": str(a.approver_id) if a.approver_id else None,
            "approver_type": a.approver_type,
            "decided_at": a.decided_at,
            "created_at": a.created_at,
        }
        for a in res.scalars().all()
    ]
