"""Router user untuk Remote Gateway (prefix `/api/gateways`).

Aturan akses (authoritative di server):

- **Owner** — create/edit/delete/reveal/rotate/share/unshare.
- **Penerima share** (`use`) — lihat metadata + buka sesi broker.
- **Admin** — memakai endpoint `/api/admin/gateways/*`; TIDAK punya
  endpoint reveal di sini, jadi admin tidak bisa membaca secret.
"""
from __future__ import annotations

import time
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_db
from app.core import crypto
from app.modules.gateways.dependencies import get_caller_user
from app.modules.gateways.models import GATEWAY_TYPES
from app.modules.gateways.schemas import (
    CredentialRevealOut,
    GatewayAuditLogOut,
    GatewayCreate,
    GatewayCreatedOut,
    GatewayOut,
    GatewayOwnerInfo,
    GatewaySessionOut,
    GatewayShareCreate,
    GatewayShareOut,
    GatewayUpdate,
    SessionExchangeOut,
    SessionExchangeRequest,
    SessionRefreshOut,
    SessionCloseOut,
)
from app.modules.gateways.service import (
    GatewayError,
    GatewayForbidden,
    GatewayNotFound,
    GatewayService,
    session_url,
)
from app.modules.users.models import User

router = APIRouter(prefix="/api/gateways", tags=["Gateways"])


# ======================================================================
# HELPERS
# ======================================================================


def _owner_info(gateway) -> GatewayOwnerInfo | None:
    owner = gateway.owner
    if not owner:
        return None
    return GatewayOwnerInfo(
        id=owner.id,
        username=owner.username,
        full_name=owner.full_name,
        email=owner.email,
    )


def _to_out(gateway, *, is_owner: bool, shared_permission: str | None) -> GatewayOut:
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
        is_owner=is_owner,
        shared_permission=shared_permission,
    )


async def _load_or_404(service: GatewayService, gateway_id: UUID):
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Gateway tidak ditemukan",
        )
    return gateway


def _require_owner(gateway, caller: User) -> None:
    if gateway.owner_id != caller.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemilik gateway yang boleh melakukan aksi ini",
        )


# ======================================================================
# 1. LIST & DETAIL
# ======================================================================


@router.get("", response_model=list[GatewayOut])
async def list_gateways(
    scope: str = Query(default="mine", pattern="^(mine|shared)$"),
    gateway_type: str | None = Query(default=None),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Daftar gateway milik caller (`mine`) atau yang dibagikan ke caller
    (`shared`)."""
    if gateway_type and gateway_type not in GATEWAY_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"gateway_type harus salah satu dari {list(GATEWAY_TYPES)}",
        )
    service = GatewayService(db)
    if scope == "shared":
        items = await service.list_shared_with(caller, gateway_type=gateway_type)
        permission = "use"
    else:
        items = await service.list_for_owner(caller, gateway_type=gateway_type)
        permission = None
    return [
        _to_out(g, is_owner=(g.owner_id == caller.id), shared_permission=permission)
        for g in items
    ]


@router.get("/{gateway_id}", response_model=GatewayOut)
async def get_gateway(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Detail gateway. Boleh diakses owner maupun penerima share."""
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    is_owner = gateway.owner_id == caller.id
    permission = None
    if not is_owner:
        permission = await service.get_share_permission(gateway.id, caller.id)
        if not permission:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Anda tidak punya akses ke gateway ini",
            )
    return _to_out(gateway, is_owner=is_owner, shared_permission=permission)


# ======================================================================
# 2. CRUD (owner)
# ======================================================================


@router.post("", response_model=GatewayCreatedOut, status_code=status.HTTP_201_CREATED)
async def create_gateway(
    payload: GatewayCreate,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Buat gateway baru milik caller."""
    service = GatewayService(db)
    gateway, generated = await service.create(caller, payload)
    out = _to_out(gateway, is_owner=True, shared_permission=None)
    return GatewayCreatedOut(
        **out.model_dump(),
        generated_credential=generated,
    )


@router.put("/{gateway_id}", response_model=GatewayOut)
async def update_gateway(
    gateway_id: UUID,
    payload: GatewayUpdate,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    updated = await service.update(gateway, payload)
    return _to_out(updated, is_owner=True, shared_permission=None)


@router.delete("/{gateway_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_gateway(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    await service.delete(gateway, caller.id)
    return None


# ======================================================================
# 3. KREDENSIAL (owner saja)
# ======================================================================


@router.post("/{gateway_id}/reveal", response_model=CredentialRevealOut)
async def reveal_credential(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Tampilkan secret gateway. HANYA owner — admin tidak punya jalur ini."""
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    secret = await service.reveal(gateway, caller.id)
    if secret is None:
        raise HTTPException(
            status_code=404,
            detail="Tidak ada kredensial tersimpan untuk gateway ini",
        )
    return CredentialRevealOut(
        id=gateway.id,
        credential_type=gateway.credential_type,
        secret=secret,
        revealed_at=int(time.time()),
    )


@router.post("/{gateway_id}/rotate-credential", response_model=GatewayOut)
async def rotate_credential(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Ganti secret dengan nilai acak baru. Sesi lama otomatis invalid."""
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    await service.rotate_credential(gateway, caller.id)
    return _to_out(gateway, is_owner=True, shared_permission=None)


# ======================================================================
# 4. SHARE (owner saja)
# ======================================================================


@router.get("/{gateway_id}/shares", response_model=list[GatewayShareOut])
async def list_shares(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    shares = await service.list_shares(gateway)
    return [
        GatewayShareOut(
            id=s.id,
            gateway_id=s.gateway_id,
            permission=s.permission,
            created_at=s.created_at,
            shared_with=GatewayOwnerInfo(
                id=s.shared_with.id,
                username=s.shared_with.username,
                full_name=s.shared_with.full_name,
                email=s.shared_with.email,
            ),
        )
        for s in shares
        if s.shared_with
    ]


@router.post(
    "/{gateway_id}/share",
    response_model=GatewayShareOut,
    status_code=status.HTTP_201_CREATED,
)
async def share_gateway(
    gateway_id: UUID,
    payload: GatewayShareCreate,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Bagikan gateway ke user lain berdasarkan username."""
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    try:
        share = await service.add_share(
            gateway, caller, payload.username, payload.permission
        )
    except GatewayError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    # Reload recipients supaya `shared_with` terisi.
    shares = await service.list_shares(gateway)
    created = next((s for s in shares if s.id == share.id), share)
    return GatewayShareOut(
        id=created.id,
        gateway_id=created.gateway_id,
        permission=created.permission,
        created_at=created.created_at,
        shared_with=GatewayOwnerInfo(
            id=created.shared_with.id,
            username=created.shared_with.username,
            full_name=created.shared_with.full_name,
            email=created.shared_with.email,
        ),
    )


@router.delete("/{gateway_id}/share/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unshare_gateway(
    gateway_id: UUID,
    share_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    try:
        await service.remove_share(gateway, share_id, caller.id)
    except GatewayNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return None


# ======================================================================
# 5. AUDIT (owner saja)
# ======================================================================


@router.get("/{gateway_id}/audit", response_model=list[GatewayAuditLogOut])
async def list_audit(
    gateway_id: UUID,
    limit: int = Query(default=50, ge=1, le=200),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    return await service.list_audit(gateway.id, limit=limit)


# ======================================================================
# 6. SESI BROKER (owner + penerima share)
# ======================================================================


@router.post("/{gateway_id}/session", response_model=GatewaySessionOut)
async def create_session(
    gateway_id: UUID,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Terbitkan token sesi berumur pendek untuk gateway ini.

    Secret tidak pernah ikut dalam response — proxy gateway mengambilnya
    lewat endpoint tukar-token internal.
    """
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    if gateway.owner_id != caller.id:
        permission = await service.get_share_permission(gateway.id, caller.id)
        if not permission:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Anda tidak punya akses ke gateway ini",
            )
    token, expires_at, hard_expires_at = await service.issue_session(gateway, caller.id)
    return GatewaySessionOut(
        gateway_id=gateway.id,
        token=token,
        expires_at=expires_at,
        session_url=session_url(token),
    )


# ======================================================================
# 7. TUKAR TOKEN INTERNAL (service proxy SINF Gate)
# ======================================================================


@router.post("/internal/session-exchange", response_model=SessionExchangeOut)
async def session_exchange(
    payload: SessionExchangeRequest,
    x_service_token: str | None = Header(default=None, alias="X-Service-Token"),
    db: AsyncSession = Depends(get_db),
):
    """Tukar token sesi → kredensial gateway.

    Hanya service proxy SINF Gate yang boleh memanggil (dibuktikan dengan
    header `X-Service-Token` yang dicocokkan secara timing-safe).
    """
    if not crypto.verify_service_token(x_service_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Service-Token tidak valid",
        )
    service = GatewayService(db)
    try:
        gateway, secret = await service.exchange_session(payload.token)
    except GatewayNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except GatewayForbidden as exc:  # pragma: no cover — jaga-jaga
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except crypto.GatewayCryptoError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GatewayError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionExchangeOut(
        gateway_id=gateway.id,
        gateway_type=gateway.gateway_type,
        name=gateway.name,
        host=gateway.host,
        port=gateway.port,
        login_username=gateway.login_username,
        credential_type=gateway.credential_type,
        secret=secret,
    )


@router.post("/internal/session-refresh", response_model=SessionRefreshOut)
async def session_refresh(
    payload: SessionExchangeRequest,
    x_service_token: str | None = Header(default=None, alias="X-Service-Token"),
    db: AsyncSession = Depends(get_db),
):
    """Perpanjang masa hidup idle sesi.

    Dipanggil service proxy saat halaman sesi sudah aktif di browser dan
    mendekati batas idle. Batas mutlak token tidak digeser, jadi token
    bocor tidak bisa diperpanjang selamanya.
    """
    if not crypto.verify_service_token(x_service_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Service-Token tidak valid",
        )
    service = GatewayService(db)
    try:
        gateway, expires_at, hard_expires_at = await service.refresh_session(
            payload.token
        )
    except GatewayNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except crypto.GatewayCryptoError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GatewayError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionRefreshOut(
        gateway_id=gateway.id,
        expires_at=expires_at,
        hard_expires_at=hard_expires_at,
    )


@router.post("/internal/session-close", response_model=SessionCloseOut)
async def session_close(
    payload: SessionExchangeRequest,
    x_service_token: str | None = Header(default=None, alias="X-Service-Token"),
    db: AsyncSession = Depends(get_db),
):
    """Cabut satu sesi.

    Dipanggil service proxy saat user menekan "Putuskan sesi". Setelah
    dicabut, token tersebut tidak bisa lagi menukar kredensial — termasuk
    oleh siapa pun yang menyimpan URL sesi.
    """
    if not crypto.verify_service_token(x_service_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Service-Token tidak valid",
        )
    service = GatewayService(db)
    try:
        gateway = await service.close_session(payload.token)
    except GatewayNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except crypto.GatewayCryptoError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GatewayError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionCloseOut(
        gateway_id=gateway.id,
        revoked=True,
        message="Sesi dicabut.",
    )
