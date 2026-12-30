from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select, delete
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_db
from app.common.permissions import require_permission
from app.core.config import settings
from app.core.logging import get_logger
from app.modules.users.models import Role, ExternalApplication, ApplicationAllowedRole
from app.modules.admin.models import SETTING_TYPES, Setting
from app.modules.admin.schemas import (
    RoleCreate, RoleUpdate,
    AppCreate, AppUpdate,
    AssignRolesToAppRequest,
    SettingCreate, SettingUpdate, SettingOut,
)
from app.modules.admin.service import SettingsService, SettingsValidationError

logger = get_logger(__name__)

# Semua endpoint admin diproteksi Keycloak Authorization Services (UMA 2.0)
# Prefix path tidak di sini — di-mount dari main.py memakai settings.API_PREFIX.
router = APIRouter(
    tags=["Admin Management"],
    dependencies=[Depends(require_permission("admin-panel", "access"))]
)

# ==================== 1. CRUD ROLES ====================

@router.post("/roles", status_code=status.HTTP_201_CREATED)
async def create_role(payload: RoleCreate, db: AsyncSession = Depends(get_db)):
    exists = await db.execute(select(Role).where(Role.code == payload.code))
    if exists.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Kode role sudah terdaftar")

    # Validasi approver_role_id: kalau diisi, role harus sudah ada.
    if payload.approver_role_id is not None:
        approver = await db.get(Role, payload.approver_role_id)
        if not approver:
            raise HTTPException(
                status_code=400,
                detail=f"Approver role dengan ID {payload.approver_role_id} tidak ditemukan",
            )

    role = Role(**payload.model_dump())
    db.add(role)
    await db.commit()
    await db.refresh(role)
    return role

@router.get("/roles")
async def list_roles(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Role))
    return res.scalars().all()

@router.put("/roles/{role_id}")
async def update_role(role_id: UUID, payload: RoleUpdate, db: AsyncSession = Depends(get_db)):
    role = await db.get(Role, role_id)
    if not role:
        raise HTTPException(status_code=404, detail="Role tidak ditemukan")

    # Validasi approver_role_id hanya bila field ini dikirim di payload.
    if "approver_role_id" in payload.model_dump(exclude_unset=True):
        new_approver_id = payload.approver_role_id
        if new_approver_id is not None:
            approver = await db.get(Role, new_approver_id)
            if not approver:
                raise HTTPException(
                    status_code=400,
                    detail=f"Approver role dengan ID {new_approver_id} tidak ditemukan",
                )

    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(role, key, value)

    await db.commit()
    await db.refresh(role)
    return role

@router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(role_id: UUID, db: AsyncSession = Depends(get_db)):
    role = await db.get(Role, role_id)
    if not role:
        raise HTTPException(status_code=404, detail="Role tidak ditemukan")
    
    await db.delete(role)
    await db.commit()

# ==================== 2. CRUD EXTERNAL APPS ====================

@router.post("/apps", status_code=status.HTTP_201_CREATED)
async def create_app(payload: AppCreate, db: AsyncSession = Depends(get_db)):
    exists = await db.execute(select(ExternalApplication).where(ExternalApplication.slug == payload.slug))
    if exists.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Slug aplikasi sudah terdaftar")
    if payload.subdomain:
        taken = await db.execute(
            select(ExternalApplication).where(ExternalApplication.subdomain == payload.subdomain)
        )
        if taken.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Subdomain sudah dipakai aplikasi lain")

    data = payload.model_dump()
    app = ExternalApplication(**data, source="manual")
    db.add(app)
    await db.commit()
    await db.refresh(app)
    return app


async def _move_tunnel_record(
    app: ExternalApplication, old_subdomain: str | None, new_subdomain: str | None
) -> None:
    """Pindahkan record DNS tunnel saat subdomain aplikasi berubah."""
    from app.modules.deployments import integrations

    if old_subdomain and app.cloudflare_record_id:
        await integrations.cloudflare_delete_record(record_id=app.cloudflare_record_id)
        app.cloudflare_record_id = None
        app.tunnel_status = "removed"
    if not new_subdomain:
        return
    hostname = f"{new_subdomain}.{settings.DEPLOY_SUBDOMAIN_DOMAIN}"
    cf = await integrations.cloudflare_create_record(
        hostname=hostname, target=f"{app.slug}.tunnel"
    )
    app.cloudflare_record_id = cf.external_id
    app.tunnel_status = "active" if cf.ok else "failed"
    if cf.ok:
        app.app_url = f"https://{hostname}"


@router.post("/apps/{app_id}/tunnel")
async def refresh_app_tunnel(
    app_id: UUID, db: AsyncSession = Depends(get_db)
):
    """Buat/segarkan record DNS tunnel untuk aplikasi (subdomain → tunnel)."""
    app = await db.get(ExternalApplication, app_id)
    if not app:
        raise HTTPException(status_code=404, detail="Aplikasi tidak ditemukan")
    if not app.subdomain:
        raise HTTPException(
            status_code=400, detail="Subdomain aplikasi belum diisi"
        )
    await _move_tunnel_record(app, None, app.subdomain)
    await db.commit()
    await db.refresh(app)
    return app


@router.get("/apps")
async def list_all_apps(db: AsyncSession = Depends(get_db)):
    query = (
        select(ExternalApplication)
        .options(selectinload(ExternalApplication.allowed_roles).selectinload(ApplicationAllowedRole.role))
        .order_by(ExternalApplication.display_order.asc())
    )
    res = await db.execute(query)
    return res.scalars().all()

@router.put("/apps/{app_id}")
async def update_app(app_id: UUID, payload: AppUpdate, db: AsyncSession = Depends(get_db)):
    app = await db.get(ExternalApplication, app_id)
    if not app:
        raise HTTPException(status_code=404, detail="Aplikasi tidak ditemukan")

    data = payload.model_dump(exclude_unset=True)
    old_subdomain = app.subdomain
    new_subdomain = data.get("subdomain", old_subdomain)

    if data.get("slug") and data["slug"] != app.slug:
        exists = await db.execute(
            select(ExternalApplication).where(
                ExternalApplication.slug == data["slug"],
                ExternalApplication.id != app.id,
            )
        )
        if exists.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Slug aplikasi sudah terdaftar")
    if new_subdomain and new_subdomain != old_subdomain:
        taken = await db.execute(
            select(ExternalApplication).where(
                ExternalApplication.subdomain == new_subdomain,
                ExternalApplication.id != app.id,
            )
        )
        if taken.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Subdomain sudah dipakai aplikasi lain")

    for key, value in data.items():
        setattr(app, key, value)

    # Host + port lokal dipakai untuk Cloudflare Tunnel dan health check.
    if app.host and app.port and not app.health_url:
        app.health_url = f"http://{app.host}:{app.port}"
    if new_subdomain and not app.app_url:
        app.app_url = f"https://{new_subdomain}.{settings.DEPLOY_SUBDOMAIN_DOMAIN}"

    # Subdomain berubah → record DNS lama dihapus, yang baru dibuat.
    if new_subdomain != old_subdomain:
        await _move_tunnel_record(app, old_subdomain, new_subdomain)

    await db.commit()
    await db.refresh(app)
    return app

@router.delete("/apps/{app_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_app(app_id: UUID, db: AsyncSession = Depends(get_db)):
    app = await db.get(ExternalApplication, app_id)
    if not app:
        raise HTTPException(status_code=404, detail="Aplikasi tidak ditemukan")
    
    await db.delete(app)
    await db.commit()

# ==================== 3. INTEGRASI ROLE & APP ====================

@router.put("/apps/{app_id}/roles")
async def sync_app_roles(
    app_id: UUID,
    payload: AssignRolesToAppRequest,
    db: AsyncSession = Depends(get_db)
):
    app = await db.get(ExternalApplication, app_id)
    if not app:
        raise HTTPException(status_code=404, detail="Aplikasi tidak ditemukan")
    
    # 1. Hapus asosiasi role lama pada aplikasi ini
    await db.execute(
        delete(ApplicationAllowedRole).where(ApplicationAllowedRole.application_id == app_id)
    )
    
    # 2. Pasang asosiasi role baru
    for role_id in payload.role_ids:
        mapping = ApplicationAllowedRole(
            application_id=app_id,
            role_id=role_id
        )
        db.add(mapping)
        
    await db.commit()
    return {"message": "Daftar role yang diizinkan untuk aplikasi berhasil diperbarui"}


# ==================== 4. SETTINGS (KONFIGURASI LIVE) ====================
#
# Tabel `settings` menyimpan key-value konfigurasi runtime (nama situs,
# SMTP, feature flag) yang dapat diubah dari UI admin. Endpoint di bawah
# diproteksi Keycloak — hanya SysAdmin yang boleh list/create/update/delete.
# Endpoint publik `GET /api/settings/public` (di bawah router terpisah)
# mengembalikan subset non-secret untuk kebutuhan FE bootstrap.


def _mask_if_secret(setting: Setting) -> SettingOut:
    """Konversi ORM → Pydantic. Untuk field secret, jangan kirim nilai asli."""
    return SettingOut(
        id=setting.id,
        key=setting.key,
        # Mask: tampilkan placeholder supaya admin tahu entry ada & ter-set,
        # tanpa bocor nilai. Untuk lihat/edit, UI meminta reveal terpisah.
        value=("••••••••" if setting.is_secret else setting.value),
        is_secret=setting.is_secret,
        type=setting.type,
        group=setting.group_,
        description=setting.description,
        created_at=setting.created_at,
        updated_at=setting.updated_at,
    )


def _validate_type_or_400(type_: str | None) -> None:
    if type_ is not None and type_ not in SETTING_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"type harus salah satu dari {list(SETTING_TYPES)}, dapat {type_!r}",
        )


@router.get("/settings", response_model=list[SettingOut])
async def list_settings(db: AsyncSession = Depends(get_db)):
    service = SettingsService(db)
    items = await service.list_all()
    return [_mask_if_secret(s) for s in items]


@router.post("/settings", response_model=SettingOut, status_code=status.HTTP_201_CREATED)
async def create_setting(
    payload: SettingCreate,
    db: AsyncSession = Depends(get_db),
):
    service = SettingsService(db)

    # Cek duplikat key sebelum INSERT untuk pesan error yang jelas.
    existing = await service.get_by_key(payload.key)
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail=f"Setting dengan key {payload.key!r} sudah ada",
        )
    _validate_type_or_400(payload.type)

    try:
        setting = await service.create(
            key=payload.key,
            value=payload.value,
            is_secret=payload.is_secret,
            type_=payload.type,
            group=payload.group,
            description=payload.description,
        )
    except SettingsValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        # IntegrityError sudah di-cover di atas; catch-all untuk logging.
        logger.exception("create_setting(%s) gagal", payload.key)
        raise HTTPException(status_code=500, detail=str(exc))
    return _mask_if_secret(setting)


@router.get("/settings/{setting_id}", response_model=SettingOut)
async def get_setting(setting_id: UUID, db: AsyncSession = Depends(get_db)):
    service = SettingsService(db)
    setting = await service.get_by_id(setting_id)
    if not setting:
        raise HTTPException(status_code=404, detail="Setting tidak ditemukan")
    return _mask_if_secret(setting)


@router.put("/settings/{setting_id}", response_model=SettingOut)
async def update_setting(
    setting_id: UUID,
    payload: SettingUpdate,
    db: AsyncSession = Depends(get_db),
):
    service = SettingsService(db)
    setting = await service.get_by_id(setting_id)
    if not setting:
        raise HTTPException(status_code=404, detail="Setting tidak ditemukan")
    _validate_type_or_400(payload.type)

    try:
        updated = await service.update(
            setting,
            value=payload.value,
            type_=payload.type,
            group=payload.group,
            description=payload.description,
            is_secret=payload.is_secret,
        )
    except SettingsValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _mask_if_secret(updated)


@router.put("/settings/by-key/{key}", response_model=SettingOut)
async def upsert_setting_by_key(
    key: str,
    payload: SettingUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Upsert by key. FE pakai ini untuk form "simpan" yang mengirim
    banyak nilai sekaligus, tanpa peduli entry sudah ada atau belum."""
    _validate_type_or_400(payload.type)
    service = SettingsService(db)
    try:
        updated = await service.upsert_by_key(
            key=key,
            value=payload.value,
            type_=payload.type,
            group=payload.group,
            description=payload.description,
            is_secret=payload.is_secret,
        )
    except SettingsValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _mask_if_secret(updated)


@router.delete("/settings/{setting_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_setting(setting_id: UUID, db: AsyncSession = Depends(get_db)):
    service = SettingsService(db)
    setting = await service.get_by_id(setting_id)
    if not setting:
        raise HTTPException(status_code=404, detail="Setting tidak ditemukan")
    await service.delete(setting)
    return None


# ==================== 5. SETTINGS PUBLIK (untuk FE bootstrap) ===========
#
# Endpoint ini TIDAK diproteksi — boleh diakses tanpa auth karena
# hanya mengembalikan setting non-secret. Pakai untuk kebutuhan FE
# (mis. site name, theme). Secret sama sekali tidak dikembalikan di sini.


public_router = APIRouter(tags=["Settings (public)"])


@public_router.get("/public")
async def list_public_settings(
    db: AsyncSession = Depends(get_db),
    keys: str | None = Query(
        default=None,
        description=(
            "Filter key spesifik, pisahkan dengan koma. "
            "Mis. ?keys=site.name,site.tagline. "
            "Tanpa param: kembalikan semua setting non-secret."
        ),
    ),
):
    service = SettingsService(db)
    items = await service.list_all()
    out: dict[str, object] = {}
    wanted: set[str] | None = None
    if keys:
        wanted = {k.strip() for k in keys.split(",") if k.strip()}
    for s in items:
        if s.is_secret:
            continue
        if wanted is not None and s.key not in wanted:
            continue
        out[s.key] = s.value
    return out