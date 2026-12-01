from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from app.common.dependencies import get_db, get_current_user
from app.common.permissions import require_permission
from app.modules.users.service import UserService
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import UserProfileResponse, RoleApprovalAction
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.modules.users.models import ExternalApplication, ApplicationAllowedRole, Role, StudentProfile, EmployeeProfile, User
from app.modules.users.schemas import StudentProfileCreate, EmployeeProfileCreate, RoleResponse


router = APIRouter(tags=["Users"])
portal_router = APIRouter(tags=["Portal"])


@router.get("/me", response_model=UserProfileResponse)
async def get_my_profile(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    service = UserService(db)
    return await service.get_current_profile(current_user["sub"])


@router.get("/login-history")
async def get_login_history(
    limit: int = Query(10, ge=1, le=50),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Riwayat login caller (maks 50 entry). Untuk ditampilkan di Dashboard."""
    repo = UserRepository(db)
    user = await repo.get_by_keycloak_id(current_user["sub"])
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    return await repo.get_login_history(user.id, limit=limit)


@router.get("/role-requests/mine")
async def get_my_role_requests(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Riwayat klaim peran (pending + processed) milik caller.
    Endpoint ini dipakai oleh /role agar user biasa hanya melihat klaim
    miliknya sendiri — endpoint admin /pending-approvals & /processed-approvals
    tetap dipakai ApprovalsPage untuk antrian approval approver.
    """
    repo = UserRepository(db)
    user = await repo.get_by_keycloak_id(current_user["sub"])
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    return await repo.get_role_requests_by_user(user.id)


# @router.get("/pending-approvals", dependencies=[Depends(require_permission("/api/users/pending-approvals", action_permission="read:role_request"))])
@router.get("/pending-approvals", dependencies=[Depends(require_permission("role-request", "read:role_request"))])
async def get_pending_approvals(db: AsyncSession = Depends(get_db)):
    service = UserService(db)
    return await service.repo.get_pending_role_requests()

# @router.get("/processed-approvals", dependencies=[Depends(require_permission("/api/users/pending-approvals", action_permission="read:role_request"))])
@router.get("/processed-approvals", dependencies=[Depends(require_permission("role-request", "read:role_request"))])
async def get_processed_approvals(db: AsyncSession = Depends(get_db)):
    """Riwayat role request yang sudah di-approve/rejected (untuk tab Riwayat di FE)."""
    service = UserService(db)
    return await service.repo.get_processed_role_requests()

# @router.post("/approve-role", dependencies=[Depends(require_permission("/api/users/approve-role", action_permission="approve:role_request"))])
@router.post("/approve-role", dependencies=[Depends(require_permission("role-request", "approve:role_request"))])
async def approve_role(
    payload: RoleApprovalAction,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    service = UserService(db)
    return await service.process_role_approval(
        reviewer_keycloak_id=current_user["sub"],
        request_id=payload.request_id,
        action=payload.status,
        rejection_note=payload.rejection_note
    )

@router.get("/roles", response_model=list[RoleResponse])
async def list_available_roles(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Role))
    return result.scalars().all()

@router.post("/profile/student")
async def save_student_profile(
    payload: StudentProfileCreate,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    user_res = await db.execute(select(User).where(User.keycloak_id == current_user["sub"]))
    user = user_res.scalar_one()
    
    profile = StudentProfile(
        user_id=user.id,
        nim=payload.nim,
        study_program=payload.study_program,
        batch_year=payload.batch_year
    )
    db.add(profile)
    await db.commit()
    return {"message": "Profil mahasiswa berhasil disimpan"}

@router.post("/profile/employee")
async def save_employee_profile(
    payload: EmployeeProfileCreate,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    user_res = await db.execute(select(User).where(User.keycloak_id == current_user["sub"]))
    user = user_res.scalar_one()
    
    profile = EmployeeProfile(
        user_id=user.id,
        nip=payload.nip,
        nidn=payload.nidn,
        type=payload.type,
        department=payload.department
    )
    db.add(profile)
    await db.commit()
    return {"message": "Profil pegawai berhasil disimpan"}


@portal_router.get("/apps-all")
async def get_my_applications(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    user_roles = current_user.get("groups", [])
    
    # Ambil aplikasi aktif beserta role yang diizinkan
    query = (
        select(ExternalApplication)
        .where(ExternalApplication.is_active == True)
        .options(selectinload(ExternalApplication.allowed_roles).selectinload(ApplicationAllowedRole.role))
        .order_by(ExternalApplication.display_order.asc())
    )
    res = await db.execute(query)
    apps = res.scalars().all()
    
    # Filter aplikasi: tampilkan jika role user cocok atau aplikasi bersifat publik (tidak ada restriksi role)
    accessible_apps = []
    for app in apps:
        allowed_codes = [mapping.role.code for mapping in app.allowed_roles if mapping.role]
        if not allowed_codes or any(r in user_roles for r in allowed_codes):
            accessible_apps.append({
                "id": str(app.id),
                "name": app.name,
                "slug": app.slug,
                "app_url": app.app_url,
                "icon_url": app.icon_url,
                "display_order": app.display_order
            })
            
    return accessible_apps

@portal_router.get("/apps")
async def get_my_applications(
    # current_user: dict = Depends(require_permission("/api/portal/apps")),
    # current_user: dict = Depends(require_permission("portal-apps", "access")),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    # Gabungkan role dari Keycloak realm_access dan groups
    user_roles = set(current_user.get("realm_access", {}).get("roles", []))
    user_roles.update(current_user.get("groups", []))
    # Normalisasi: hapus prefix `/` (kalau ada) supaya pencocokan
    # dengan role.code (yang tidak ber-prefix) tetap konsisten.
    user_roles = {r.replace("/", "") for r in user_roles if isinstance(r, str)}

    query = (
        select(ExternalApplication)
        .where(ExternalApplication.is_active == True)
        .options(selectinload(ExternalApplication.allowed_roles).selectinload(ApplicationAllowedRole.role))
        .order_by(ExternalApplication.display_order.asc())
    )
    res = await db.execute(query)
    apps = res.scalars().all()

    accessible_apps = []
    for app in apps:
        allowed_codes = [mapping.role.code for mapping in app.allowed_roles if mapping.role]
        # Default-deny: aplikasi tanpa role yang cocok TIDAK ditampilkan,
        # walau allowed_roles kosong. Admin harus menambahkan role ke
        # allowed_roles agar app bisa diakses. Sebelumnya filter ini
        # `if not allowed_codes or ...` yang memperlakukan app tanpa
        # allowed_roles sebagai publik — itu yang menyebabkan app
        # "tanpa akses" muncul untuk semua user.
        if any(r in user_roles for r in allowed_codes):
            accessible_apps.append({
                "id": str(app.id),
                "name": app.name,
                "slug": app.slug,
                "app_url": app.app_url,
                "icon_url": app.icon_url,
                "display_order": app.display_order,
                # Dikirim ke FE agar bisa defensive-filter kalau backend
                # longgar; FE cocokkan dengan role user dari JWT.
                "allowed_role_codes": allowed_codes,
            })

    return accessible_apps