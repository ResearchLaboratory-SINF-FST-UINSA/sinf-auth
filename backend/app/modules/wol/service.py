import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.users.models import User
from app.modules.wol.client import WolAgentError, send_check, send_shutdown, send_wake
from app.modules.wol.credentials import decrypt_secret, encrypt_secret
from app.modules.wol.models import WolDevice, WolDeviceAssignment, WolSetting
from app.modules.wol.schemas import DeviceCreate, DeviceUpdate

# Baris tunggal untuk seluruh pengaturan modul WOL.
SETTINGS_ID = 1


# ======================================================================
# Device & visibilitas
# ======================================================================

async def list_devices(db: AsyncSession, only_active: bool = False) -> list[WolDevice]:
    stmt = select(WolDevice).order_by(WolDevice.name)
    if only_active:
        stmt = stmt.where(WolDevice.is_active.is_(True))
    return list((await db.execute(stmt)).scalars().all())


async def list_visible_devices(
    db: AsyncSession,
    user_id: uuid.UUID | None,
    is_admin: bool,
    only_active: bool = False,
) -> list[WolDevice]:
    """Perangkat yang boleh dilihat caller.

    Admin melihat semuanya. User biasa melihat:
      - perangkat miliknya sendiri,
      - perangkat yang di-assign ke dia,
      - perangkat milik admin yang belum di-assign ke siapa pun (bersama).
    """
    stmt = select(WolDevice).order_by(WolDevice.name)
    if only_active:
        stmt = stmt.where(WolDevice.is_active.is_(True))
    if not is_admin and user_id is not None:
        assigned = select(WolDeviceAssignment.device_id).where(
            WolDeviceAssignment.user_id == user_id
        )
        shared = select(WolDevice.id).where(
            WolDevice.owner_id.is_(None),
            ~WolDevice.id.in_(select(WolDeviceAssignment.device_id)),
        )
        stmt = stmt.where(
            or_(
                WolDevice.owner_id == user_id,
                WolDevice.id.in_(assigned),
                WolDevice.id.in_(shared),
            )
        )
    return list((await db.execute(stmt)).scalars().all())


async def serialize_devices(
    db: AsyncSession, devices: list[WolDevice], caller_id: uuid.UUID | None = None
) -> list[dict]:
    """Serialisasi perangkat lengkap dengan info pemilik & assignment."""
    if not devices:
        return []

    owner_ids = {d.owner_id for d in devices if d.owner_id}
    owners: dict[uuid.UUID, str] = {}
    if owner_ids:
        rows = (
            await db.execute(select(User).where(User.id.in_(owner_ids)))
        ).scalars().all()
        owners = {u.id: u.username for u in rows}

    rows = (
        await db.execute(
            select(WolDeviceAssignment).where(
                WolDeviceAssignment.device_id.in_([d.id for d in devices])
            )
        )
    ).scalars().all()
    by_device: dict[int, list[str]] = {}
    for assignment in rows:
        by_device.setdefault(assignment.device_id, []).append(str(assignment.user_id))

    out = []
    for device in devices:
        out.append(
            {
                "id": device.id,
                "name": device.name,
                "mac_address": device.mac_address,
                "description": device.description,
                "ip_address": device.ip_address,
                "is_active": device.is_active,
                "boot_timeout_seconds": device.boot_timeout_seconds or 180,
                "last_woken_at": device.last_woken_at,
                "last_shutdown_at": device.last_shutdown_at,
                "created_at": device.created_at,
                "owner_id": str(device.owner_id) if device.owner_id else None,
                "owner_username": owners.get(device.owner_id) if device.owner_id else None,
                "is_owner": bool(caller_id and device.owner_id == caller_id),
                "assigned_user_ids": by_device.get(device.id, []),
                "shutdown_type": device.shutdown_type,
                "shutdown_username": device.shutdown_username,
                "shutdown_target": device.shutdown_target,
                "shutdown_password_set": bool(device.shutdown_password),
            }
        )
    return out


async def get_device(db: AsyncSession, device_id: int) -> WolDevice:
    device = await db.get(WolDevice, device_id)
    if not device:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="perangkat tidak ditemukan",
        )
    return device


async def get_visible_device(
    db: AsyncSession,
    device_id: int,
    user_id: uuid.UUID | None,
    is_admin: bool,
) -> WolDevice:
    """Ambil perangkat yang ada di daftar_visible_devices caller."""
    visible = await list_visible_devices(db, user_id, is_admin)
    for device in visible:
        if device.id == device_id:
            return device
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="perangkat tidak ditemukan",
    )


async def get_active_device(db: AsyncSession, device_id: int) -> WolDevice:
    device = await get_device(db, device_id)
    if not device.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="perangkat tidak ditemukan",
        )
    return device


async def create_device(
    db: AsyncSession, payload: DeviceCreate, owner_id: uuid.UUID | None = None
) -> WolDevice:
    existing = await db.execute(
        select(WolDevice).where(WolDevice.mac_address == payload.mac_address)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"MAC address {payload.mac_address} sudah terdaftar",
        )

    device = WolDevice(
        name=payload.name,
        mac_address=payload.mac_address,
        description=payload.description,
        ip_address=payload.ip_address,
        owner_id=owner_id,
        shutdown_type=payload.shutdown_type,
        shutdown_username=payload.shutdown_username,
        shutdown_password=encrypt_secret(payload.shutdown_password),
        shutdown_target=payload.shutdown_target,
        boot_timeout_seconds=payload.boot_timeout_seconds or 180,
        is_active=True,
    )
    db.add(device)
    await db.commit()
    await db.refresh(device)
    return device


async def update_device(
    db: AsyncSession, device_id: int, payload: DeviceUpdate
) -> WolDevice:
    device = await get_device(db, device_id)

    # `exclude_unset` supaya field yang tidak dikirim tidak tersentuh, tapi
    # field yang dikirim eksplisit `null` tetap bisa dikosongkan (mis. deskripsi).
    data = payload.model_dump(exclude_unset=True)
    if "shutdown_password" in data:
        # Password disimpan terenkripsi; string kosong berarti dikosongkan.
        data["shutdown_password"] = encrypt_secret(data["shutdown_password"])
    for field, value in data.items():
        setattr(device, field, value)

    await db.commit()
    await db.refresh(device)
    return device


async def delete_device(db: AsyncSession, device_id: int) -> None:
    device = await get_device(db, device_id)
    await db.delete(device)
    await db.commit()


# ======================================================================
# Assignment (perangkat dibagikan ke user)
# ======================================================================

async def list_assignments(db: AsyncSession, device_id: int) -> list[dict]:
    """User yang.device ini di-assign ke."""
    rows = (
        await db.execute(
            select(WolDeviceAssignment, User)
            .join(User, User.id == WolDeviceAssignment.user_id)
            .where(WolDeviceAssignment.device_id == device_id)
            .order_by(User.full_name)
        )
    ).all()
    return [
        {
            "user_id": str(user.id),
            "username": user.username,
            "full_name": user.full_name,
            "email": user.email,
        }
        for _assignment, user in rows
    ]


async def set_assignments(
    db: AsyncSession, device_id: int, user_ids: list[uuid.UUID]
) -> list[dict]:
    """Ganti daftar user yang boleh melihat perangkat ini."""
    await get_device(db, device_id)

    existing = (
        await db.execute(
            select(WolDeviceAssignment).where(
                WolDeviceAssignment.device_id == device_id
            )
        )
    ).scalars().all()
    for assignment in existing:
        await db.delete(assignment)
    await db.flush()

    for user_id in dict.fromkeys(user_ids):
        db.add(WolDeviceAssignment(device_id=device_id, user_id=user_id))

    await db.commit()
    return await list_assignments(db, device_id)


async def list_assignable_users(db: AsyncSession, term: str = "") -> list[dict]:
    """Daftar user yang bisa dipilih untuk assignment."""
    stmt = select(User).order_by(User.full_name).limit(100)
    if term.strip():
        pattern = f"%{term.strip()}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(pattern),
                User.full_name.ilike(pattern),
                User.email.ilike(pattern),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "user_id": str(u.id),
            "username": u.username,
            "full_name": u.full_name,
            "email": u.email,
        }
        for u in rows
    ]


# ======================================================================
# Wake & status
# ======================================================================

async def wake_device(db: AsyncSession, device_id: int) -> dict:
    device = await get_active_device(db, device_id)
    try:
        result = await send_wake(device.mac_address)
    except WolAgentError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))

    device.last_woken_at = datetime.now(timezone.utc)
    await db.commit()
    return {
        "device": {"id": device.id, "name": device.name, "mac_address": device.mac_address},
        "woken_at": device.last_woken_at,
        "agent": result,
    }


async def get_settings(db: AsyncSession) -> WolSetting:
    setting = await db.get(WolSetting, SETTINGS_ID)
    if not setting:
        setting = WolSetting(id=SETTINGS_ID, auto_ping_enabled=True, poll_interval_seconds=5)
        db.add(setting)
        await db.commit()
        await db.refresh(setting)
    return setting


async def update_settings(
    db: AsyncSession,
    auto_ping_enabled: bool | None = None,
    poll_interval_seconds: int | None = None,
) -> WolSetting:
    setting = await get_settings(db)

    if auto_ping_enabled is not None:
        setting.auto_ping_enabled = auto_ping_enabled
    if poll_interval_seconds is not None:
        setting.poll_interval_seconds = poll_interval_seconds

    await db.commit()
    await db.refresh(setting)
    return setting


async def check_device_status(db: AsyncSession, device: WolDevice) -> dict:
    """Cek status hidup satu perangkat lewat WOL agent."""
    try:
        results = await send_check(
            [{"mac": device.mac_address, "ip": device.ip_address}]
        )
    except WolAgentError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))

    result = results[0] if results else {}
    return _status_row(device, result)


async def check_devices_status(db: AsyncSession, devices: list[WolDevice]) -> list[dict]:
    """Cek status beberapa perangkat dalam satu panggilan ke agent."""
    if not devices:
        return []

    try:
        results = await send_check(
            [{"mac": d.mac_address, "ip": d.ip_address} for d in devices]
        )
    except WolAgentError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))

    # Agent mengembalikan hasil dalam urutan request.
    rows = []
    for device, result in zip(devices, results):
        rows.append(_status_row(device, result))
    return rows


def _status_row(device: WolDevice, result: dict) -> dict:
    return {
        "device_id": device.id,
        "mac_address": device.mac_address,
        "ip_address": result.get("ip") or device.ip_address,
        "awake": bool(result.get("awake")),
        "port": result.get("port"),
        "latency_ms": result.get("latency_ms"),
        "error": result.get("error"),
        "checked_at": datetime.now(timezone.utc),
    }


# ======================================================================
# Remote shutdown
# ======================================================================

async def shutdown_device(db: AsyncSession, device_id: int) -> dict:
    """Matikan mesin remote sesuai platform yang dikonfigurasi di device."""
    device = await get_active_device(db, device_id)

    if not device.shutdown_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="shutdown belum dikonfigurasi untuk perangkat ini",
        )

    password = decrypt_secret(device.shutdown_password)
    try:
        result = await send_shutdown(
            platform=device.shutdown_type,
            ip=device.ip_address or "",
            mac=device.mac_address,
            username=device.shutdown_username,
            password=password,
            target=device.shutdown_target,
        )
    except WolAgentError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e))

    device.last_shutdown_at = datetime.now(timezone.utc)
    await db.commit()

    return {
        "device": {"id": device.id, "name": device.name},
        "platform": device.shutdown_type,
        "result": result,
        "shutdown_at": device.last_shutdown_at,
    }
