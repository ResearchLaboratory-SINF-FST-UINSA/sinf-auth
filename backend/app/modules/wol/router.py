from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_current_user, get_db
from app.modules.users.models import User
from app.modules.wol import service
from app.modules.wol.dependencies import caller_admin, get_caller_user
from app.modules.wol.schemas import (
    DeviceCreate,
    DeviceOut,
    WolSettingsOut,
    WolStatusOut,
)

router = APIRouter()


@router.get("/devices", response_model=list[DeviceOut])
async def list_devices(
    current_user: dict = Depends(get_current_user),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Perangkat yang boleh dilihat caller: miliknya, yang di-assign ke dia,
    dan perangkat bersama dari admin."""
    devices = await service.list_visible_devices(
        db, caller.id, is_admin=caller_admin(current_user), only_active=True
    )
    return await service.serialize_devices(db, devices, caller_id=caller.id)


@router.post("/devices", response_model=DeviceOut, status_code=status.HTTP_201_CREATED)
async def create_device(
    payload: DeviceCreate,
    current_user: dict = Depends(get_current_user),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Daftarkan perangkat milik sendiri. Privat secara default — admin tetap
    bisa melihat dan mengelolanya."""
    device = await service.create_device(db, payload, owner_id=caller.id)
    return (await service.serialize_devices(db, [device], caller_id=caller.id))[0]


@router.post("/devices/{device_id}/wake")
async def wake(
    device_id: int,
    current_user: dict = Depends(get_current_user),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Kirim magic packet ke perangkat via WOL agent."""
    await service.get_visible_device(
        db, device_id, caller.id, is_admin=caller_admin(current_user)
    )
    return await service.wake_device(db, device_id)


@router.get("/devices/{device_id}/status", response_model=WolStatusOut)
async def device_status(
    device_id: int,
    current_user: dict = Depends(get_current_user),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Cek manual apakah perangkat benar-benar hidup (dipakai tombol "Cek")."""
    device = await service.get_visible_device(
        db, device_id, caller.id, is_admin=caller_admin(current_user)
    )
    return await service.check_device_status(db, device)


@router.get("/status", response_model=list[WolStatusOut])
async def status_batch(
    ids: str = Query(default="", description="ID perangkat dipisah koma"),
    current_user: dict = Depends(get_current_user),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Cek status banyak perangkat sekaligus — dipakai polling periodik."""
    wanted = {int(part) for part in ids.split(",") if part.strip().isdigit()}
    if not wanted:
        return []

    devices = await service.list_visible_devices(
        db, caller.id, is_admin=caller_admin(current_user), only_active=True
    )
    devices = [d for d in devices if d.id in wanted]
    return await service.check_devices_status(db, devices)


@router.get("/settings", response_model=WolSettingsOut)
async def get_settings(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Pengaturan polling status (interval & auto ping) — dibaca semua user."""
    return await service.get_settings(db)
