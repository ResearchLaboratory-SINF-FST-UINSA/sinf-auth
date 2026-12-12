"""Router admin untuk Remote Gateway (prefix `/api/admin/gateways`).

Yang boleh dilakukan admin:

- Melihat **semua** gateway milik semua user (metadata + info owner).
- Membuka sesi lewat broker — **tanpa** perlu tahu kredensial.
- Mereset kredensial (rotasi secret acak). Nilai baru tidak pernah
  dikembalikan ke admin; owner mengambilnya sendiri lewat `/reveal`.
- Mencabut sesi aktif dan share yang bermasalah.

Yang TIDAK ada di sini: endpoint reveal secret. Admin tidak punya jalur
apa pun untuk membaca kredensial gateway orang lain.
"""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_db
from app.modules.gateways.dependencies import get_caller_user, require_sysadmin
from app.modules.gateways.models import GATEWAY_TYPES
from app.modules.gateways.schemas import (
    GatewayAuditLogOut,
    GatewayOut,
    GatewayResetResult,
    GatewaySessionOut,
    GatewayShareOut,
)
from app.modules.gateways.service import GatewayError, GatewayService, session_url
from app.modules.users.models import User

router = APIRouter(
    prefix="/api/admin/gateways",
    tags=["Admin Gateways"],
    dependencies=[Depends(require_sysadmin)],
)


def _owner_info(gateway) -> dict | None:
    owner = gateway.owner
    if not owner:
        return None
    return {
        "id": owner.id,
        "username": owner.username,
        "full_name": owner.full_name,
        "email": owner.email,
    }


def _to_out(gateway) -> GatewayOut:
    return GatewayOut(
        id=gateway.id,
        name=gateway.name,
        gateway_type=gateway.gateway_type,
        subtype=gateway.subtype,
        description=gateway.description,
        host=gateway.host,
        port=gateway.port,
        login_username=gateway.login_username,
        credential_type=gateway.credential_type,
        has_credential=bool(gateway.credential_secret),
        credential_version=gateway.credential_version or 1,
        credential_updated_at=gateway.credential_updated_at,
        credential_reset_at=gateway.credential_reset_at,
        connection_uri=gateway.connection_uri,
        meta=gateway.meta,
        status=gateway.status,
        is_active=gateway.is_active,
        created_at=gateway.created_at,
        updated_at=gateway.updated_at,
        owner_id=gateway.owner_id,
        owner=_owner_info(gateway),
        is_owner=False,
        shared_permission=None,
    )


@router.get("", response_model=list[GatewayOut])
async def list_all_gateways(
    gateway_type: str | None = Query(default=None),
    owner: str | None = Query(default=None, description="Filter username owner"),
    q: str | None = Query(default=None, description="Cari nama/host/deskripsi"),
    db: AsyncSession = Depends(get_db),
):
    """Semua gateway dari semua user. Metadata saja — tanpa secret."""
    if gateway_type and gateway_type not in GATEWAY_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"gateway_type harus salah satu dari {list(GATEWAY_TYPES)}",
        )
    service = GatewayService(db)
    items = await service.list_all(
        gateway_type=gateway_type, owner_username=owner, query=q
    )
    return [_to_out(g) for g in items]


@router.get("/{gateway_id}", response_model=GatewayOut)
async def get_gateway(
    gateway_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    return _to_out(gateway)


@router.post("/{gateway_id}/reset-credential", response_model=GatewayResetResult)
async def reset_credential(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Reset kredensial gateway milik user lain.

    Secret lama langsung mati, sesi aktif dicabut, dan secret baru dibuat
    acak. Nilai baru TIDAK dikembalikan ke admin — owner mengambilnya
    sendiri lewat halaman gateway (endpoint reveal, owner saja).
    """
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    await service.rotate_credential(gateway, caller.id, reset_by_admin=True)
    return GatewayResetResult(
        id=gateway.id,
        credential_version=gateway.credential_version,
        credential_updated_at=gateway.credential_updated_at,
        credential_reset_at=gateway.credential_reset_at,
        message=(
            "Kredensial di-reset. Secret lama tidak berlaku lagi; "
            "pemilik gateway mengambil secret baru di halamannya."
        ),
    )


@router.post("/{gateway_id}/revoke-sessions", response_model=GatewayResetResult)
async def revoke_sessions(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Cabut seluruh sesi aktif gateway tanpa mengganti kredensial."""
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    version = await service.revoke_sessions(gateway, caller.id)
    return GatewayResetResult(
        id=gateway.id,
        credential_version=version,
        credential_updated_at=gateway.credential_updated_at,
        credential_reset_at=gateway.credential_reset_at,
        message="Semua sesi aktif gateway dicabut.",
    )


@router.post("/{gateway_id}/session", response_model=GatewaySessionOut)
async def create_admin_session(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Buka sesi gateway milik user lain tanpa mengetahui kredensialnya.

    Secret tetap dipegang backend dan hanya diserahkan ke service proxy
    lewat tukar-token internal.
    """
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    token, expires_at, _hard_expires_at = await service.issue_session(gateway, caller.id)
    return GatewaySessionOut(
        gateway_id=gateway.id,
        token=token,
        expires_at=expires_at,
        session_url=session_url(token),
    )


@router.get("/{gateway_id}/shares", response_model=list[GatewayShareOut])
async def list_admin_shares(
    gateway_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    shares = await service.list_shares(gateway)
    return [
        GatewayShareOut(
            id=s.id,
            gateway_id=s.gateway_id,
            permission=s.permission,
            created_at=s.created_at,
            shared_with={
                "id": s.shared_with.id,
                "username": s.shared_with.username,
                "full_name": s.shared_with.full_name,
                "email": s.shared_with.email,
            },
        )
        for s in shares
        if s.shared_with
    ]


@router.delete("/{gateway_id}/share/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_unshare(
    gateway_id: UUID,
    share_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Admin mencabut share yang bermasalah (dicatat di audit log)."""
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    try:
        await service.remove_share(gateway, share_id, caller.id)
    except GatewayError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return None


@router.get("/{gateway_id}/audit", response_model=list[GatewayAuditLogOut])
async def list_admin_audit(
    gateway_id: UUID,
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    return await service.list_audit(gateway.id, limit=limit)
