import asyncio
import time

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from app.common.dependencies import get_db, get_current_user
from app.common.permissions import require_permission
from app.modules.users.service import UserService
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import UserProfileResponse, RoleApprovalAction
from app.modules.users.health_service import (
    HealthResult,
    health_cache,
    parse_health_target,
    probe_health,
)
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.modules.users.models import ExternalApplication, ApplicationAllowedRole, AppHealthState, Role, StudentProfile, EmployeeProfile, User, UserAppPreference
from app.modules.users.schemas import StudentProfileCreate, EmployeeProfileCreate, RoleResponse
from app.modules.users.preferences import (
    AppPreferencesOut,
    AppPreferencesUpdate,
    default_preferences,
    merge_preferences,
)


router = APIRouter(tags=["Users"])
portal_router = APIRouter(tags=["Portal"])


def _user_role_codes(current_user: dict) -> set[str]:
    """Kode role yang dimiliki caller.

    Gabungkan role dari Keycloak `realm_access.roles` dan `groups`, lalu
    normalisasi: hapus prefix `/` supaya pencocokan dengan `role.code`
    (yang tidak ber-prefix) tetap konsisten.
    """
    realm = current_user.get("realm_access", {}) or {}
    realm_roles = realm.get("roles", []) if isinstance(realm, dict) else []
    raw = set(current_user.get("groups", []) or []) | set(realm_roles or [])
    return {r.replace("/", "") for r in raw if isinstance(r, str)}


async def _accessible_apps(
    db: AsyncSession,
    current_user: dict,
    default_allow: bool = False,
) -> list[ExternalApplication]:
    """Aplikasi aktif yang boleh diakses user.

    Default-deny: aplikasi hanya tampil bila ada role user yang cocok dengan
    `allowed_roles`. `default_allow=True` (dipakai `/apps-all`) membuat
    aplikasi tanpa `allowed_roles` diperlakukan sebagai publik.
    """
    user_roles = _user_role_codes(current_user)
    query = (
        select(ExternalApplication)
        .where(ExternalApplication.is_active == True)
        .options(selectinload(ExternalApplication.allowed_roles).selectinload(ApplicationAllowedRole.role))
        .order_by(ExternalApplication.display_order.asc())
    )
    res = await db.execute(query)
    apps = res.scalars().all()

    accessible = []
    for app in apps:
        codes = [m.role.code for m in app.allowed_roles if m.role]
        if default_allow and not codes:
            accessible.append(app)
            continue
        if any(c in user_roles for c in codes):
            accessible.append(app)
    return accessible


@router.get("/me", response_model=UserProfileResponse)
async def get_my_profile(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    service = UserService(db)
    return await service.get_current_profile(current_user["sub"])


async def _load_preference(db: AsyncSession, current_user: dict):
    """Ambil user dari JWT lalu baris preferensi miliknya (bisa None)."""
    user_res = await db.execute(select(User).where(User.keycloak_id == current_user["sub"]))
    user = user_res.scalar_one()
    pref_res = await db.execute(
        select(UserAppPreference).where(UserAppPreference.user_id == user.id)
    )
    return user, pref_res.scalar_one_or_none()


@router.get("/me/app-preferences", response_model=AppPreferencesOut)
async def get_my_app_preferences(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Preferensi tampilan aplikasi milik caller.

    Kalau caller belum pernah menyimpan preferensi, barisnya dibuat dengan
    kategori bawaan lalu dikembalikan. Baris yang sudah ada dikembalikan apa
    adanya — termasuk kategorinya yang sengaja dikosongkan user.
    """
    user, existing = await _load_preference(db, current_user)
    if not existing:
        initial = default_preferences()
        existing = UserAppPreference(
            user_id=user.id,
            categories=initial.categories,
            app_categories=initial.app_categories,
            favorites=initial.favorites,
            sort_mode=initial.sort_mode,
            view_mode=initial.view_mode,
            updated_at=int(time.time()),
        )
        db.add(existing)
        await db.commit()
        return initial
    return AppPreferencesOut(
        categories=existing.categories or [],
        app_categories=existing.app_categories or {},
        favorites=existing.favorites or [],
        sort_mode=existing.sort_mode,
        view_mode=existing.view_mode,
    )


@router.put("/me/app-preferences", response_model=AppPreferencesOut)
async def put_my_app_preferences(
    payload: AppPreferencesUpdate,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Simpan preferensi tampilan aplikasi (upsert + partial merge).

    Section yang tidak dikirim (None) mempertahankan nilai lama.
    """
    user, existing = await _load_preference(db, current_user)
    if existing:
        current = AppPreferencesOut(
            categories=existing.categories or [],
            app_categories=existing.app_categories or {},
            favorites=existing.favorites or [],
            sort_mode=existing.sort_mode,
            view_mode=existing.view_mode,
        )
    else:
        current = default_preferences()
    merged = merge_preferences(current, payload)
    now = int(time.time())
    if existing:
        existing.categories = merged.categories
        existing.app_categories = merged.app_categories
        existing.favorites = merged.favorites
        existing.sort_mode = merged.sort_mode
        existing.view_mode = merged.view_mode
        existing.updated_at = now
    else:
        db.add(UserAppPreference(
            user_id=user.id,
            categories=merged.categories,
            app_categories=merged.app_categories,
            favorites=merged.favorites,
            sort_mode=merged.sort_mode,
            view_mode=merged.view_mode,
            updated_at=now,
        ))
    await db.commit()
    return merged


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


@router.get("/pending-approvals", dependencies=[Depends(require_permission("role-request", "read:role_request"))])
async def get_pending_approvals(db: AsyncSession = Depends(get_db)):
    service = UserService(db)
    return await service.repo.get_pending_role_requests()

@router.get("/processed-approvals", dependencies=[Depends(require_permission("role-request", "read:role_request"))])
async def get_processed_approvals(db: AsyncSession = Depends(get_db)):
    """Riwayat role request yang sudah di-approve/rejected (untuk tab Riwayat di FE)."""
    service = UserService(db)
    return await service.repo.get_processed_role_requests()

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
    # Default-allow: aplikasi tanpa restriksi role (allowed_roles kosong)
    # tetap ditampilkan, selain itu hanya kalau role user cocok.
    apps = await _accessible_apps(db, current_user, default_allow=True)

    accessible_apps = []
    for app in apps:
        accessible_apps.append({
            "id": str(app.id),
            "name": app.name,
            "slug": app.slug,
            "app_url": app.app_url,
            "icon_url": app.icon_url,
            "display_order": app.display_order,
            "version": app.version,
            "short_description": app.short_description,
            "full_description": app.full_description,
            "manual_status": app.manual_status,
            "status_message": app.status_message,
        })

    return accessible_apps

@portal_router.get("/apps")
async def get_my_applications(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    # Default-deny: aplikasi tanpa role yang cocok TIDAK ditampilkan,
    # walau allowed_roles kosong. Admin harus menambahkan role ke
    # allowed_roles agar app bisa diakses. Sebelumnya filter ini
    # `if not allowed_codes or ...` yang memperlakukan app tanpa
    # allowed_roles sebagai publik — itu yang menyebabkan app
    # "tanpa akses" muncul untuk semua user.
    apps = await _accessible_apps(db, current_user)

    accessible_apps = []
    for app in apps:
        allowed_codes = [mapping.role.code for mapping in app.allowed_roles if mapping.role]
        accessible_apps.append({
            "id": str(app.id),
            "name": app.name,
            "slug": app.slug,
            "app_url": app.app_url,
            "icon_url": app.icon_url,
            "display_order": app.display_order,
            # Metadata tampilan: versi + deskripsi singkat/lengkap.
            "version": app.version,
            "short_description": app.short_description,
            "full_description": app.full_description,
            # Status manual dari admin (maintenance/info) + pesannya.
            "manual_status": app.manual_status,
            "status_message": app.status_message,
            # Dikirim ke FE agar bisa defensive-filter kalau backend
            # longgar; FE cocokkan dengan role user dari JWT.
            "allowed_role_codes": allowed_codes,
        })

    return accessible_apps


@portal_router.get("/apps/health")
async def get_apps_health(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Status kesehatan aplikasi yang bisa diakses caller — DIBACA DARI DB.

    Health check dijalankan di backend oleh background monitor
    (`app.modules.users.health_monitor.HealthMonitor`) setiap
    `alert.interval_minutes` menit (default 5 menit). Hasil probe disimpan
    di tabel `app_health_states`, dan endpoint ini hanya membacanya.

    Konsekuensi: membuka halaman portal tidak pernah memicu probe ke
    aplikasi lain — beban network tersebar di satu worker background, bukan
    di request user.
    """
    apps = await _accessible_apps(db, current_user)
    if not apps:
        return {"checked_at": 0, "results": []}

    states = await db.execute(
        select(AppHealthState).where(
            AppHealthState.app_id.in_([app.id for app in apps])
        )
    )
    by_app = {str(s.app_id): s for s in states.scalars().all()}

    results: list[dict] = []
    checked_at = 0
    for app in apps:
        state = by_app.get(str(app.id))
        if state is None:
            # Belum pernah ada probe untuk app ini (mis. baru ditambahkan,
            # atau health_enabled-nya sempat mati).
            results.append({
                "app_id": str(app.id),
                "status": "unknown",
                "latency_ms": None,
                "http_status": None,
                "message": "Belum ada hasil pemeriksaan kesehatan",
                "target": app.health_url or app.app_url,
                "checked_at": 0,
            })
            continue

        checked_at = max(checked_at, state.last_checked_at)
        results.append({
            "app_id": str(app.id),
            "status": state.status,
            "latency_ms": state.latency_ms,
            "http_status": state.http_status,
            "message": state.message or "",
            "target": state.target or (app.health_url or app.app_url),
            "checked_at": state.last_checked_at,
        })

    return {"checked_at": checked_at, "results": results}


# ---------------------------------------------------------------------------
# DI NONAKTIFKAN (2026-12-27) — probe health langsung dari dalam request.
#
# Endpoint `/apps/health` sekarang membaca tabel `app_health_states`, yang
# diisi background monitor setiap `alert.interval_minutes` menit. Versi lama
# (fungsi di bawah) mem-probe aplikasi saat request masuk + cache 30 detik,
# sehingga setiap user yang membuka portal ikut menambah beban probe.
#
# Fungsi ini sengaja TIDAK dihapus dan TIDAK dipanggil — dipakai lagi kalau
# nanti ada kebutuhan refresh on-demand (mis. tombol "Cek Ulang" khusus admin).
# ---------------------------------------------------------------------------


async def _probe_apps_health_live(
    apps: list[ExternalApplication],
    refresh: bool = False,
) -> dict:
    """Probe langsung ke aplikasi — hanya dipakai sebagai referensi."""
    semaphore = asyncio.Semaphore(10)

    async def probe(app: ExternalApplication) -> dict:
        app_id = str(app.id)
        raw_url = app.health_url or app.app_url

        if not app.health_enabled:
            return {
                "app_id": app_id,
                "status": "unknown",
                "latency_ms": None,
                "http_status": None,
                "message": "Pemeriksaan health dimatikan",
                "target": raw_url,
                "checked_at": int(time.time()),
            }

        if not refresh:
            cached = health_cache.get(app_id)
            if cached:
                return {
                    "app_id": app_id,
                    "status": cached.status,
                    "latency_ms": cached.latency_ms,
                    "http_status": cached.http_status,
                    "message": cached.message,
                    "target": cached.target,
                    "checked_at": cached.checked_at,
                }

        async with semaphore:
            try:
                target = parse_health_target(raw_url)
            except ValueError as exc:
                # URL tidak valid → status unknown, bukan error 500.
                result = HealthResult(
                    status="unknown",
                    latency_ms=0,
                    http_status=None,
                    message=f"URL health tidak valid: {exc}",
                    target=raw_url,
                    checked_at=int(time.time()),
                )
            else:
                try:
                    result = await probe_health(
                        target,
                        app.health_path,
                        app.health_timeout_ms or 5000,
                    )
                except Exception as exc:
                    # Satu target error tidak boleh menggagalkan seluruh response.
                    result = HealthResult(
                        status="unknown",
                        latency_ms=0,
                        http_status=None,
                        message=f"Gagal memeriksa health: {type(exc).__name__}: {exc}",
                        target=raw_url,
                        checked_at=int(time.time()),
                    )
                else:
                    health_cache.put(app_id, result)

        return {
            "app_id": app_id,
            "status": result.status,
            "latency_ms": result.latency_ms,
            "http_status": result.http_status,
            "message": result.message,
            "target": result.target,
            "checked_at": result.checked_at,
        }

    gathered = await asyncio.gather(
        *(probe(app) for app in apps), return_exceptions=True
    )
    results = []
    for app, item in zip(apps, gathered):
        if isinstance(item, BaseException):
            results.append({
                "app_id": str(app.id),
                "status": "unknown",
                "latency_ms": None,
                "http_status": None,
                "message": f"Gagal memeriksa health: {type(item).__name__}: {item}",
                "target": app.health_url or app.app_url,
                "checked_at": int(time.time()),
            })
        else:
            results.append(item)

    return {"checked_at": int(time.time()), "results": results}
