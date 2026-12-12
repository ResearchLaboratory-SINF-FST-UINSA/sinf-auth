import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.common.dependencies import get_db, get_current_user
from app.modules.users.models import (
    EmployeeProfile,
    Role,
    StudentProfile,
    User,
)
from app.modules.users.schemas import (
    EmployeeProfileCreate,
    StudentProfileCreate,
)

router = APIRouter(tags=["Users Management"])


# ======================================================================
# Scope resolver — JWT only (tidak ada policy engine eksternal)
# ======================================================================

ADMIN_ROLE_CODES = ("SINF_Role_SysAdmin", "admin", "sinf-admin")
KAPRODI_ROLE_CODE = "SINF_Role_KetuaProdi"
KETUA_LAB_ROLE_CODE = "SINF_Role_KetuaLaboratorium"


def _caller_role_codes(current_user: dict) -> set[str]:
    """Kumpulkan semua role caller dari klaim `groups` dan `realm_access.roles`.
    Menduplikasi logika yang ada di `apps-all`/`apps` agar konsisten."""
    realm = current_user.get("realm_access", {}) or {}
    realm_roles = realm.get("roles", []) if isinstance(realm, dict) else []
    raw = set(current_user.get("groups", []) or []) | set(realm_roles or [])
    return {str(r).replace("/", "") for r in raw if isinstance(r, str)}


def _role_code_in(current_user: dict, code: str) -> bool:
    return code.replace("/", "") in _caller_role_codes(current_user)


async def _resolve_caller_scope(
    current_user: dict,
    db: AsyncSession,
) -> dict:
    """Tentukan scope caller:
      - admin (SysAdmin) → akses semua user
      - ketua_prodi → filter ke study_program/department = managed_scope
      - ketua_lab → filter ke department = managed_lab
      - none → 403

    Precedence: admin > kaprodi > ketua_lab. SysAdmin tidak boleh dibatasi
    meskipun dia juga ketua prodi/lab."""
    if _role_code_in(current_user, ADMIN_ROLE_CODES[0]) or any(
        _role_code_in(current_user, c) for c in ADMIN_ROLE_CODES
    ):
        return {"scope": "admin"}

    if _role_code_in(current_user, KAPRODI_ROLE_CODE):
        stmt = select(Role).where(Role.code == KAPRODI_ROLE_CODE)
        res = await db.execute(stmt)
        role = res.scalar_one_or_none()
        if role and role.managed_scope:
            return {"scope": "ketua_prodi", "managed_scope": role.managed_scope}

    if _role_code_in(current_user, KETUA_LAB_ROLE_CODE):
        stmt = select(Role).where(Role.code == KETUA_LAB_ROLE_CODE)
        res = await db.execute(stmt)
        role = res.scalar_one_or_none()
        if role and role.managed_lab:
            return {"scope": "ketua_lab", "managed_lab": role.managed_lab}

    return {"scope": "none"}


def _require_scope(scope: dict) -> None:
    """Kalau caller tidak punya scope management, raise 403."""
    if scope.get("scope") == "none":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Anda tidak memiliki wewenang untuk halaman manajemen pengguna.",
        )


def _user_in_scope(user: User, scope: dict) -> bool:
    """Cek apakah satu user masuk dalam scope caller (untuk endpoint
    single-user seperti GET/PUT profile)."""
    if scope["scope"] == "admin":
        return True
    student = getattr(user, "student_profile", None)
    employee = getattr(user, "employee_profile", None)
    if scope["scope"] == "ketua_prodi":
        target = scope.get("managed_scope")
        if student and student.study_program == target:
            return True
        if employee and employee.department == target:
            return True
        return False
    if scope["scope"] == "ketua_lab":
        target = scope.get("managed_lab")
        if employee and employee.department == target:
            return True
        return False
    return False


def _serialize_user(user: User) -> dict:
    sp = getattr(user, "student_profile", None)
    ep = getattr(user, "employee_profile", None)
    return {
        "id": str(user.id),
        "username": user.username,
        "email": user.email,
        "full_name": user.full_name,
        "phone": user.phone,
        "user_type": user.user_type,
        "status": user.status,
        "is_email_verified": user.is_email_verified,
        "created_at": user.created_at,
        "student_profile": {
            "nim": sp.nim,
            "study_program": sp.study_program,
            "batch_year": sp.batch_year,
        } if sp else None,
        "employee_profile": {
            "nip": ep.nip,
            "nidn": ep.nidn,
            "type": ep.type,
            "department": ep.department,
        } if ep else None,
    }


# ======================================================================
# Endpoint: list users (filtered by caller's scope)
# ======================================================================

@router.get("/management/list")
async def list_users_for_management(
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Daftar pengguna yang berada dalam scope caller.

    - SysAdmin → semua user.
    - KetuaProdi → user dengan study_program atau department = managed_scope.
    - KetuaLab → user dengan department = managed_lab.

    Search `q` cocokkan ke username/email/full_name (case-insensitive)."""
    scope = await _resolve_caller_scope(current_user, db)
    _require_scope(scope)

    limit = max(1, min(limit, 200))
    offset = max(0, offset)

    stmt = (
        select(User)
        .options(
            selectinload(User.student_profile),
            selectinload(User.employee_profile),
        )
        .order_by(User.full_name.asc())
    )

    # Filter berdasar scope.
    if scope["scope"] == "ketua_prodi":
        target = scope["managed_scope"]
        stmt = stmt.join(StudentProfile, isouter=True).join(
            EmployeeProfile, isouter=True
        ).where(
            or_(
                StudentProfile.study_program == target,
                EmployeeProfile.department == target,
            )
        )
    elif scope["scope"] == "ketua_lab":
        target = scope["managed_lab"]
        stmt = stmt.join(EmployeeProfile, isouter=True).where(
            EmployeeProfile.department == target
        )

    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(like),
                User.email.ilike(like),
                User.full_name.ilike(like),
            )
        )

    # Hitung total sebelum pagination untuk UI.
    count_stmt = select(User.id)
    if scope["scope"] == "ketua_prodi":
        count_stmt = count_stmt.join(StudentProfile, isouter=True).join(
            EmployeeProfile, isouter=True
        ).where(
            or_(
                StudentProfile.study_program == scope["managed_scope"],
                EmployeeProfile.department == scope["managed_scope"],
            )
        )
    elif scope["scope"] == "ketua_lab":
        count_stmt = count_stmt.join(EmployeeProfile, isouter=True).where(
            EmployeeProfile.department == scope["managed_lab"]
        )
    if q:
        like = f"%{q.strip()}%"
        count_stmt = count_stmt.where(
            or_(
                User.username.ilike(like),
                User.email.ilike(like),
                User.full_name.ilike(like),
            )
        )
    total_res = await db.execute(count_stmt)
    total = len(total_res.scalars().all())

    stmt = stmt.limit(limit).offset(offset)
    res = await db.execute(stmt)
    users = res.scalars().unique().all()

    return {
        "items": [_serialize_user(u) for u in users],
        "total": total,
        "limit": limit,
        "offset": offset,
        "scope": scope["scope"],
        "managed_scope": scope.get("managed_scope"),
        "managed_lab": scope.get("managed_lab"),
    }


# ======================================================================
# Endpoint: detail satu user (untuk dialog edit profile)
# ======================================================================

@router.get("/management/{user_id}")
async def get_user_for_management(
    user_id: uuid.UUID,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    scope = await _resolve_caller_scope(current_user, db)
    _require_scope(scope)

    stmt = (
        select(User)
        .where(User.id == user_id)
        .options(
            selectinload(User.student_profile),
            selectinload(User.employee_profile),
        )
    )
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")

    if not _user_in_scope(user, scope):
        raise HTTPException(
            status_code=403,
            detail="User ini berada di luar scope wewenang Anda.",
        )

    return _serialize_user(user)


# ======================================================================
# Endpoint: upsert profile student
# ======================================================================

@router.put("/management/{user_id}/profile/student")
async def upsert_student_profile_by_admin(
    user_id: uuid.UUID,
    payload: StudentProfileCreate,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    scope = await _resolve_caller_scope(current_user, db)
    _require_scope(scope)

    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    if not _user_in_scope(user, scope):
        raise HTTPException(
            status_code=403,
            detail="User ini berada di luar scope wewenang Anda.",
        )

    # Upsert: kalau sudah ada, update; kalau belum, insert.
    stmt = select(StudentProfile).where(StudentProfile.user_id == user_id)
    res = await db.execute(stmt)
    profile = res.scalar_one_or_none()
    if profile:
        profile.nim = payload.nim
        profile.study_program = payload.study_program
        profile.batch_year = payload.batch_year
    else:
        profile = StudentProfile(
            user_id=user_id,
            nim=payload.nim,
            study_program=payload.study_program,
            batch_year=payload.batch_year,
        )
        db.add(profile)

    await db.commit()
    await db.refresh(profile)
    return {
        "message": "Profil mahasiswa berhasil disimpan",
        "nim": profile.nim,
        "study_program": profile.study_program,
        "batch_year": profile.batch_year,
    }


# ======================================================================
# Endpoint: upsert profile employee
# ======================================================================

@router.put("/management/{user_id}/profile/employee")
async def upsert_employee_profile_by_admin(
    user_id: uuid.UUID,
    payload: EmployeeProfileCreate,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    scope = await _resolve_caller_scope(current_user, db)
    _require_scope(scope)

    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    if not _user_in_scope(user, scope):
        raise HTTPException(
            status_code=403,
            detail="User ini berada di luar scope wewenang Anda.",
        )

    stmt = select(EmployeeProfile).where(EmployeeProfile.user_id == user_id)
    res = await db.execute(stmt)
    profile = res.scalar_one_or_none()
    if profile:
        profile.nip = payload.nip
        profile.nidn = payload.nidn
        profile.type = payload.type
        profile.department = payload.department
    else:
        profile = EmployeeProfile(
            user_id=user_id,
            nip=payload.nip,
            nidn=payload.nidn,
            type=payload.type,
            department=payload.department,
        )
        db.add(profile)

    await db.commit()
    await db.refresh(profile)
    return {
        "message": "Profil pegawai berhasil disimpan",
        "nip": profile.nip,
        "nidn": profile.nidn,
        "type": profile.type,
        "department": profile.department,
    }
