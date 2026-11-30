import logging
import time
import uuid
from sqlalchemy.ext.asyncio import AsyncSession
from app.common.exceptions import AppException, NotFoundException
from app.core.keycloak_admin import keycloak_admin
from app.modules.users.repository import UserRepository
from app.modules.users.models import UserRole

logger = logging.getLogger(__name__)

class UserService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = UserRepository(db)

    async def get_current_profile(self, keycloak_id: str):
        user = await self.repo.get_by_keycloak_id(keycloak_id)
        if not user:
            raise NotFoundException("Profil user tidak ditemukan")
        return user

    async def submit_role_claim(self, keycloak_id: str, role_id: str, reason: str | None, supporting_doc_url: str | None):
        user = await self.repo.get_by_keycloak_id(keycloak_id)
        if not user:
            raise NotFoundException("User tidak ditemukan")

        role_uuid = uuid.UUID(role_id)
        role = await self.repo.get_role_by_id(role_uuid)
        if not role:
            raise NotFoundException("Role yang diajukan tidak terdaftar")

        return await self.repo.create_role_request({
            "user_id": user.id,
            "role_id": role.id,
            "status": "pending",
            "reason": reason,
            "supporting_doc_url": supporting_doc_url
        })

    async def process_role_approval(self, reviewer_keycloak_id: str, request_id: uuid.UUID, action: str, rejection_note: str | None):
        reviewer = await self.repo.get_by_keycloak_id(reviewer_keycloak_id)

        # Ambil request langsung via mapped class RoleRequest.
        from app.modules.users.models import RoleRequest
        req = await self.db.get(RoleRequest, request_id)
        if not req or req.status != "pending":
            raise AppException("Pengajuan role tidak valid atau sudah diproses", 400)

        role = await self.repo.get_role_by_id(req.role_id)
        user = await self.repo.get_by_id(req.user_id)

        # Tandai request sebagai sudah diproses dulu (sebelum side-effect
        # eksternal) supaya request tidak di-approve dua kali oleh approver
        # berbeda secara paralel.
        req.reviewed_by = reviewer.id if reviewer else None
        req.reviewed_at = int(time.time())

        if action == "approved":
            # 1. Sinkronkan ke Keycloak DULU. Kalau gagal, kita rollback DB
            #    sehingga request kembali ke "pending" dan FE bisa retry
            #    tanpa meninggalkan state timpang (DB approved tapi user
            #    belum masuk Keycloak group).
            if role.keycloak_group_id:
                try:
                    await keycloak_admin.add_user_to_group(
                        user.keycloak_id, role.keycloak_group_id
                    )
                except Exception as e:
                    await self.db.rollback()
                    logger.exception(
                        "Gagal sinkron Keycloak saat approve role %s untuk user %s",
                        role.code, user.username,
                    )
                    raise AppException(
                        f"Gagal menambahkan user ke Keycloak group: {e}", 502
                    )
            else:
                # Role tidak punya keycloak_group_id ⇒ tidak sinkron.
                # Log warning agar admin tahu ada role yang belum di-setup.
                logger.warning(
                    "Approve role %s dilewati dari sinkronisasi Keycloak: "
                    "role.keycloak_group_id kosong (user=%s).",
                    role.code, user.username,
                )

            # 2. Catat ke user_roles lokal dan tandai request approved.
            user_role = UserRole(
                user_id=user.id,
                role_id=role.id,
                assigned_by=reviewer.id if reviewer else None,
            )
            self.db.add(user_role)
            req.status = "approved"

            try:
                await self.db.commit()
            except Exception:
                # DB commit gagal setelah Keycloak sukses: rollback
                # keanggotaan Keycloak supaya state benar-benar konsisten.
                await self.db.rollback()
                if role.keycloak_group_id:
                    try:
                        await keycloak_admin.remove_user_from_group(
                            user.keycloak_id, role.keycloak_group_id
                        )
                    except Exception:
                        logger.exception(
                            "Gagal rollback Keycloak membership saat DB commit "
                            "gagal (user=%s, role=%s). State Keycloak mungkin "
                            "tidak konsisten — perlu re-sync manual.",
                            user.username, role.code,
                        )
                raise

            return {
                "message": f"Pengajuan role berhasil di-{action}",
                "keycloak_synced": bool(role.keycloak_group_id),
            }

        # Aksi selain "approved" ⇒ rejected.
        req.status = "rejected"
        req.rejection_note = rejection_note
        await self.db.commit()
        return {
            "message": f"Pengajuan role berhasil di-{action}",
            "keycloak_synced": False,
        }