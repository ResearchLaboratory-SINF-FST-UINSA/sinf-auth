"""Service layer untuk Remote Gateway.

Semua aturan akses BERTEMPAT di sini (router hanya translating HTTP):

- **Owner** — satu-satunya yang boleh edit/hapus/reveal/rotate/share.
- **Penerima share** (`permission = use`) — boleh melihat metadata &
  memakai sesi. Tidak boleh edit/hapus/reveal/share ulang.
- **Admin** — boleh melihat semua gateway, memakai sesi, dan mereset
  kredensial. Tidak punya jalur apa pun untuk membaca secret.
"""
from __future__ import annotations

import time
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core import crypto
from app.core.config import settings
from app.modules.gateways.models import (
    AUDIT_CREATE,
    AUDIT_DELETE,
    AUDIT_REVEAL,
    AUDIT_ROTATE,
    AUDIT_SESSION_EXCHANGE,
    AUDIT_SESSION_ISSUED,
    AUDIT_SESSION_CLOSE,
    AUDIT_SESSION_REFRESH,
    AUDIT_SHARE,
    AUDIT_UNSHARE,
    AUDIT_UPDATE,
    AUDIT_RESET_BY_ADMIN,
    AUDIT_REVOKE_SESSIONS,
    Gateway,
    GatewayAuditLog,
    GatewaySession,
    GatewayShare,
)
from app.modules.users.models import User


class GatewayError(Exception):
    """Error domain gateway. Router mengubahnya jadi HTTP error."""


class GatewayNotFound(GatewayError):
    pass


class GatewayForbidden(GatewayError):
    pass


class GatewayService:
    def __init__(self, db: AsyncSession):
        self.db = db

    # ------------------------------------------------------------------
    # Query
    # ------------------------------------------------------------------

    async def get(self, gateway_id: UUID) -> Gateway | None:
        res = await self.db.execute(
            select(Gateway)
            .options(selectinload(Gateway.owner))
            .where(Gateway.id == gateway_id)
        )
        return res.scalar_one_or_none()

    async def list_for_owner(
        self, owner: User, *, gateway_type: str | None = None
    ) -> list[Gateway]:
        stmt = (
            select(Gateway)
            .options(selectinload(Gateway.owner))
            .where(Gateway.owner_id == owner.id)
            .order_by(Gateway.created_at.desc())
        )
        if gateway_type:
            stmt = stmt.where(Gateway.gateway_type == gateway_type)
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def list_shared_with(
        self, user: User, *, gateway_type: str | None = None
    ) -> list[Gateway]:
        stmt = (
            select(Gateway)
            .join(GatewayShare, GatewayShare.gateway_id == Gateway.id)
            .options(selectinload(Gateway.owner))
            .where(GatewayShare.shared_with_id == user.id)
            .order_by(Gateway.created_at.desc())
        )
        if gateway_type:
            stmt = stmt.where(Gateway.gateway_type == gateway_type)
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def list_all(
        self,
        *,
        gateway_type: str | None = None,
        owner_username: str | None = None,
        query: str | None = None,
    ) -> list[Gateway]:
        stmt = (
            select(Gateway)
            .options(selectinload(Gateway.owner))
            .order_by(Gateway.created_at.desc())
        )
        if gateway_type:
            stmt = stmt.where(Gateway.gateway_type == gateway_type)
        if owner_username:
            stmt = stmt.join(User, User.id == Gateway.owner_id).where(
                User.username == owner_username
            )
        if query:
            pattern = f"%{query.lower()}%"
            stmt = stmt.where(
                or_(
                    Gateway.name.ilike(pattern),
                    Gateway.host.ilike(pattern),
                    Gateway.description.ilike(pattern),
                )
            )
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def list_shares(self, gateway: Gateway) -> list[GatewayShare]:
        res = await self.db.execute(
            select(GatewayShare)
            .options(selectinload(GatewayShare.shared_with))
            .where(GatewayShare.gateway_id == gateway.id)
            .order_by(GatewayShare.created_at.desc())
        )
        return list(res.scalars().all())

    async def list_audit(
        self, gateway_id: UUID, *, limit: int = 50
    ) -> list[GatewayAuditLog]:
        res = await self.db.execute(
            select(GatewayAuditLog)
            .where(GatewayAuditLog.gateway_id == gateway_id)
            .order_by(GatewayAuditLog.created_at.desc())
            .limit(limit)
        )
        return list(res.scalars().all())

    async def get_share_permission(
        self, gateway_id: UUID, user_id: UUID
    ) -> str | None:
        res = await self.db.execute(
            select(GatewayShare.permission).where(
                GatewayShare.gateway_id == gateway_id,
                GatewayShare.shared_with_id == user_id,
            )
        )
        return res.scalar_one_or_none()

    # ------------------------------------------------------------------
    # Mutasi
    # ------------------------------------------------------------------

    async def create(
        self, owner: User, payload
    ) -> tuple[Gateway, str | None]:
        """Buat gateway baru untuk `owner`.

        Returns `(gateway, generated_secret)`. `generated_secret` hanya
        terisi kalau server yang meng-generate secret (owner harus
        menyimpannya di tempat aman).
        """
        generated_secret: str | None = None
        secret = payload.credential_secret
        if payload.credential_type and payload.credential_type != "none" and not secret:
            generated_secret = crypto.generate_secret()
            secret = generated_secret

        gateway = Gateway(
            owner_id=owner.id,
            name=payload.name,
            gateway_type=payload.gateway_type,
            subtype=payload.subtype,
            description=payload.description,
            host=payload.host,
            port=payload.port,
            login_username=payload.login_username,
            credential_type=payload.credential_type,
            credential_secret=crypto.encrypt_secret(secret),
            credential_version=1,
            credential_updated_at=int(time.time()) if secret else None,
            connection_uri=payload.connection_uri,
            meta=payload.meta,
        )
        self.db.add(gateway)
        await self.db.commit()
        await self.db.refresh(gateway)
        await self.audit(gateway, owner.id, AUDIT_CREATE, f"type={payload.gateway_type}")
        return gateway, generated_secret

    async def update(self, gateway: Gateway, payload) -> Gateway:
        data = payload.model_dump(exclude_unset=True)

        # Secret tidak boleh diubah lewat update biasa — harus lewat
        # rotate-credential supaya `credential_version` ikut naik dan
        # sesi lama otomatis invalid.
        secret = data.pop("credential_secret", None)
        if secret is not None:
            gateway.credential_secret = crypto.encrypt_secret(secret)
            gateway.credential_updated_at = int(time.time())

        for key, value in data.items():
            setattr(gateway, key, value)

        await self.db.commit()
        await self.db.refresh(gateway)
        await self.audit(gateway, gateway.owner_id, AUDIT_UPDATE, ",".join(sorted(data)))
        return gateway

    async def delete(self, gateway: Gateway, actor_id: UUID) -> None:
        await self.audit(gateway, actor_id, AUDIT_DELETE)
        await self.db.delete(gateway)
        await self.db.commit()

    async def add_share(
        self, gateway: Gateway, actor: User, username: str, permission: str
    ) -> GatewayShare:
        res = await self.db.execute(select(User).where(User.username == username))
        target = res.scalar_one_or_none()
        if not target:
            raise GatewayError(f"User dengan username '{username}' tidak ditemukan")
        if target.id == gateway.owner_id:
            raise GatewayError("Tidak bisa membagikan gateway ke pemiliknya sendiri")

        existing = await self.db.execute(
            select(GatewayShare).where(
                GatewayShare.gateway_id == gateway.id,
                GatewayShare.shared_with_id == target.id,
            )
        )
        if existing.scalar_one_or_none():
            raise GatewayError(f"Gateway ini sudah dibagikan ke @{username}")

        share = GatewayShare(
            gateway_id=gateway.id,
            shared_with_id=target.id,
            permission=permission,
            created_by=actor.id,
        )
        self.db.add(share)
        try:
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            raise GatewayError("Gateway ini sudah dibagikan ke user tersebut") from exc
        await self.db.refresh(share)
        await self.audit(
            gateway, actor.id, AUDIT_SHARE, f"@{username} ({permission})"
        )
        return share

    async def remove_share(
        self, gateway: Gateway, share_id: UUID, actor_id: UUID
    ) -> str:
        """Hapus share. Returns username penerima yang di-unshare."""
        res = await self.db.execute(
            select(GatewayShare)
            .options(selectinload(GatewayShare.shared_with))
            .where(GatewayShare.id == share_id, GatewayShare.gateway_id == gateway.id)
        )
        share = res.scalar_one_or_none()
        if not share:
            raise GatewayNotFound("Data share tidak ditemukan")
        username = share.shared_with.username if share.shared_with else str(share.shared_with_id)
        await self.db.delete(share)
        await self.db.commit()
        await self.audit(gateway, actor_id, AUDIT_UNSHARE, f"@{username}")
        return username

    async def rotate_credential(
        self,
        gateway: Gateway,
        actor_id: UUID,
        *,
        new_secret: str | None = None,
        reset_by_admin: bool = False,
    ) -> str:
        """Ganti secret + naikkan `credential_version` (sesi lama mati).

        `new_secret=None` → server meng-generate secret acak. Nilai yang
        dihasilkan TIDAK dikembalikan ke admin; hanya owner yang bisa
        mengambilnya lewat endpoint reveal.
        """
        secret = new_secret or crypto.generate_secret()
        gateway.credential_secret = crypto.encrypt_secret(secret)
        gateway.credential_version = (gateway.credential_version or 1) + 1
        gateway.credential_updated_at = int(time.time())
        gateway.credential_reset_at = int(time.time()) if reset_by_admin else None
        gateway.credential_reset_by = actor_id if reset_by_admin else None
        await self.db.commit()
        await self.db.refresh(gateway)
        await self.audit(
            gateway,
            actor_id,
            AUDIT_RESET_BY_ADMIN if reset_by_admin else AUDIT_ROTATE,
            "secret dirotasi; sesi lama diinvalidasi",
        )
        return secret

    async def revoke_sessions(self, gateway: Gateway, actor_id: UUID) -> int:
        """Cabut semua sesi aktif tanpa mengganti secret.

        Dua hal dilakukan: baris `gateway_sessions` yang masih hidup
        dicabut (supaya "Putuskan sesi" di sisi proxy berlaku), dan
        `credential_version` dinaikkan sehingga token yang sudah
        diterbitkan tapi belum pernah dipakai juga mati.
        """
        now = int(time.time())
        res = await self.db.execute(
            select(GatewaySession).where(
                GatewaySession.gateway_id == gateway.id,
                GatewaySession.revoked_at.is_(None),
            )
        )
        for session in res.scalars().all():
            session.revoked_at = now
        gateway.credential_version = (gateway.credential_version or 1) + 1
        await self.db.commit()
        await self.db.refresh(gateway)
        await self.audit(gateway, actor_id, AUDIT_REVOKE_SESSIONS)
        return gateway.credential_version

    async def reveal(self, gateway: Gateway, actor_id: UUID) -> str | None:
        secret = crypto.decrypt_secret(gateway.credential_secret)
        await self.audit(gateway, actor_id, AUDIT_REVEAL)
        return secret

    async def issue_session(
        self, gateway: Gateway, actor_id: UUID
    ) -> tuple[str, int, int]:
        """Terbitkan token sesi + baris registri sesinya.

        Returns `(token, idle_expires_at, hard_expires_at)`.
        """
        session = GatewaySession(
            gateway_id=gateway.id,
            user_id=actor_id,
            expires_at=0,
            hard_expires_at=0,
        )
        self.db.add(session)
        await self.db.flush()

        token, expires_at, hard_expires_at = crypto.issue_session_token(
            gateway_id=str(gateway.id),
            user_id=str(actor_id),
            credential_version=gateway.credential_version or 1,
            session_id=str(session.id),
        )
        session.expires_at = expires_at
        session.hard_expires_at = hard_expires_at
        session.last_seen_at = int(time.time())
        await self.db.commit()
        await self.audit(gateway, actor_id, AUDIT_SESSION_ISSUED)
        return token, expires_at, hard_expires_at

    async def _load_live_session(
        self, payload: dict
    ) -> tuple[GatewaySession, Gateway]:
        """Ambil baris sesi yang masih hidup dari payload token.

        Raise `GatewayError` bila sesi sudah dicabut atau kedaluwarsa —
        inilah yang membuat "Putuskan sesi" benar-benar memutus akses.
        """
        raw_sid = payload.get("sid")
        if not raw_sid:
            raise GatewayError("Token sesi tidak berlaku (tanpa penanda sesi)")
        try:
            session_id = UUID(str(raw_sid))
        except ValueError as exc:
            raise GatewayError("Token sesi tidak berlaku (penanda sesi rusak)") from exc

        res = await self.db.execute(
            select(GatewaySession).where(GatewaySession.id == session_id)
        )
        session = res.scalar_one_or_none()
        if session is None:
            raise GatewayError("Token sesi tidak berlaku (sesi tidak dikenal)")

        now = int(time.time())
        if session.revoked_at is not None:
            raise GatewayError("Sesi sudah dicabut.")
        if now >= session.hard_expires_at:
            raise GatewayError("Sesi sudah melewati batas umur maksimum.")
        if now >= session.expires_at:
            raise GatewayError("Sesi sudah kedaluwarsa (idle terlalu lama).")

        gateway = await self.get(session.gateway_id)
        if not gateway:
            raise GatewayNotFound("Gateway tidak ditemukan")

        # Version mismatch → kredensial sudah dirotasi, sesi lama mati.
        if int(payload.get("cv", 0)) != (gateway.credential_version or 1):
            raise GatewayError("Token sesi sudah tidak berlaku (kredensial dirotasi)")

        session.last_seen_at = now
        return session, gateway

    async def exchange_session(self, token: str) -> tuple[Gateway, str | None]:
        """Tukar token sesi → (gateway, secret) untuk service proxy.

        Dipanggil hanya dari endpoint internal yang dilindungi
        `X-Service-Token`. Secret tidak pernah sampai ke browser.
        """
        payload = crypto.decode_session_token(token)
        _session, gateway = await self._load_live_session(payload)

        secret = crypto.decrypt_secret(gateway.credential_secret)
        await self.db.commit()
        await self.audit(
            gateway, UUID(str(payload.get("sub"))), AUDIT_SESSION_EXCHANGE
        )
        return gateway, secret

    async def refresh_session(self, token: str) -> tuple[Gateway, int, int]:
        """Perpanjang masa hidup idle sesi.

        Dipanggil proxy saat browser meminta penyegaran (jatuh tempo
        idle). Batas mutlak `hard_expires_at` tidak digeser — jadi token
        bocor tetap punya umur maksimum yang pasti.
        """
        payload = crypto.decode_session_token(token)
        session, gateway = await self._load_live_session(payload)

        now = int(time.time())
        idle_ttl = settings.GATEWAY_SESSION_TTL_MINUTES * 60
        new_expires_at = min(now + idle_ttl, session.hard_expires_at)
        session.expires_at = new_expires_at
        session.last_seen_at = now
        await self.db.commit()
        await self.audit(
            gateway, UUID(str(payload.get("sub"))), AUDIT_SESSION_REFRESH
        )
        return gateway, new_expires_at, session.hard_expires_at

    async def close_session(self, token: str) -> Gateway:
        """Cabut satu sesi (tombol "Putuskan sesi").

        Setelah dicabut, token itu tidak bisa dipakai menukar kredensial
        lagi — termasuk oleh siapa pun yang menyimpan URL sesi.
        """
        payload = crypto.decode_session_token(token)
        try:
            session, gateway = await self._load_live_session(payload)
        except GatewayError:
            # Sesi yang sudah mati tidak perlu dicabut ulang; tetap
            # kembalikan gateway bila bisa dibaca dari token.
            gateway_id = payload.get("gw")
            gateway = await self.get(UUID(str(gateway_id)))
            if not gateway:
                raise
            return gateway

        session.revoked_at = int(time.time())
        await self.db.commit()
        await self.audit(
            gateway, UUID(str(payload.get("sub"))), AUDIT_SESSION_CLOSE
        )
        return gateway

    async def audit(
        self,
        gateway: Gateway,
        actor_id: UUID | None,
        action: str,
        detail: str | None = None,
    ) -> None:
        self.db.add(
            GatewayAuditLog(
                gateway_id=gateway.id,
                actor_id=actor_id,
                action=action,
                detail=detail,
            )
        )
        await self.db.commit()


def session_url(token: str) -> str:
    """URL proxy gateway untuk dibuka browser."""
    base = settings.GATEWAY_PROXY_BASE_URL.rstrip("/")
    return f"{base}/session/{token}"
