import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_db
from app.common.roles import require_sysadmin
from app.modules.wol import service
from app.modules.wol.schemas import (
    DeviceCreate,
    DeviceOut,
    DeviceUpdate,
    WolAssignmentUpdate,
    WolSettingsOut,
    WolSettingsUpdate,
    WolUserOut,
)

router = APIRouter(tags=["Admin WOL"])


@router.get("/devices", response_model=list[DeviceOut])
async def list_all_devices(
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """Semua perangkat — termasuk perangkat privat milik user."""
    devices = await service.list_devices(db, only_active=False)
    return await service.serialize_devices(db, devices)


@router.post("/devices", response_model=DeviceOut, status_code=status.HTTP_201_CREATED)
async def create_device(
    payload: DeviceCreate,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """Daftarkan perangkat lab. Tanpa owner = perangkat bersama untuk semua user."""
    device = await service.create_device(db, payload)
    return (await service.serialize_devices(db, [device]))[0]


@router.put("/devices/{device_id}", response_model=DeviceOut)
async def update_device(
    device_id: int,
    payload: DeviceUpdate,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    device = await service.update_device(db, device_id, payload)
    return (await service.serialize_devices(db, [device]))[0]


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_device(
    device_id: int,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    await service.delete_device(db, device_id)


@router.get("/devices/{device_id}/assignments", response_model=list[WolUserOut])
async def list_assignments(
    device_id: int,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """User yang perangkat ini di-assign ke."""
    return await service.list_assignments(db, device_id)


@router.put("/devices/{device_id}/assignments", response_model=list[WolUserOut])
async def set_assignments(
    device_id: int,
    payload: WolAssignmentUpdate,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """Ganti daftar user yang boleh melihat perangkat ini."""
    user_ids = []
    for raw in payload.user_ids:
        try:
            user_ids.append(uuid.UUID(str(raw)))
        except ValueError:
            continue
    return await service.set_assignments(db, device_id, user_ids)


@router.post("/devices/{device_id}/shutdown")
async def shutdown_device(
    device_id: int,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """Matikan mesin remote (Windows/Linux/Proxmox) memakai kredensial device."""
    return await service.shutdown_device(db, device_id)


@router.get("/users", response_model=list[WolUserOut])
async def list_users(
    q: str = Query(default="", max_length=100),
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """Daftar user yang bisa dipilih untuk assignment."""
    return await service.list_assignable_users(db, q)


@router.get("/settings", response_model=WolSettingsOut)
async def get_settings(
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    return await service.get_settings(db)


@router.put("/settings", response_model=WolSettingsOut)
async def update_settings(
    payload: WolSettingsUpdate,
    current_user: dict = Depends(require_sysadmin),
    db: AsyncSession = Depends(get_db),
):
    """Atur auto ping dan interval polling status."""
    return await service.update_settings(
        db,
        auto_ping_enabled=payload.auto_ping_enabled,
        poll_interval_seconds=payload.poll_interval_seconds,
    )
