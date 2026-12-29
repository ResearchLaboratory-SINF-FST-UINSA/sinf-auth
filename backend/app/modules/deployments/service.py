"""Logika modul Service Form — App Deployment.

Berisi:
- Pembuatan & pembaruan record tahap 1 (inisiasi proyek).
- Alur persetujuan tahap 1 (dosen pembimbing → admin) dan tahap 2 (admin).
- Pengisian tahap 2 + pengajuan deploy.
- Eksekusi deploy, suspend, dan arsip.
- Pengajuan perpanjangan masa aktif.
- Manajemen env beserta versinya.
- Pemeriksaan kesehatan tiap service + agregasi status aplikasi.
- Jejak audit.

Integrasi eksternal (GitHub/Portainer/Cloudflare/Docker secret) dipanggil lewat
`integrations.py`, yang otomatis beralih ke mode simulasi bila kredensial
belum dikonfigurasi.
"""
from __future__ import annotations

import asyncio
import time
import uuid
from pathlib import Path
from dataclasses import dataclass

from sqlalchemy import and_, delete, select, func, or_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.crypto import decrypt_secret, encrypt_secret
from app.core.logging import get_logger
from app.modules.deployments import app_sync, integrations, naming, provisioning, vm
from app.modules.deployments.config import (
    DELIVERY_DOCKER_FILE,
    TARGET_VM,
    load_config,
)
from app.modules.deployments.models import (
    ARCH_SINGLE,
    ARCH_WITH_WORKER,
    CATEGORIES,
    CATEGORIES_REQUIRING_CODE,
    SCHEMES,
    SCHEME_KELOMPOK,
    SERVICE_BACKEND,
    SERVICE_FRONTEND,
    SERVICE_WORKER,
    STATUS_ARCHIVED,
    STATUS_DEPLOYED,
    STATUS_DEPLOYING,
    STATUS_DRAFT,
    STATUS_PENDING_APPROVAL,
    STATUS_PROVISIONING,
    STATUS_READY_TO_DEPLOY,
    STATUS_REJECTED,
    STATUS_REPO_READY,
    STATUS_SUSPENDED,
    CourseCode,
    DeploymentApproval,
    DeploymentAuditLog,
    DeploymentEnvVar,
    DeploymentEnvVersion,
    DeploymentExtension,
    DeploymentMember,
    DeploymentProject,
    DeploymentSupervisor,
    DeploymentRun,
    PortAllocation,
)
# Model baris "service" ikut bernama DeploymentService — di modul ini nama itu
# dipakai kelas service, jadi modelnya diimpor dengan alias lain.
from app.modules.deployments.models import (
    DeploymentService as DeploymentServiceModel,
)
from app.modules.users.health_service import parse_health_target, probe_health
from app.modules.users.models import (
    ApplicationAllowedRole,
    ExternalApplication,
    User,
)

#: Batas waktu satu proses provisioning (detik). Setelah lewat, proyek
#: dikembalikan ke antrean persetujuan.
PROVISIONING_TIMEOUT_SECONDS = 600

logger = get_logger(__name__)

#: Batas jumlah anggota kelompok termasuk ketua (PRD bagian 4).
MAX_GROUP_MEMBERS = 20
MIN_GROUP_MEMBERS = 2
#: Batas total perpanjangan masa aktif per proyek (PRD bagian 20).
MAX_EXTENSION_DAYS = 14

DAY_SECONDS = 86400
MONTH_SECONDS = 30 * DAY_SECONDS


class DeploymentError(Exception):
    """Kesalahan bisnis modul deployment — dipetakan ke HTTP 400."""


# ======================================================================
# Helper tanggal
# ======================================================================

def now_ts() -> int:
    return int(time.time())


def validate_start_date(start_date: int, *, is_admin: bool) -> None:
    """Aturan tanggal mulai (PRD bagian 7.2).

    - Pemohon: boleh mundur maksimal 1 bulan.
    - Admin: boleh mundur maksimal 2 tahun (untuk input data lama).
    - Semua pengguna: boleh maju maksimal 3 bulan.
    """
    now = now_ts()
    if start_date > now + 3 * MONTH_SECONDS:
        raise DeploymentError("Tanggal mulai deploy maksimal 3 bulan ke depan")
    max_back = 2 * 365 * DAY_SECONDS if is_admin else MONTH_SECONDS
    if start_date < now - max_back:
        raise DeploymentError(
            "Tanggal mulai deploy tidak boleh lebih dari 1 bulan di lampau"
            if not is_admin
            else "Tanggal mulai deploy tidak boleh lebih dari 2 tahun di lampau"
        )


def validate_end_date(start_date: int, end_date: int, *, always_active: bool) -> None:
    """Tanggal selesai maksimal 12 bulan dari tanggal mulai (kecuali always-active)."""
    if end_date <= start_date:
        raise DeploymentError("Tanggal selesai deploy harus setelah tanggal mulai")
    if always_active:
        return
    if end_date > start_date + 365 * DAY_SECONDS:
        raise DeploymentError(
            "Tanggal selesai deploy maksimal 12 bulan dari tanggal mulai"
        )


def validate_subdomain(subdomain: str, taken: set[str]) -> str:
    """Subdomain: huruf kecil, angka, tanda hubung. Unik lintas proyek."""
    value = (subdomain or "").strip().lower()
    if not value:
        raise DeploymentError("Subdomain wajib diisi")
    if len(value) > 63:
        raise DeploymentError("Subdomain maksimal 63 karakter")
    if not all(c.isalnum() or c == "-" for c in value):
        raise DeploymentError("Subdomain hanya boleh huruf, angka, dan tanda hubung")
    if value.startswith("-") or value.endswith("-"):
        raise DeploymentError("Subdomain tidak boleh diawali atau diakhiri tanda hubung")
    if value in taken:
        raise DeploymentError(f"Subdomain '{value}' sudah dipakai proyek lain")
    return value


# ======================================================================
# Agregasi status kesehatan (PRD bagian 11)
# ======================================================================

@dataclass
class ServiceHealth:
    service_id: str
    name: str
    status: str          # up | degraded | down | unknown
    latency_ms: int | None
    http_status: int | None
    message: str
    target: str


def aggregate_health(services: list[ServiceHealth]) -> str:
    """Status utama aplikasi dari status seluruh service.

    - Backend Mati → aplikasi Mati.
    - Frontend Gangguan/Mati sementara backend Online → aplikasi Gangguan.
    - Selain itu, status terburuk yang menentukan.
    """
    if not services:
        return "unknown"
    by_name = {s.name: s for s in services}
    backend = by_name.get(SERVICE_BACKEND)
    if backend and backend.status == "down":
        return "down"
    degraded = [s for s in services if s.status in ("degraded", "down")]
    if degraded:
        return "degraded"
    if all(s.status == "unknown" for s in services):
        return "unknown"
    return "up"


# ======================================================================
# Service
# ======================================================================

class DeploymentService:
    def __init__(self, db: AsyncSession):
        self.db = db

    # ---------------- Audit -------------------------------------------

    async def audit(
        self,
        project_id: uuid.UUID | None,
        entity: str,
        action: str,
        actor_id: uuid.UUID | None,
        entity_id: str | None = None,
        changes: dict | None = None,
    ) -> None:
        self.db.add(
            DeploymentAuditLog(
                project_id=project_id,
                entity=entity,
                entity_id=entity_id,
                action=action,
                actor_id=actor_id,
                changes=changes,
            )
        )

    # ---------------- Read --------------------------------------------

    async def get(self, project_id: uuid.UUID) -> DeploymentProject:
        res = await self.db.execute(
            select(DeploymentProject)
            .where(DeploymentProject.id == project_id)
            .options(
                selectinload(DeploymentProject.members).selectinload(DeploymentMember.user),
                selectinload(DeploymentProject.services),
                selectinload(DeploymentProject.env_vars),
            )
        )
        project = res.scalar_one_or_none()
        if project is None:
            raise DeploymentError("Proyek tidak ditemukan")
        return project

    async def list_for_user(
        self, user_id: uuid.UUID, *, is_admin: bool, status: str | None = None
    ) -> list[DeploymentProject]:
        stmt = (
            select(DeploymentProject)
            .options(
                selectinload(DeploymentProject.members).selectinload(DeploymentMember.user)
            )
            .order_by(DeploymentProject.updated_at.desc())
        )
        if not is_admin:
            stmt = stmt.where(
                or_(
                    DeploymentProject.requester_id == user_id,
                    DeploymentProject.group_leader_id == user_id,
                    DeploymentProject.members.any(
                        and_(
                            DeploymentMember.user_id == user_id,
                            DeploymentMember.removed_at.is_(None),
                        )
                    ),
                    DeploymentProject.supervisor_id == user_id,
                    DeploymentProject.supervisors.any(
                        DeploymentSupervisor.user_id == user_id
                    ),
                )
            )
        if status:
            stmt = stmt.where(DeploymentProject.status == status)
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def _taken_repo_names(self, exclude_id: uuid.UUID | None = None) -> set[str]:
        stmt = select(DeploymentProject.repo_name)
        if exclude_id:
            stmt = stmt.where(DeploymentProject.id != exclude_id)
        res = await self.db.execute(stmt)
        return {r for r in res.scalars().all() if r}

    async def _taken_subdomains(self, exclude_id: uuid.UUID | None = None) -> set[str]:
        stmt = select(DeploymentProject.subdomain)
        if exclude_id:
            stmt = stmt.where(DeploymentProject.id != exclude_id)
        res = await self.db.execute(stmt)
        return {r for r in res.scalars().all() if r}

    # ---------------- Tahap 1 -----------------------------------------

    async def compute_repo_name(
        self,
        *,
        category: str,
        scheme: str,
        app_name: str,
        year: int,
        course_code: str | None,
        exclude_id: uuid.UUID | None = None,
    ) -> str:
        """Preview nama repo sesuai PRD bagian 6 (tanpa menyimpan)."""
        short_code = None
        if course_code:
            res = await self.db.execute(
                select(CourseCode).where(CourseCode.code == course_code)
            )
            course = res.scalar_one_or_none()
            short_code = (course.short_code or course.code) if course else course_code
        base = naming.build_repo_name(
            category=category,
            scheme=scheme,
            app_name=app_name,
            year=year,
            course_short_code=short_code,
        )
        taken = await self._taken_repo_names(exclude_id)
        return naming.unique_repo_name(base, taken)

    async def _resolve_usernames(self, usernames: list[str]) -> list[uuid.UUID]:
        """Ubah daftar username akun SINF Gate menjadi user id.

        Username yang tidak ditemukan dilewati diam-diam — pemohon bisa
        saja salah ketik, dan sistem tidak boleh gagal karena itu.
        """
        wanted = naming.normalize_usernames(usernames)
        if not wanted:
            return []
        found = await self._resolve_usernames_map(usernames)
        return [found[u] for u in wanted if u in found]

    async def _resolve_usernames_map(self, usernames: list[str]) -> dict[str, uuid.UUID]:
        """Username akun SINF Gate -> user id, hanya yang ditemukan."""
        wanted = naming.normalize_usernames(usernames)
        if not wanted:
            return {}
        res = await self.db.execute(select(User).where(User.username.in_(wanted)))
        return {u.username: u.id for u in res.scalars().all()}

    async def create_draft(
        self,
        *,
        payload: dict,
        requester_id: uuid.UUID,
        is_admin: bool,
    ) -> DeploymentProject:
        """Buat record tahap 1 baru berstatus Draft."""
        category = payload["category"]
        scheme = payload["scheme"]
        if category in CATEGORIES_REQUIRING_CODE and not payload.get("course_code"):
            raise DeploymentError("Kode MK wajib untuk kategori ini")
        if category not in CATEGORIES_REQUIRING_CODE and payload.get("course_code"):
            # Proyek Mandiri tidak memakai kode MK — abaikan bila terkirim.
            payload = {**payload, "course_code": None, "course_name": None}

        member_ids = await self._resolve_usernames(payload.get("member_usernames") or [])
        supervisor_usernames = [
            u for u in (payload.get("supervisor_usernames") or []) if u
        ]
        if payload.get("supervisor_username") and payload["supervisor_username"] not in supervisor_usernames:
            supervisor_usernames.append(payload["supervisor_username"])
        supervisor_map = await self._resolve_usernames_map(supervisor_usernames)
        missing = [u for u in supervisor_usernames if u not in supervisor_map]
        if missing:
            raise DeploymentError(
                "Dosen pembimbing tidak ditemukan: " + ", ".join(missing)
            )
        supervisor_ids = [supervisor_map[u] for u in supervisor_usernames]
        supervisor_id = payload.get("supervisor_id")
        if not supervisor_id and supervisor_ids:
            supervisor_id = supervisor_ids[0]
        if supervisor_id:
            try:
                supervisor_uuid = uuid.UUID(str(supervisor_id))
            except ValueError as exc:
                raise DeploymentError("ID dosen pembimbing tidak valid") from exc
        else:
            supervisor_uuid = None

        if scheme == SCHEME_KELOMPOK:
            if len(member_ids) + 1 > MAX_GROUP_MEMBERS:
                raise DeploymentError(
                    f"Jumlah anggota maksimal {MAX_GROUP_MEMBERS} termasuk ketua"
                )
            if len(member_ids) + 1 < MIN_GROUP_MEMBERS:
                raise DeploymentError("Kelompok minimal 2 orang termasuk pemohon")
        else:
            member_ids = []

        start_date = int(payload["start_date"])
        end_date = int(payload["end_date"])
        validate_start_date(start_date, is_admin=is_admin)
        validate_end_date(start_date, end_date, always_active=False)

        course = None
        if payload.get("course_code"):
            res = await self.db.execute(
                select(CourseCode).where(CourseCode.code == payload["course_code"])
            )
            course = res.scalar_one_or_none()
            if course is None:
                raise DeploymentError("Kode MK tidak ditemukan")

        repo_name = await self.compute_repo_name(
            category=category,
            scheme=scheme,
            app_name=payload["app_name"],
            year=int(payload.get("project_year") or time.gmtime().tm_year),
            course_code=payload.get("course_code"),
        )

        project = DeploymentProject(
            app_name=payload["app_name"],
            category=category,
            scheme=scheme,
            course_code=payload.get("course_code"),
            course_name=course.name if course else None,
            project_year=int(payload.get("project_year") or time.gmtime().tm_year),
            purpose=payload.get("purpose") or "",
            target_users=payload.get("target_users") or [],
            user_estimate=payload.get("user_estimate") or "lt_50",
            benefits=payload.get("benefits") or [],
            features=payload.get("features") or [],
            start_date=start_date,
            end_date=end_date,
            deadline=int(payload.get("deadline") or end_date),
            repo_source=payload.get("repo_source") or "new",
            github_username=payload.get("github_username"),
            repo_url=payload.get("repo_url"),
            repo_name=repo_name,
            repo_branch=payload.get("repo_branch") or "main",
            db_types=payload.get("db_types") or [],
            storage_types=payload.get("storage_types") or [],
            requester_id=requester_id,
            group_leader_id=requester_id if scheme == SCHEME_KELOMPOK else None,
            supervisor_id=supervisor_uuid,
            status=STATUS_DRAFT,
            is_imported=bool(payload.get("is_imported")),
        )
        # Nama turunan mengikuti repo (PRD bagian 17.2).
        if project.db_types:
            project.db_name = naming.db_name_for(repo_name)
            project.db_user = naming.db_user_for(repo_name)
        if project.storage_types:
            project.bucket_name = naming.bucket_name_for(repo_name)
            project.s3_user = naming.s3_user_for(repo_name)

        self.db.add(project)
        await self.db.flush()

        self.db.add(
            DeploymentMember(
                project_id=project.id,
                user_id=requester_id,
                is_leader=True,
                added_by=requester_id,
            )
        )
        for uid in member_ids:
            self.db.add(
                DeploymentMember(
                    project_id=project.id,
                    user_id=uid,
                    is_leader=False,
                    added_by=requester_id,
                )
            )
        for uid in supervisor_ids:
            self.db.add(
                DeploymentSupervisor(project_id=project.id, user_id=uid)
            )
        await self.audit(
            project.id, "project", "create", requester_id, str(project.id),
            {"app_name": project.app_name, "repo_name": repo_name},
        )
        return project

    async def update_stage1(
        self, project: DeploymentProject, payload: dict, *, actor_id: uuid.UUID, is_admin: bool
    ) -> DeploymentProject:
        """Perbarui field tahap 1. Status Draft (atau ditolak) tetap Draft."""
        if project.status not in (STATUS_DRAFT, STATUS_REJECTED):
            raise DeploymentError(
                "Tahap 1 hanya bisa diubah saat status Draft atau Ditolak"
            )
        if "start_date" in payload:
            validate_start_date(int(payload["start_date"]), is_admin=is_admin)
        if "end_date" in payload or "start_date" in payload:
            start = int(payload.get("start_date", project.start_date))
            end = int(payload.get("end_date", project.end_date))
            validate_end_date(start, end, always_active=project.always_active)

        for field in (
            "app_name", "purpose", "user_estimate", "repo_source",
            "github_username", "repo_url", "repo_branch", "deadline",
            "project_year", "repo_name", "start_date", "end_date",
        ):
            if field in payload and payload[field] is not None:
                setattr(project, field, payload[field])
        for field in ("target_users", "benefits", "features", "db_types", "storage_types"):
            if field in payload:
                setattr(project, field, payload[field] or [])

        if payload.get("category") and payload["category"] != project.category:
            if payload["category"] not in CATEGORIES:
                raise DeploymentError("Kategori tidak valid")
            project.category = payload["category"]
        if payload.get("scheme") and payload["scheme"] != project.scheme:
            if payload["scheme"] not in SCHEMES:
                raise DeploymentError("Skema tidak valid")
            project.scheme = payload["scheme"]
            if payload["scheme"] == SCHEME_KELOMPOK:
                project.group_leader_id = project.group_leader_id or project.requester_id
            else:
                project.group_leader_id = None

        if payload.get("course_code") and payload["course_code"] != project.course_code:
            res = await self.db.execute(
                select(CourseCode).where(CourseCode.code == payload["course_code"])
            )
            course = res.scalar_one_or_none()
            if course is None:
                raise DeploymentError("Kode MK tidak ditemukan")
            project.course_code = course.code
            project.course_name = course.name
        elif "course_code" in payload and payload["course_code"] is None:
            # Kategori tanpa kode MK (mis. Proyek Mandiri).
            project.course_code = None
            project.course_name = None

        if "supervisor_usernames" in payload or payload.get("supervisor_username"):
            usernames = [u for u in (payload.get("supervisor_usernames") or []) if u]
            if payload.get("supervisor_username") and payload["supervisor_username"] not in usernames:
                usernames.append(payload["supervisor_username"])
            found = await self._resolve_usernames_map(usernames)
            missing = [u for u in usernames if u not in found]
            if missing:
                raise DeploymentError(
                    "Dosen pembimbing tidak ditemukan: " + ", ".join(missing)
                )
            await self._sync_supervisors(project, [found[u] for u in usernames])
            project.supervisor_id = (
                found[usernames[0]] if usernames else None
            )
        elif payload.get("supervisor_id"):
            try:
                project.supervisor_id = uuid.UUID(str(payload["supervisor_id"]))
            except ValueError as exc:
                raise DeploymentError("ID dosen pembimbing tidak valid") from exc

        # Nama repo dihitung ulang bila identitas berubah.
        if (
            payload.get("app_name")
            or payload.get("course_code")
            or payload.get("category")
            or payload.get("scheme")
        ):
            project.repo_name = await self.compute_repo_name(
                category=payload.get("category", project.category),
                scheme=payload.get("scheme", project.scheme),
                app_name=payload.get("app_name", project.app_name),
                year=int(payload.get("project_year", project.project_year)),
                course_code=payload.get("course_code", project.course_code),
                exclude_id=project.id,
            )
            if project.db_types:
                project.db_name = naming.db_name_for(project.repo_name)
                project.db_user = naming.db_user_for(project.repo_name)
            if project.storage_types:
                project.bucket_name = naming.bucket_name_for(project.repo_name)
                project.s3_user = naming.s3_user_for(project.repo_name)

        if project.status == STATUS_REJECTED:
            project.status = STATUS_DRAFT
            project.rejection_reason = None

        # Sinkronisasi anggota kelompok.
        if payload.get("member_usernames") is not None:
            await self._sync_members(
                project,
                await self._resolve_usernames(payload["member_usernames"]),
                actor_id=actor_id,
            )

        await self.audit(project.id, "project", "update_stage1", actor_id, str(project.id))
        return project

    async def _collaborator_usernames(
        self, project: DeploymentProject
    ) -> list[str]:
        """Username GitHub yang perlu diundang: pemohon, anggota, pembimbing."""
        usernames: list[str] = []

        def add(name: str | None) -> None:
            if name and name not in usernames:
                usernames.append(name)

        add(project.github_username)

        ids = list(
            dict.fromkeys(
                [m.user_id for m in project.members if m.removed_at is None]
                + [sup.user_id for sup in project.supervisors]
            )
        )
        if ids:
            res = await self.db.execute(
                select(User.id, User.username).where(User.id.in_(ids))
            )
            for _uid, username in res.all():
                add(username)
        return usernames

    @staticmethod
    def _is_admin_row(approval: DeploymentApproval) -> bool:
        """Baris persetujuan milik admin."""
        if approval.approver_type:
            return approval.approver_type == "admin"
        return approval.approver_id is None

    @staticmethod
    def _is_supervisor_row(
        approval: DeploymentApproval, approver_id: uuid.UUID
    ) -> bool:
        """Baris persetujuan milik dosen pembimbing tertentu."""
        if approval.approver_type:
            return approval.approver_type == "supervisor"
        return approval.approver_id == approver_id

    async def _sync_supervisors(
        self, project: DeploymentProject, supervisor_ids: list[uuid.UUID]
    ) -> None:
        """Ganti daftar dosen pembimbing proyek."""
        keep = set(supervisor_ids)
        for sup in list(project.supervisors):
            if sup.user_id not in keep:
                self.db.delete(sup)
        existing = {sup.user_id for sup in project.supervisors}
        for uid in supervisor_ids:
            if uid in existing:
                continue
            self.db.add(DeploymentSupervisor(project_id=project.id, user_id=uid))
        await self.db.flush()

    async def _sync_members(
        self,
        project: DeploymentProject,
        member_ids: list[uuid.UUID],
        *,
        actor_id: uuid.UUID,
    ) -> None:
        """Ganti daftar anggota (ketua selalu dipertahankan)."""
        if project.scheme != SCHEME_KELOMPOK:
            member_ids = []
        if len(member_ids) + 1 > MAX_GROUP_MEMBERS:
            raise DeploymentError(
                f"Jumlah anggota maksimal {MAX_GROUP_MEMBERS} termasuk ketua"
            )
        if member_ids and len(member_ids) + 1 < MIN_GROUP_MEMBERS:
            raise DeploymentError("Kelompok minimal 2 orang termasuk pemohon")

        keep = {project.group_leader_id or project.requester_id} | set(member_ids)
        for m in list(project.members):
            if m.user_id not in keep and m.removed_at is None:
                m.removed_at = now_ts()
        existing = {m.user_id for m in project.members if m.removed_at is None}
        for uid in member_ids:
            if uid in existing:
                continue
            self.db.add(
                DeploymentMember(
                    project_id=project.id, user_id=uid, added_by=actor_id
                )
            )
        await self.db.flush()

    async def submit_stage1(self, project: DeploymentProject, *, actor_id: uuid.UUID) -> None:
        """Ajukan tahap 1 → status Menunggu Persetujuan."""
        if project.status not in (STATUS_DRAFT, STATUS_REJECTED):
            raise DeploymentError("Hanya record Draft atau Ditolak yang bisa diajukan")
        if project.category == "tugas" and not project.supervisor_id:
            raise DeploymentError("Dosen pembimbing wajib diisi untuk Tugas Mata Kuliah")
        project.status = STATUS_PENDING_APPROVAL
        project.rejection_reason = None
        # Baris persetujuan tahap 1:
        #   - "supervisor" — hanya dibuat bila proyek punya dosen pembimbing.
        #     Wajib untuk Tugas Mata Kuliah, opsional untuk Penelitian dan
        #     Praktikum.
        #   - "admin" — persetujuan akhir, selalu ada. Resource (repo,
        #     database, bucket) baru dibuat setelah admin menyetujui.
        if project.supervisor_id:
            self.db.add(
                DeploymentApproval(
                    project_id=project.id,
                    stage=1,
                    decision="pending",
                    approver_id=project.supervisor_id,
                    approver_type="supervisor",
                )
            )
        self.db.add(
            DeploymentApproval(
                project_id=project.id,
                stage=1,
                decision="pending",
                approver_id=None,
                approver_type="admin",
            )
        )
        await self.audit(project.id, "project", "submit_stage1", actor_id, str(project.id))
        await self.notify_supervisor(project)

    async def approve_stage1(
        self,
        project: DeploymentProject,
        *,
        approver_id: uuid.UUID,
        is_admin: bool,
        note: str | None,
    ) -> bool:
        """Persetujuan tahap 1.

        Urutan: dosen pembimbing dulu, baru admin. Admin yang menyetujui
        tanpa menunggu dosen diperbolehkan (PRD bagian 8 — konfigurasi
        per kategori), tapi pada alur default tahap 1 berurutan.
        """
        if project.status != STATUS_PENDING_APPROVAL:
            raise DeploymentError("Proyek tidak sedang menunggu persetujuan")

        approvals = list(
            (
                await self.db.execute(
                    select(DeploymentApproval).where(
                        DeploymentApproval.project_id == project.id,
                        DeploymentApproval.stage == 1,
                    )
                )
            )
            .scalars()
            .all()
        )
        pending = [a for a in approvals if a.decision == "pending"]
        if not pending:
            # Semua approval sudah diputuskan tapi provisioning belum
            # berhasil (mis. GitHub sempat 5xx) → ulangi provisioning saja.
            project.status = STATUS_PROVISIONING
            await self.audit(
                project.id, "project", "stage1_approved", approver_id, str(project.id)
            )
            return True

        # Persetujuan akhir selalu milik admin: admin boleh menyetujui
        # sekaligus semua baris tahap 1 yang masih pending (dosen pembimbing
        # boleh dilewati). Dosen pembimbing hanya boleh menyetujui barisnya
        # sendiri — baris admin tetap menunggu.
        targets: list[DeploymentApproval] = []
        if is_admin:
            targets = list(pending)
        else:
            for a in pending:
                if self._is_supervisor_row(a, approver_id):
                    targets = [a]
                    break
        if not targets:
            raise DeploymentError("Anda bukan approver untuk tahap ini")

        for target in targets:
            target.decision = "approved"
            if self._is_admin_row(target):
                target.approver_id = approver_id
            target.note = note
            target.decided_at = now_ts()

        if any(a.decision == "pending" for a in approvals):
            await self.audit(
                project.id, "approval", "approve_stage1", approver_id, str(project.id),
                {"stage": 1, "note": note},
            )
            # Masih ada baris pending (persetujuan akhir admin) — kabari admin
            # supaya pengajuan tidak menggantung.
            await self.notify_admins(
                project,
                "Persetujuan akhir proyek aplikasi",
                f"'{project.app_name}' sudah disetujui dosen pembimbing dan "
                "menunggu persetujuan akhir admin.",
            )
            return False

        # Semua tahap 1 lolos → resource repo/db/bucket disiapkan di
        # latar belakang supaya respons approve tidak menunggu GitHub,
        # database, dan bucket (bisa 15 detik lebih).
        project.status = STATUS_PROVISIONING
        await self.audit(
            project.id, "project", "stage1_approved", approver_id, str(project.id)
        )
        return True

    async def reject_stage1(
        self,
        project: DeploymentProject,
        *,
        approver_id: uuid.UUID,
        reason: str,
    ) -> None:
        if project.status != STATUS_PENDING_APPROVAL:
            raise DeploymentError("Proyek tidak sedang menunggu persetujuan")
        project.status = STATUS_REJECTED
        project.rejection_reason = reason
        await self.audit(
            project.id, "project", "reject_stage1", approver_id, str(project.id),
            {"reason": reason},
        )
        await self.notify(project, "Ditolak", f"Alasan penolakan: {reason}")

    async def provision_resources(
        self, project: DeploymentProject, *, actor_id: uuid.UUID
    ) -> dict:
        """Buat repo, database, dan bucket (dipanggil setelah tahap 1 disetujui).

        Urutan sesuai PRD bagian 7: repo → database → bucket. Kegagalan
        salah satu resource menghentikan provisioning (proyek tidak naik
        ke Repo Ready).
        """
        results: dict[str, dict] = {}
        config = await load_config(self.db)

        # -- Repo GitHub ---------------------------------------------------
        if project.repo_source == "fork" and project.repo_url:
            source_repo = project.repo_url
            res = await integrations.github_fork_repo(
                repo_url=source_repo, name=project.repo_name
            )
        else:
            source_repo = ""
            res = await integrations.github_create_repo(
                name=project.repo_name, description=project.purpose[:200]
            )
        results["github"] = res.to_dict()
        await self.audit(
            project.id, "integration", "create_repo", actor_id, str(project.id),
            results["github"],
        )
        if not res.ok:
            raise DeploymentError(f"Repo GitHub gagal dibuat: {res.message}")
        if res.external_id:
            project.repo_url = res.external_id

        # -- Undang pemohon, anggota kelompok, dan dosen pembimbing -------
        collaborators: list[dict] = []
        for username in await self._collaborator_usernames(project):
            collab = await integrations.github_add_collaborator(
                repo=project.repo_name, username=username
            )
            collaborators.append(collab.to_dict())
            await self.audit(
                project.id, "integration", "add_collaborator", actor_id, str(project.id),
                collab.to_dict(),
            )
            if not collab.ok:
                # Tidak memblokir provisioning — pemohon tetap bisa diberi
                # akses manual dari GitHub.
                logger.warning(
                    "Gagal inviting collaborator '%s' ke repo '%s': %s",
                    username,
                    project.repo_name,
                    collab.message,
                )
        results["collaborator"] = collaborators

        # -- Database -----------------------------------------------------
        if project.db_types:
            db_name = project.db_name or naming.db_name_for(project.repo_name)
            db_user = project.db_user or naming.db_user_for(project.repo_name)
            # Password yang sudah tersimpan dipakai kembali supaya
            # provisioning ulang (retry) tidak memutus aplikasi yang sudah
            # jalan dengan password lama.
            existing_password = (
                decrypt_secret(project.db_password) if project.db_password else None
            )
            password = existing_password or provisioning.generate_password()
            db_res = await provisioning.provision_database(
                admin_url=config.db_admin_url or "",
                db_name=db_name,
                db_user=db_user,
                password=password,
            )
            results["database"] = db_res.to_dict()
            await self.audit(
                project.id, "integration", "create_database", actor_id, str(project.id),
                results["database"],
            )
            if not db_res.ok:
                raise DeploymentError(f"Database gagal dibuat: {db_res.message}")
            if not db_res.simulated:
                project.db_name = db_name
                project.db_user = db_user
                project.db_password = encrypt_secret(password)
                target = provisioning.parse_db_url(config.db_admin_url or "")
                if target:
                    project.db_host = target.host
                    project.db_port = target.port

        # -- Bucket object storage ----------------------------------------
        if project.storage_types:
            bucket = project.bucket_name or naming.bucket_name_for(project.repo_name)
            access_key = (
                project.s3_access_key
                or provisioning.storage_access_key_for(project.repo_name)
            )
            policy_name = (
                project.s3_policy_name
                or provisioning.storage_policy_name_for(project.repo_name)
            )
            # Secret key yang sudah tersimpan dipakai ulang supaya
            # provisioning ulang tidak memutus aplikasi yang sudah jalan.
            existing_secret = (
                decrypt_secret(project.s3_secret_key) if project.s3_secret_key else None
            )
            secret_key = existing_secret or provisioning.generate_password(20)
            bucket_res = await provisioning.provision_storage(
                bucket_name=bucket,
                access_key=access_key,
                secret_key=secret_key,
                policy_name=policy_name,
            )
            results["storage"] = bucket_res.to_dict()
            await self.audit(
                project.id, "integration", "create_bucket", actor_id, str(project.id),
                results["storage"],
            )
            if not bucket_res.ok:
                raise DeploymentError(f"Bucket gagal dibuat: {bucket_res.message}")
            if not bucket_res.simulated:
                project.bucket_name = bucket
                project.s3_user = access_key
                project.s3_access_key = access_key
                project.s3_secret_key = encrypt_secret(secret_key)
                project.s3_policy_name = policy_name

        return results

    # ---------------- Kredensial proyek --------------------------------

    def project_credentials(self, project: DeploymentProject) -> dict:
        """Kredensial service milik proyek (database & object storage).

        Hanya untuk anggota proyek & admin — pemanggil bertanggung jawab
        mengecek hak akses.
        """
        database = None
        if project.db_name:
            password = decrypt_secret(project.db_password) if project.db_password else None
            database = {
                "host": project.db_host,
                "port": project.db_port,
                "name": project.db_name,
                "user": project.db_user,
                "password": password,
                "url": (
                    provisioning.build_app_db_url(
                        host=project.db_host or "",
                        port=project.db_port or 5432,
                        db_name=project.db_name,
                        db_user=project.db_user or "",
                        password=password or "",
                    )
                    if password
                    else None
                ),
            }

        storage = None
        if project.bucket_name:
            secret = decrypt_secret(project.s3_secret_key) if project.s3_secret_key else None
            storage = {
                "endpoint": provisioning.s3_endpoint(),
                "region": provisioning.s3_region(),
                "bucket": project.bucket_name,
                "access_key": project.s3_access_key,
                "secret_key": secret,
            }
        return {"database": database, "storage": storage}

    async def rotate_credentials(
        self,
        project: DeploymentProject,
        *,
        rotate_db_password: bool = False,
        rotate_storage_key: bool = False,
        actor_id: uuid.UUID,
    ) -> dict:
        """Putar (rotasi) kredensial proyek.

        Password database diganti di server database, secret key object
        storage diganti di Silo. Nilai baru langsung disimpan terenkripsi.
        """
        config = await load_config(self.db)
        changed: dict[str, bool] = {"database": False, "storage": False}

        if rotate_db_password and project.db_user:
            password = provisioning.generate_password()
            res = await provisioning.rotate_database_password(
                admin_url=config.db_admin_url or "",
                db_user=project.db_user,
                password=password,
            )
            await self.audit(
                project.id, "integration", "rotate_db_password", actor_id,
                str(project.id), res.to_dict(),
            )
            if not res.ok:
                raise DeploymentError(f"Rotasi password database gagal: {res.message}")
            if not res.simulated:
                project.db_password = encrypt_secret(password)
                changed["database"] = True

        if rotate_storage_key and project.s3_access_key:
            secret = provisioning.generate_password(20)
            res = await provisioning.rotate_storage_secret(
                access_key=project.s3_access_key, secret_key=secret
            )
            await self.audit(
                project.id, "integration", "rotate_storage_key", actor_id,
                str(project.id), res.to_dict(),
            )
            if not res.ok:
                raise DeploymentError(f"Rotasi kunci object storage gagal: {res.message}")
            if not res.simulated:
                project.s3_secret_key = encrypt_secret(secret)
                changed["storage"] = True

        return {"changed": changed, "credentials": self.project_credentials(project)}

    # ---------------- Tahap 2 -----------------------------------------

    async def save_stage2(
        self, project: DeploymentProject, payload: dict, *, actor_id: uuid.UUID
    ) -> DeploymentProject:
        """Simpan spesifikasi tahap 2 (arsitektur, service, subdomain, env)."""
        if project.status not in (
            STATUS_REPO_READY,
            STATUS_READY_TO_DEPLOY,
            STATUS_DEPLOYED,
        ):
            raise DeploymentError("Tahap 2 hanya bisa diisi setelah persetujuan tahap 1")

        for field in (
            "architecture", "build_method", "build_file", "custom_domain",
            "icon_url",
            "demo_username", "demo_role", "demo_notes", "admin_notes",
        ):
            if field in payload:
                setattr(project, field, payload[field])

        if "cors_origins" in payload:
            project.cors_origins = payload["cors_origins"] or []

        if "portainer_endpoint_id" in payload:
            raw = payload["portainer_endpoint_id"]
            project.portainer_endpoint_id = int(raw) if raw else None

        if "subdomain" in payload and payload["subdomain"]:
            taken = await self._taken_subdomains(project.id)
            project.subdomain = validate_subdomain(payload["subdomain"], taken)

        # Service: simpan ulang sekumpulan (frontend/backend/worker).
        services = payload.get("services") or []
        if services:
            await self._replace_services(project, services)

        # Env private.
        for item in payload.get("env_private") or []:
            await self.set_env_var(
                project,
                key=item["key"],
                value=item.get("value"),
                is_private=True,
                actor_id=actor_id,
            )
        for item in payload.get("env_system") or []:
            await self.set_env_var(
                project,
                key=item["key"],
                value=item.get("value"),
                is_private=False,
                is_system=True,
                actor_id=actor_id,
            )

        # Kredensial demo.
        if payload.get("demo_password"):
            project.demo_password = encrypt_secret(payload["demo_password"])

        # Perubahan tahap 2 pada aplikasi yang sudah Deployed → kembali ke
        # Ready to Deploy dan butuh persetujuan admin (PRD bagian 9).
        if project.status == STATUS_DEPLOYED:
            project.status = STATUS_READY_TO_DEPLOY

        await self.audit(project.id, "project", "update_stage2", actor_id, str(project.id))
        return project

    async def _replace_services(
        self, project: DeploymentProject, services: list[dict]
    ) -> None:
        # Service lama diambil lewat query eksplisit — accesses `project.services`
        # akan memicu lazy load di luar greenlet (MissingGreenlet).
        existing = (
            await self.db.execute(
                select(DeploymentServiceModel).where(
                    DeploymentServiceModel.project_id == project.id
                )
            )
        ).scalars().all()
        for row in existing:
            await self.db.delete(row)
        await self.db.flush()
        for svc in services:
            self.db.add(
                DeploymentServiceModel(
                    project_id=project.id,
                    name=svc["name"],
                    display_name=svc.get("display_name") or svc["name"],
                    build_file=svc.get("build_file"),
                    internal_port=svc.get("internal_port"),
                    health_url=svc.get("health_url"),
                    health_path=svc.get("health_path") or "/health",
                    health_timeout_ms=int(svc.get("health_timeout_ms") or 5000),
                    persistent_volume=bool(svc.get("persistent_volume")),
                    volume_path=svc.get("volume_path"),
                    volume_size_mb=svc.get("volume_size_mb"),
                    cpu_limit=svc.get("cpu_limit"),
                    memory_limit_mb=svc.get("memory_limit_mb"),
                )
            )
        await self.db.flush()

    async def submit_stage2(
        self, project: DeploymentProject, *, actor_id: uuid.UUID
    ) -> None:
        """Ajukan tahap 2 → Ready to Deploy + baris persetujuan admin."""
        if project.status not in (STATUS_REPO_READY, STATUS_READY_TO_DEPLOY):
            raise DeploymentError("Tahap 2 hanya bisa diajukan setelah Repo Ready")
        if not project.services:
            raise DeploymentError("Minimal satu service harus diisi")
        if not project.subdomain:
            raise DeploymentError("Subdomain wajib diisi")
        if not project.host_port:
            project.host_port = await self.allocate_port(project.id)
        project.status = STATUS_READY_TO_DEPLOY
        # Ajukan ulang tidak boleh menumpuk approval pending — kalau ada,
        # yang lama dibuang supaya persetujuan tetap tunggal.
        await self.db.execute(
            delete(DeploymentApproval).where(
                DeploymentApproval.project_id == project.id,
                DeploymentApproval.stage == 2,
                DeploymentApproval.decision == "pending",
            )
        )
        self.db.add(
            DeploymentApproval(
                project_id=project.id, stage=2, decision="pending", approver_id=None
            )
        )
        await self.audit(project.id, "project", "submit_stage2", actor_id, str(project.id))
        await self.notify_admins(project, "Siap dideploy", f"{project.app_name} siap dideploy.")

    async def approve_stage2(
        self,
        project: DeploymentProject,
        *,
        approver_id: uuid.UUID,
        note: str | None,
    ) -> None:
        if project.status != STATUS_READY_TO_DEPLOY:
            raise DeploymentError("Proyek tidak siap dideploy")
        res = await self.db.execute(
            select(DeploymentApproval).where(
                DeploymentApproval.project_id == project.id,
                DeploymentApproval.stage == 2,
                DeploymentApproval.decision == "pending",
            )
        )
        # `scalar_one_or_none` meledak kalau ada lebih dari satu baris
        # pending — ambil semua dan proses sebagai satu.
        approvals = res.scalars().all()
        if not approvals:
            raise DeploymentError("Persetujuan tahap 2 sudah diproses")
        for approval in approvals:
            approval.decision = "approved"
            approval.approver_id = approver_id
            approval.note = note
            approval.decided_at = now_ts()
        await self.audit(
            project.id, "approval", "approve_stage2", approver_id, str(project.id)
        )

    # ---------------- Port --------------------------------------------

    async def allocate_port(self, project_id: uuid.UUID) -> int:
        """Ambil port bebas dari rentang yang diizinkan.

        Port yang sudah dipakai (termasuk proyek Suspended) tidak dipakai
        ulang — hanya dilepas saat proyek diarsipkan.
        """
        start = int(settings.DEPLOY_PORT_RANGE_START)
        end = int(settings.DEPLOY_PORT_RANGE_END)
        res = await self.db.execute(
            select(PortAllocation.port).where(PortAllocation.released_at.is_(None))
        )
        taken = {p for p in res.scalars().all()}
        for port in range(start, end + 1):
            if port not in taken:
                self.db.add(
                    PortAllocation(port=port, project_id=project_id)
                )
                await self.db.flush()
                return port
        raise DeploymentError("Rentang host port sudah habis")

    async def release_port(self, project_id: uuid.UUID) -> None:
        await self.db.execute(
            update(PortAllocation)
            .where(
                PortAllocation.project_id == project_id,
                PortAllocation.released_at.is_(None),
            )
            .values(released_at=now_ts())
        )

    # ---------------- Deploy / suspend / archive ------------------------

    async def deploy(
        self, project: DeploymentProject, *, actor_id: uuid.UUID
    ) -> DeploymentRun:
        """Eksekusi deploy ke Portainer + buat record Cloudflare."""
        if project.status not in (STATUS_READY_TO_DEPLOY, STATUS_DEPLOYING):
            raise DeploymentError("Proyek harus berstatus Ready to Deploy")
        project.status = STATUS_DEPLOYING
        run = DeploymentRun(
            project_id=project.id,
            branch=project.repo_branch,
            status="running",
            actor_id=actor_id,
        )
        self.db.add(run)
        await self.db.flush()

        config = await load_config(self.db)
        public_env = await self.deploy_env(project)
        private_env = await self._private_env(project)
        managed_public, managed_private = self._resource_env(project)
        public_env.update(managed_public)
        private_env.update(managed_private)
        app_db_url = config.db_url
        if not app_db_url and project.db_name and project.db_user:
            password = decrypt_secret(project.db_password) if project.db_password else ""
            if project.db_host and project.db_port and password:
                app_db_url = provisioning.build_app_db_url(
                    host=project.db_host,
                    port=project.db_port,
                    db_name=project.db_name,
                    db_user=project.db_user,
                    password=password,
                )
        if app_db_url and "DATABASE_URL" not in private_env:
            private_env["DATABASE_URL"] = app_db_url

        # Mode "env": secret tetap di DB (terenkripsi) lalu dikirim sebagai
        # environment variable stack. Mode "docker_file": secret ditulis
        # sebagai file di host target dan di-mount ke /run/secrets/<KEY>.
        use_files = config.secret_delivery == DELIVERY_DOCKER_FILE
        env = public_env if use_files else {**public_env, **private_env}

        if config.target == TARGET_VM:
            compose = await self.compose_content(
                project,
                list(private_env) if use_files else [],
                base_dir=config.docker_secret_dir,
            )
            try:
                vm_result = await vm.deploy_to_vm(
                    config=config,
                    stack_name=naming.stack_name_for(project.repo_name),
                    compose_content=compose,
                    env=env,
                    secrets=private_env if use_files else {},
                )
            except vm.VmDeployError as exc:
                run.status = "failed"
                run.log = str(exc)
                project.status = STATUS_READY_TO_DEPLOY
                await self.audit(
                    project.id, "deployment", "deploy_failed", actor_id, str(project.id),
                    {"target": "vm", "error": str(exc)},
                )
                raise DeploymentError(f"Deploy gagal: {exc}") from exc
            result = integrations.IntegrationResult(
                ok=vm_result["ok"],
                simulated=vm_result["simulated"],
                external_id=vm_result["external_id"],
                message=vm_result["message"],
            )
        else:
            secret_keys = []
            if use_files:
                secret_keys = await self.deploy_secrets(
                    project, base_dir=config.docker_secret_dir, extra=private_env
                )
            compose = await self.compose_content(
                project, secret_keys, base_dir=config.docker_secret_dir
            )
            result = await integrations.portainer_deploy_stack(
                stack_name=naming.stack_name_for(project.repo_name),
                compose_content=compose,
                env=env,
                endpoint_id=(
                    project.portainer_endpoint_id
                    or config.portainer_endpoint_id
                ),
            )
        if not result.ok:
            run.status = "failed"
            run.log = result.message
            project.status = STATUS_READY_TO_DEPLOY
            await self.audit(
                project.id, "deployment", "deploy_failed", actor_id, str(project.id),
                result.to_dict(),
            )
            raise DeploymentError(f"Deploy gagal: {result.message}")

        run.status = "success"
        run.log = result.message
        project.status = STATUS_DEPLOYED
        project.host = app_sync.deployment_host(config)

        # Record Cloudflare untuk subdomain.
        if project.subdomain:
            hostname = f"{project.subdomain}.{settings.DEPLOY_SUBDOMAIN_DOMAIN}"
            cf = await integrations.cloudflare_create_record(
                hostname=hostname,
                target=f"{naming.stack_name_for(project.repo_name)}.tunnel",
            )
            project.cloudflare_record_id = cf.external_id
            project.tunnel_status = "active" if cf.ok else "failed"

        # Aplikasi hasil deployment ikut muncul di daftar aplikasi portal.
        await app_sync.sync_portal_app(self.db, project, is_active=True)

        await self.audit(
            project.id, "deployment", "deploy", actor_id, str(project.id),
            {"stack": project.repo_name, "simulated": result.simulated},
        )
        await self.notify(
            project, "Deploy sukses", f"Aplikasi '{project.app_name}' sudah online."
        )
        return run

    async def compose_content(
        self,
        project: DeploymentProject,
        secret_keys: list[str] | None = None,
        base_dir: str | None = None,
    ) -> str:
        """Susun docker-compose sederhana dari service yang diisi.

        Env private tidak masuk sebagai `environment:` — nilainya ditulis
        sebagai Docker secret file dan di-mount ke tiap service.
        """
        secret_keys = secret_keys or []
        lines = [
            "services:",
        ]
        for svc in project.services:
            lines.append(f"  {svc.name}:")
            lines.append(f"    build:")
            lines.append(f"      context: .")
            lines.append(f"      dockerfile: {svc.build_file or 'Dockerfile'}")
            if svc.internal_port:
                lines.append(f"    ports:")
                lines.append(f"      - \"{project.host_port}:{svc.internal_port}\"")
            if svc.persistent_volume and svc.volume_path:
                lines.append(f"    volumes:")
                lines.append(f"      - {svc.volume_path}:/data")
            if secret_keys:
                lines.append(f"    secrets:")
                for key in secret_keys:
                    lines.append(f"      - {key}")
        if secret_keys:
            lines.append("secrets:")
            for key in secret_keys:
                lines.append(f"  {key}:")
                lines.append(
                    "    file: "
                    + integrations.docker_secret_path(
                        stack_name=naming.stack_name_for(project.repo_name), key=key, base_dir=base_dir
                    )
                )
        return "\n".join(lines) + "\n"

    async def deploy_env(self, project: DeploymentProject) -> dict[str, str]:
        """Env non-rahasia yang dikirim ke Portainer sebagai environment.

        Env private tidak ikut di sini — nilainya jadi Docker secret file
        (lihat `deploy_secrets`).
        """
        out: dict[str, str] = {}
        for var in project.env_vars:
            if var.value is None or var.is_private:
                continue
            out[var.key] = var.value
        return out

    def _resource_env(
        self, project: DeploymentProject
    ) -> tuple[dict[str, str], dict[str, str]]:
        """Env yang berasal dari resource hasil provisioning.

        Database dan bucket per proyek disuntikkan sebagai env aplikasi
        (DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD dan S3_*). Env yang
        sudah diisi pemohon sendiri tidak ditimpa.
        """
        public: dict[str, str] = {}
        private: dict[str, str] = {}
        existing = {var.key for var in project.env_vars}

        if project.db_name:
            values = {
                "DB_HOST": project.db_host,
                "DB_PORT": str(project.db_port) if project.db_port else None,
                "DB_NAME": project.db_name,
                "DB_DATABASE": project.db_name,
                "DB_USER": project.db_user,
                "DB_USERNAME": project.db_user,
            }
            for key, value in values.items():
                if value and key not in existing:
                    public[key] = value
            password = decrypt_secret(project.db_password) if project.db_password else None
            if password and "DB_PASSWORD" not in existing:
                private["DB_PASSWORD"] = password

        if project.bucket_name:
            values = {
                "S3_ENDPOINT": provisioning.s3_endpoint(),
                "S3_BUCKET": project.bucket_name,
                "S3_REGION": provisioning.s3_region(),
            }
            for key, value in values.items():
                if value and key not in existing:
                    public[key] = value
            # Kredensial khusus proyek (user IAM Silo) — tidak memakai
            # kredensial admin lab supaya aplikasi tidak bisa menyentuh
            # bucket proyek lain.
            access_key = project.s3_access_key
            secret_key = (
                decrypt_secret(project.s3_secret_key) if project.s3_secret_key else None
            )
            if access_key and "S3_ACCESS_KEY" not in existing:
                public["S3_ACCESS_KEY"] = access_key
            if secret_key and "S3_SECRET_KEY" not in existing:
                private["S3_SECRET_KEY"] = secret_key
        return public, private

    async def _private_env(self, project: DeploymentProject) -> dict[str, str]:
        """Env private proyek dalam bentuk plaintext (nilai aslinya)."""
        out: dict[str, str] = {}
        for var in project.env_vars:
            if not var.is_private or var.value is None:
                continue
            value = decrypt_secret(var.value)
            if value:
                out[var.key] = value
        return out

    async def deploy_secrets(
        self,
        project: DeploymentProject,
        *,
        base_dir: str | None = None,
        extra: dict[str, str] | None = None,
    ) -> list[str]:
        """Tulis env private sebagai Docker secret file.

        Mengembalikan daftar key yang berhasil ditulis. Secret yang env-nya
        sudah dihapus ikut dibersihkan supaya tidak ada file yatim.
        """
        stack = naming.stack_name_for(project.repo_name)
        written: list[str] = []
        values = await self._private_env(project)
        values.update(extra or {})
        for key, value in values.items():
            result = await integrations.docker_secret_write(
                stack_name=stack, key=key, value=value, base_dir=base_dir
            )
            if not result.ok:
                raise DeploymentError(
                    f"Gagal menulis secret '{key}': {result.message}"
                )
            written.append(key)
        await self._prune_secrets(stack, written, base_dir=base_dir)
        return written

    async def _prune_secrets(
        self, stack: str, keep: list[str], base_dir: str | None = None
    ) -> None:
        """Hapus file secret yang key-nya tidak lagi dipakai."""
        directory = Path(
            integrations.docker_secret_path(stack_name=stack, key="_", base_dir=base_dir)
        ).parent
        if not directory.is_dir():
            return
        for path in directory.iterdir():
            if path.is_file() and path.name not in keep:
                await integrations.docker_secret_delete(
                    stack_name=stack, key=path.name, base_dir=base_dir
                )

    async def suspend(self, project: DeploymentProject, *, actor_id: uuid.UUID) -> None:
        """Container dihentikan dan record tunnel dihapus. Port tetap terikat."""
        if project.status != STATUS_DEPLOYED:
            raise DeploymentError("Hanya aplikasi Deployed yang bisa disuspend")
        if project.cloudflare_record_id:
            await integrations.cloudflare_delete_record(
                record_id=project.cloudflare_record_id
            )
        project.cloudflare_record_id = None
        project.tunnel_status = "removed"
        project.status = STATUS_SUSPENDED
        await app_sync.set_app_inactive(self.db, project)
        await self.audit(
            project.id, "project", "suspend", actor_id, str(project.id)
        )
        await self.notify(
            project, "Disuspend", "Masa aktif aplikasi habis dan container dihentikan."
        )

    async def archive(self, project: DeploymentProject, *, actor_id: uuid.UUID) -> None:
        """Arsip: data tetap ada, container & tunnel tidak aktif, port dilepas."""
        if project.status not in (STATUS_DEPLOYED, STATUS_SUSPENDED):
            raise DeploymentError("Hanya aplikasi Deployed atau Suspended yang bisa diarsipkan")
        if project.cloudflare_record_id:
            await integrations.cloudflare_delete_record(
                record_id=project.cloudflare_record_id
            )
        project.cloudflare_record_id = None
        project.tunnel_status = "removed"
        await self.release_port(project.id)
        # Berkas secret tidak boleh tertinggal setelah proyek diarsipkan.
        await self._prune_secrets(naming.stack_name_for(project.repo_name), [])
        project.status = STATUS_ARCHIVED
        await app_sync.set_app_inactive(self.db, project)
        await self.audit(project.id, "project", "archive", actor_id, str(project.id))

    async def delete_project(
        self, project: DeploymentProject, *, actor_id: uuid.UUID
    ) -> dict:
        """Hapus proyek deployment beserta datanya dari sistem.

        Yang dihapus: baris proyek (dan seluruh relasinya: anggota,
        pembimbing, env var, persetujuan), baris aplikasi portal, record
        DNS Cloudflare, alokasi port, dan berkas secret.

        Resource eksternal (repo GitHub, database aplikasi, bucket) TIDAK
        dihapus —(resource itu milik tim dan bisa dipakai lagi). Hapus
        resource eksternal dilakukan manual dari sisi GitHub/Silo.
        """
        if project.status in (STATUS_DEPLOYED, STATUS_DEPLOYING):
            raise DeploymentError(
                "Aplikasi yang sedang berjalan harus diarsipkan lebih dulu "
                "sebelum proyek dihapus"
            )

        # Record DNS tunnel.
        if project.cloudflare_record_id:
            await integrations.cloudflare_delete_record(
                record_id=project.cloudflare_record_id
            )
            project.cloudflare_record_id = None

        # Port dilepas supaya bisa dipakai proyek lain.
        await self.release_port(project.id)

        # Berkas secret tidak boleh tertinggal.
        if project.repo_name:
            await self._prune_secrets(naming.stack_name_for(project.repo_name), [])

        # Aplikasi di portal ikut dihapus (bukan hanya dinonaktifkan).
        res_app = await self.db.execute(
            select(ExternalApplication).where(
                ExternalApplication.deployment_project_id == project.id
            )
        )
        app = res_app.scalars().first()
        if app is not None:
            await self.db.execute(
                delete(ApplicationAllowedRole).where(
                    ApplicationAllowedRole.application_id == app.id
                )
            )
            await self.db.delete(app)

        await self.audit(
            project.id, "project", "delete", actor_id, str(project.id),
            {"repo_name": project.repo_name, "app_removed": app is not None},
        )
        await self.db.delete(project)
        await self.db.flush()
        return {"deleted": True, "repo_name": project.repo_name}

    # ---------------- Env ---------------------------------------------

    async def set_env_var(
        self,
        project: DeploymentProject,
        *,
        key: str,
        value: str | None,
        is_private: bool,
        actor_id: uuid.UUID,
        is_system: bool = False,
    ) -> DeploymentEnvVar:
        """Simpan/ubah satu env var. Setiap perubahan membuat versi baru."""
        key = (key or "").strip()
        if not key:
            raise DeploymentError("Key env wajib diisi")
        res = await self.db.execute(
            select(DeploymentEnvVar).where(
                DeploymentEnvVar.project_id == project.id,
                DeploymentEnvVar.key == key,
            )
        )
        var = res.scalar_one_or_none()
        changed = True
        if var is None:
            var = DeploymentEnvVar(
                project_id=project.id,
                key=key,
                is_private=is_private,
                is_system=is_system,
                created_by=actor_id,
            )
            self.db.add(var)
        else:
            var.is_private = is_private
            var.is_system = is_system
        if value is not None:
            var.value = encrypt_secret(value) if is_private else value
        else:
            changed = False
            var.value = None
        await self.db.flush()
        if changed:
            var.current_version = (var.current_version or 0) + 1
            await self._add_env_version(project, [key], actor_id)
        await self.audit(
            project.id, "env", "set", actor_id, key, {"is_private": is_private}
        )
        return var

    async def delete_env_var(
        self, project: DeploymentProject, *, key: str, actor_id: uuid.UUID
    ) -> None:
        res = await self.db.execute(
            select(DeploymentEnvVar).where(
                DeploymentEnvVar.project_id == project.id,
                DeploymentEnvVar.key == key,
            )
        )
        var = res.scalar_one_or_none()
        if var is None:
            raise DeploymentError("Env var tidak ditemukan")
        await self.db.delete(var)
        await self._add_env_version(project, [key], actor_id)
        await self.audit(project.id, "env", "delete", actor_id, key)

    async def _add_env_version(
        self, project: DeploymentProject, changed_keys: list[str], actor_id: uuid.UUID
    ) -> None:
        res = await self.db.execute(
            select(func.max(DeploymentEnvVersion.version)).where(
                DeploymentEnvVersion.project_id == project.id
            )
        )
        next_version = int(res.scalar() or 0) + 1
        self.db.add(
            DeploymentEnvVersion(
                project_id=project.id,
                version=next_version,
                changed_keys=changed_keys,
                actor_id=actor_id,
            )
        )

    async def env_versions(self, project_id: uuid.UUID) -> list[DeploymentEnvVersion]:
        res = await self.db.execute(
            select(DeploymentEnvVersion)
            .where(DeploymentEnvVersion.project_id == project_id)
            .order_by(DeploymentEnvVersion.version.desc())
        )
        return list(res.scalars().all())

    # ---------------- Anggota -----------------------------------------

    async def add_member(
        self, project: DeploymentProject, *, user_id: uuid.UUID, actor_id: uuid.UUID
    ) -> DeploymentMember:
        if len(project.members) >= MAX_GROUP_MEMBERS:
            raise DeploymentError(
                f"Jumlah anggota maksimal {MAX_GROUP_MEMBERS} termasuk ketua"
            )
        res = await self.db.execute(
            select(DeploymentMember).where(
                DeploymentMember.project_id == project.id,
                DeploymentMember.user_id == user_id,
            )
        )
        member = res.scalar_one_or_none()
        if member is not None:
            member.removed_at = None
            return member
        member = DeploymentMember(
            project_id=project.id, user_id=user_id, added_by=actor_id
        )
        self.db.add(member)
        await self.db.flush()
        await self.audit(project.id, "member", "add", actor_id, str(user_id))
        return member

    async def remove_member(
        self, project: DeploymentProject, *, user_id: uuid.UUID, actor_id: uuid.UUID
    ) -> None:
        if user_id == project.group_leader_id:
            raise DeploymentError(
                "Ketua kelompok tidak boleh dikeluarkan; admin harus menetapkan ketua baru"
            )
        res = await self.db.execute(
            select(DeploymentMember).where(
                DeploymentMember.project_id == project.id,
                DeploymentMember.user_id == user_id,
                DeploymentMember.removed_at.is_(None),
            )
        )
        member = res.scalar_one_or_none()
        if member is None:
            raise DeploymentError("Anggota tidak ditemukan")
        member.removed_at = now_ts()
        await self.audit(project.id, "member", "remove", actor_id, str(user_id))

    # ---------------- Perpanjangan -------------------------------------

    async def request_extension(
        self,
        project: DeploymentProject,
        *,
        days: int,
        reason: str,
        actor_id: uuid.UUID,
    ) -> DeploymentExtension:
        if project.status not in (STATUS_DEPLOYED, STATUS_SUSPENDED, STATUS_READY_TO_DEPLOY):
            raise DeploymentError("Perpanjangan hanya untuk proyek yang sudah berjalan")
        if days <= 0:
            raise DeploymentError("Jumlah hari perpanjangan harus lebih dari 0")
        total = project.total_extension_days + days
        if total > MAX_EXTENSION_DAYS:
            raise DeploymentError(
                f"Total perpanjangan satu proyek maksimal {MAX_EXTENSION_DAYS} hari"
            )
        ext = DeploymentExtension(
            project_id=project.id,
            days=days,
            reason=reason,
            requested_by=actor_id,
        )
        self.db.add(ext)
        await self.db.flush()
        await self.audit(project.id, "extension", "request", actor_id, str(ext.id))
        return ext

    async def decide_extension(
        self,
        ext: DeploymentExtension,
        *,
        decision: str,
        actor_id: uuid.UUID,
        is_admin: bool,
        is_supervisor_role: bool,
        note: str | None = None,
    ) -> DeploymentExtension:
        """Persetujuan berurutan: dosen pembimbing, lalu admin."""
        if ext.status != "pending":
            raise DeploymentError("Pengajuan perpanjangan sudah diproses")
        if decision not in ("approved", "rejected"):
            raise DeploymentError("Keputusan tidak valid")
        if is_admin:
            ext.admin_decision = decision
            ext.status = decision
        elif is_supervisor_role:
            ext.supervisor_decision = decision
            if decision == "rejected":
                ext.status = "rejected"
        else:
            raise DeploymentError("Anda bukan approver perpanjangan")
        await self.audit(
            ext.project_id, "extension", f"decide_{decision}", actor_id, str(ext.id)
        )
        if ext.status == "approved":
            await self._apply_extension(ext)
        return ext

    async def _apply_extension(self, ext: DeploymentExtension) -> None:
        """Tambah masa aktif proyek sesuai perpanjangan yang disetujui."""
        res = await self.db.execute(
            select(DeploymentProject).where(DeploymentProject.id == ext.project_id)
        )
        project = res.scalar_one_or_none()
        if project is None:
            return
        project.total_extension_days = (project.total_extension_days or 0) + ext.days
        project.end_date = project.end_date + ext.days * DAY_SECONDS
        await self.audit(
            project.id, "project", "extension_applied", ext.requested_by, str(ext.id),
            {"days": ext.days},
        )

    # ---------------- Health check --------------------------------------

    async def health(self, project: DeploymentProject) -> dict:
        """Probe tiap service lalu agregasi jadi satu status aplikasi."""
        results: list[ServiceHealth] = []
        for svc in project.services:
            if not svc.health_url:
                results.append(
                    ServiceHealth(
                        service_id=str(svc.id),
                        name=svc.name,
                        status="unknown",
                        latency_ms=None,
                        http_status=None,
                        message="Health URL belum diisi",
                        target=svc.health_url or "",
                    )
                )
                continue
            try:
                target = parse_health_target(svc.health_url)
            except ValueError as exc:
                results.append(
                    ServiceHealth(
                        service_id=str(svc.id),
                        name=svc.name,
                        status="unknown",
                        latency_ms=None,
                        http_status=None,
                        message=str(exc),
                        target=svc.health_url or "",
                    )
                )
                continue
            probe = await probe_health(target, svc.health_path, svc.health_timeout_ms)
            results.append(
                ServiceHealth(
                    service_id=str(svc.id),
                    name=svc.name,
                    status=probe.status,
                    latency_ms=probe.latency_ms,
                    http_status=probe.http_status,
                    message=probe.message,
                    target=probe.target,
                )
            )
        return {
            "status": aggregate_health(results),
            "checked_at": now_ts(),
            "services": [
                {
                    "id": s.service_id,
                    "name": s.name,
                    "status": s.status,
                    "latency_ms": s.latency_ms,
                    "http_status": s.http_status,
                    "message": s.message,
                    "target": s.target,
                }
                for s in results
            ],
        }

    # ---------------- Notifikasi (email) -------------------------------

    async def notify(
        self, project: DeploymentProject, subject: str, body: str
    ) -> None:
        """Kirim email ke pemohon dan anggota yang masih terdaftar."""
        from app.core.email import send_project_email

        recipients = await self._recipient_emails(project)
        if not recipients:
            return
        await send_project_email(recipients, subject, body)

    async def notify_supervisor(self, project: DeploymentProject) -> None:
        """Kirim notifikasi ke semua dosen pembimbing proyek."""
        res = await self.db.execute(
            select(DeploymentSupervisor.user_id).where(
                DeploymentSupervisor.project_id == project.id
            )
        )
        supervisor_ids = list(res.scalars().all())
        if project.supervisor_id and project.supervisor_id not in supervisor_ids:
            supervisor_ids.insert(0, project.supervisor_id)
        if not supervisor_ids:
            return
        from app.core.email import send_project_email

        emails: list[str] = []
        for uid in supervisor_ids:
            email = await self._user_email(uid)
            if email:
                emails.append(email)
        if emails:
            await send_project_email(
                emails,
                "Persetujuan proyek aplikasi diperlukan",
                f"'{project.app_name}' menunggu persetujuan Anda sebagai dosen pembimbing.",
            )

    async def notify_admins(self, project: DeploymentProject, subject: str, body: str) -> None:
        from app.core.email import send_project_email

        res = await self.db.execute(
            select(User.email).where(User.user_type == "Internal")
        )
        recipients = [e for e in res.scalars().all() if e]
        if recipients:
            await send_project_email(recipients, subject, body)

    async def _recipient_emails(self, project: DeploymentProject) -> list[str]:
        emails: list[str] = []
        ids = {project.requester_id}
        for m in project.members:
            if m.removed_at is None:
                ids.add(m.user_id)
        for uid in ids:
            email = await self._user_email(uid)
            if email:
                emails.append(email)
        return emails

    async def _user_email(self, user_id: uuid.UUID) -> str | None:
        res = await self.db.execute(select(User.email).where(User.id == user_id))
        return res.scalar_one_or_none()


async def provision_in_background(
    project_id: uuid.UUID, actor_id: uuid.UUID
) -> None:
    """Siapkan resource proyek (repo, database, bucket) di latar belakang.

    Dipanggil sebagai background task setelah approve tahap 1, supaya
    respons ke pengguna tidak menunggu GitHub/PostgreSQL/Silo (bisa 15
    detik lebih). Status proyek sudah `provisioning` saat task berjalan.
    """
    from app.core.database import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        project = await db.get(DeploymentProject, project_id)
        if project is None:
            return
        service = DeploymentService(db)
        try:
            # Batas waktu: satu proses yang menggantung (mis. integrasi
            # eksternal yang tidak merespons) tidak boleh menahan proyek
            # selamanya di status "provisioning".
            await asyncio.wait_for(
                service.provision_resources(project, actor_id=actor_id),
                timeout=PROVISIONING_TIMEOUT_SECONDS,
            )
            project.status = STATUS_REPO_READY
            await service.audit(
                project.id,
                "project",
                "provisioned",
                actor_id,
                str(project.id),
            )
            await service.notify(
                project, "Disetujui", "Repo, database, dan bucket sudah siap."
            )
            await db.commit()
        except Exception as exc:  # noqa: BLE001 — task latar belakang
            logger.exception("Provisioning proyek %s gagal: %s", project.id, exc)
            await _reset_stuck_project(project_id, actor_id, str(exc))


async def _reset_stuck_project(
    project_id: uuid.UUID, actor_id: uuid.UUID | None, error: str
) -> None:
    """Kembalikan proyek yang gagal diprovisioning ke antrean persetujuan.

    Dipakai dengan sesi DB baru: sesi lama bisa saja sudah rusak (mis.
    gagal di tengah flush) sehingga tidak bisa dipakai untuk menulis.
    """
    from app.core.database import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        try:
            project = await db.get(DeploymentProject, project_id)
            if project is None:
                return
            project.status = STATUS_PENDING_APPROVAL
            db.add(
                DeploymentAuditLog(
                    project_id=project.id,
                    entity="project",
                    entity_id=str(project.id),
                    action="provision_failed",
                    actor_id=actor_id,
                    changes={"error": error[:500]},
                )
            )
            await db.commit()
        except Exception:  # noqa: BLE001 — jangan sampai task ikut gagal
            logger.exception("Gagal mengembalikan status proyek %s", project_id)
