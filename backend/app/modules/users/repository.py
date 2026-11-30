import time
import uuid
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload, aliased
from app.modules.users.models import User, Role, RoleRequest, UserRole, EmailVerification, LoginHistory

class UserRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        res = await self.db.execute(select(User).where(User.id == user_id))
        return res.scalar_one_or_none()

    async def get_by_keycloak_id(self, keycloak_id: str) -> User | None:
        res = await self.db.execute(select(User).where(User.keycloak_id == keycloak_id))
        return res.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        res = await self.db.execute(select(User).where(User.email == email))
        return res.scalar_one_or_none()

    async def create(self, data: dict) -> User:
        user = User(**data)
        self.db.add(user)
        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def create_otp(self, user_id: uuid.UUID, email: str, otp: str, otp_type: str) -> EmailVerification:
        record = EmailVerification(
            user_id=user_id,
            email=email,
            otp_code=otp,
            type=otp_type,
            expires_at=int(time.time()) + (15 * 60),  # 15 menit
            is_used=False
        )
        self.db.add(record)
        await self.db.commit()
        return record

    async def get_valid_otp(self, user_id: uuid.UUID, code: str, otp_type: str) -> EmailVerification | None:
        now = int(time.time())
        query = select(EmailVerification).where(
            and_(
                EmailVerification.user_id == user_id,
                EmailVerification.otp_code == code,
                EmailVerification.type == otp_type,
                EmailVerification.is_used == False,
                EmailVerification.expires_at > now
            )
        ).order_by(EmailVerification.expires_at.desc())
        res = await self.db.execute(query)
        # Pakai first (bukan scalar_one_or_none) supaya multiple un-used OTP
        # dari resend tidak bikin exception. Yang diambil yang paling baru.
        return res.scalars().first()

    async def invalidate_active_otps(self, user_id: uuid.UUID, otp_type: str) -> int:
        """Tandai semua OTP aktif (belum dipakai, belum kedaluwarsa) untuk
        tipe tertentu sebagai hangus. Dipakai sebelum generate OTP baru
        agar tidak ada dua OTP valid bersamaan."""
        now = int(time.time())
        query = select(EmailVerification).where(
            and_(
                EmailVerification.user_id == user_id,
                EmailVerification.type == otp_type,
                EmailVerification.is_used == False,
                EmailVerification.expires_at > now,
            )
        )
        res = await self.db.execute(query)
        rows = res.scalars().all()
        for r in rows:
            r.is_used = True
        if rows:
            await self.db.commit()
        return len(rows)

    async def create_role_request(self, data: dict) -> RoleRequest:
        req = RoleRequest(**data)
        self.db.add(req)
        await self.db.commit()
        await self.db.refresh(req)
        return req

    async def get_pending_role_requests(self) -> list[dict]:
        """
        Mengembalikan daftar pending role request yang sudah di-join dengan
        data user (username, full_name, email) dan role (code, name,
        approver_role_id). Output dict agar FE bisa langsung render tanpa
        tambahan join. Field approver_role_id dipakai FE untuk filtering
        sesuai scope approver (KetuaProdi/KetuaLaboratorium/SysAdmin).
        """
        query = (
            select(RoleRequest, User, Role)
            .join(User, RoleRequest.user_id == User.id)
            .join(Role, RoleRequest.role_id == Role.id)
            .where(RoleRequest.status == "pending")
            .order_by(RoleRequest.created_at.desc())
        )
        res = await self.db.execute(query)
        rows = res.all()

        out: list[dict] = []
        for req, user, role in rows:
            out.append({
                "id": str(req.id),
                "user_id": str(req.user_id),
                "user_username": user.username,
                "user_full_name": user.full_name,
                "user_email": user.email,
                "role_id": str(req.role_id),
                "role_code": role.code,
                "role_name": role.name,
                "role_approver_role_id": str(role.approver_role_id) if role.approver_role_id else None,
                "status": req.status,
                "reason": req.reason,
                "supporting_doc_url": req.supporting_doc_url,
                "created_at": req.created_at,
                "reviewed_by": str(req.reviewed_by) if req.reviewed_by else None,
                "reviewed_at": req.reviewed_at,
                "rejection_note": req.rejection_note,
            })
        return out

    async def get_role_by_id(self, role_id: uuid.UUID) -> Role | None:
        res = await self.db.execute(select(Role).where(Role.id == role_id))
        return res.scalar_one_or_none()

    async def get_processed_role_requests(self, limit: int = 50) -> list[dict]:
        """
        Riwayat role request yang sudah di-approve/rejected (untuk tab
        "Riwayat" di FE). Sama dengan get_pending_role_requests tapi filter
        status != pending dan dibatasi LIMIT. Reviewer di-join supaya FE
        bisa menampilkan "Disetujui/Ditolak oleh …".
        """
        # Outer-join User sebagai reviewer (boleh null kalau reviewer
        # sudah dihapus dari tabel users). Pakai aliased supaya tidak
        # konflik dengan join User untuk requester.
        Reviewer = aliased(User, name="Reviewer")
        query = (
            select(RoleRequest, User, Role, Reviewer)
            .join(User, RoleRequest.user_id == User.id)
            .join(Role, RoleRequest.role_id == Role.id)
            .outerjoin(Reviewer, RoleRequest.reviewed_by == Reviewer.id)
            .where(RoleRequest.status != "pending")
            .order_by(RoleRequest.reviewed_at.desc().nullslast(), RoleRequest.created_at.desc())
            .limit(limit)
        )
        res = await self.db.execute(query)
        rows = res.all()
        out: list[dict] = []
        for req, user, role, reviewer in rows:
            out.append({
                "id": str(req.id),
                "user_id": str(req.user_id),
                "user_username": user.username,
                "user_full_name": user.full_name,
                "user_email": user.email,
                "role_id": str(req.role_id),
                "role_code": role.code,
                "role_name": role.name,
                "role_approver_role_id": str(role.approver_role_id) if role.approver_role_id else None,
                "status": req.status,
                "reason": req.reason,
                "supporting_doc_url": req.supporting_doc_url,
                "rejection_note": req.rejection_note,
                "created_at": req.created_at,
                "reviewed_at": req.reviewed_at,
                "reviewed_by": str(req.reviewed_by) if req.reviewed_by else None,
                # Reviewer enrichment — kalau reviewer masih ada di DB.
                "reviewer_username": reviewer.username if reviewer else None,
                "reviewer_full_name": reviewer.full_name if reviewer else None,
            })
        return out

    async def add_login_history(
        self, user_id: uuid.UUID, ip_address: str | None, device: str | None
    ) -> None:
        """Catat satu entry login. Best-effort — caller harus handle exception."""
        rec = LoginHistory(
            user_id=user_id,
            ip_address=ip_address,
            device=device,
            login_at=int(time.time()),
        )
        self.db.add(rec)
        await self.db.commit()

    async def get_login_history(
        self, user_id: uuid.UUID, limit: int = 10
    ) -> list[dict]:
        """Ambil N entry login terakhir untuk user, urut terbaru di atas."""
        res = await self.db.execute(
            select(LoginHistory)
            .where(LoginHistory.user_id == user_id)
            .order_by(LoginHistory.login_at.desc())
            .limit(limit)
        )
        return [
            {
                "login_at": r.login_at,
                "ip_address": r.ip_address,
                "device": r.device,
            }
            for r in res.scalars().all()
        ]

    async def get_role_requests_by_user(self, user_id: uuid.UUID) -> list[dict]:
        """Riwayat klaim peran milik satu user (pending + processed),
        urut terbaru di atas. Tidak piggy-back ke
        get_processed_role_requests karena method itu filter
        status != 'pending' dan di-LIMIT 50.
        """
        Reviewer = aliased(User, name="Reviewer")
        query = (
            select(RoleRequest, Role, Reviewer)
            .join(Role, RoleRequest.role_id == Role.id)
            .outerjoin(Reviewer, RoleRequest.reviewed_by == Reviewer.id)
            .where(RoleRequest.user_id == user_id)
            .order_by(RoleRequest.created_at.desc())
        )
        res = await self.db.execute(query)
        out: list[dict] = []
        for req, role, reviewer in res.all():
            out.append({
                "id": str(req.id),
                "user_id": str(req.user_id),
                "role_id": str(req.role_id),
                "role_name": role.name,
                "role_code": role.code,
                "role_approver_role_id": (
                    str(role.approver_role_id) if role.approver_role_id else None
                ),
                "status": req.status,
                "reason": req.reason,
                "supporting_doc_url": req.supporting_doc_url,
                "rejection_note": req.rejection_note,
                "created_at": req.created_at,
                "reviewed_at": req.reviewed_at,
                "reviewer_username": reviewer.username if reviewer else None,
                "reviewer_full_name": reviewer.full_name if reviewer else None,
            })
        return out