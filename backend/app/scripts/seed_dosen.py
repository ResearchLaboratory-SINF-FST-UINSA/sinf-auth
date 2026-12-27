"""Seed daftar dosen ke Keycloak + database lokal.

Data diambil dari PRD `catatan/prd-app-deployment-final.md` (daftar dosen
FST UINSA). Untuk tiap dosen:

- Akun Keycloak dibuat dengan **username = NIP** dan **password = 6 digit
  pertama NIP** (tanpa OTP/verifikasi email — akun langsung aktif).
- User diberi group `SINF_Role_Dosen` supaya JWT-nya membawa role Dosen.
- Baris `users`, `employee_profiles` (NIP, tipe Dosen), dan `user_roles`
  dibuat di database lokal.

Idempoten: dosen yang sudah ada dilewati, tidak diduplikasi.

Cara pakai (dari direktori backend):

    python -m app.scripts.seed_dosen
    python -m app.scripts.seed_dosen --dry-run   # hanya memeriksa, tidak menulis
"""
from __future__ import annotations

import asyncio
import logging
import re

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.keycloak_admin import keycloak_admin
from app.core.logging import configure_logging
# Impor `User` lebih dulu: `DeploymentMember` punya relationship ke `User`,
# dan mapper SQLAlchemy butuh kelas itu sudah terdaftar.
from app.modules.users.models import User  # noqa: F401
from app.modules.users.models import EmployeeProfile, Role, UserRole

logger = logging.getLogger(__name__)

ROLE_CODE = "SINF_Role_Dosen"
EMPLOYEE_TYPE = "Dosen"
DEPARTMENT = "Sistem Informasi"

# (NIP, nama lengkap, email)
DOSEN: tuple[tuple[str, str, str], ...] = (
    ("197909272014032001", "Dwi Rolliawati, S.T., M.T.", "dwi_roll@uinsa.ac.id"),
    ("197911132014031001", "Dr.Eng. Anang Kunaefi, S.Kom., M.Kom.", "akunaefi@uinsa.ac.id"),
    ("197607032008011014", "Dr. Yusuf Amrozi, S.T., M.MT.", "yusuf.amrozi@uinsa.ac.id"),
    ("196605141992032001", "Prof. Imas Maesaroh, M.Lib., Ph.D.", ""),
    ("197905182014031001", "Bayu Adhi Nugroho, Ph.D.", "bayu@uinsa.ac.id"),
    ("198808302014031001", "Dr. Moch Yasin, S.Kom., M.Kom., M.B.A.", "moch.yasin@uinsa.ac.id"),
    ("197901292014031002", "Dr. M. Khusnu Milad, S.T., M.MT.", "m.milad@uinsa.ac.id"),
    ("198403232014031002", "Noor Wahyudi, S.Kom., M.Kom.", "n.wahyudi@uinsa.ac.id"),
    ("198604272014031004", "Mujib Ridwan, S.Kom., M.T.", "mujibrw@uinsa.ac.id"),
    ("199001202014031003", "Ahmad Yusuf, S.Kom., M.Kom.", "ahmadyusuf@uinsa.ac.id"),
    ("197906092014031002", "Khalid, S.Kom., M.Kom.", "khalid@uinsa.ac.id"),
    ("198810262014031003", "Dr. Achmad Teguh Wibowo, M.T.", "atw@uinsa.ac.id"),
    ("198403072014031001", "Muhammad Andik Izzuddin, M.T.", "andik@uinsa.ac.id"),
    ("198808132014031001", "Faris Mushlihul Amin, S.Kom., M.Kom.", "faris@uinsa.ac.id"),
    ("198207212014032001", "Indri Sudanawati Rozas, S.Kom., M.Kom.", "indrisrozas@uinsa.ac.id"),
    ("198011082014031002", "Dr. Ilham, S.Kom, M.Kom", "ilham@uinsa.ac.id"),
    ("199012282020121010", "Subhan Nooriansyah, S.Kom., M.Kom.", "subhan.nooriansyah@uinsa.ac.id"),
    ("198702082014032003", "Nita Yalina, S.Kom., M.MT, Ph.D.", "nitayalina@uinsa.ac.id"),
    ("199206042020122015", "Yunita Ardilla, S.Kom., M.MT.", "yunita.ardilla@uinsa.ac.id"),
    ("198110142014031002", "Andhy Permadi, S.T., M.Kom.", "andhy@uinsa.ac.id"),
)

# Jabatan akademik di depan nama tidak perlu masuk firstName Keycloak.
_TITLE_RE = re.compile(
    r"^(?:Dr\.?|Prof\.?|Dra\.?|Drs\.?|Ir\.?|H\.?|Hj\.?)\s*", re.IGNORECASE
)


def split_name(full_name: str) -> tuple[str, str]:
    """Pisahkan nama menjadi (firstName, lastName) untuk Keycloak.

    Nama gelar di depan dibuang; gelar di belakang (S.T., M.Kom.) tetap
    disimpan di lastName supaya nama lengkap tampil utuh.
    """
    name = _TITLE_RE.sub("", full_name).strip()
    if "," in name:
        first, _, last = name.partition(",")
        return first.strip(), last.strip()
    parts = name.split()
    if len(parts) == 1:
        return name, ""
    return parts[0], " ".join(parts[1:])


def default_email(nip: str, email: str) -> str:
    """Email wajib unik di tabel `users`. Yang tidak punya email resmi
    memakai alamat berbasis NIP di domain UINSA."""
    return email or f"{nip}@uinsa.ac.id"


async def seed(dry_run: bool = False) -> dict:
    created_kc = 0
    reused_kc = 0
    created_db = 0
    updated_db = 0
    failed: list[dict] = []

    async with AsyncSessionLocal() as db:
        res = await db.execute(select(Role).where(Role.code == ROLE_CODE))
        role = res.scalar_one_or_none()
        if role is None:
            raise RuntimeError(f"Role {ROLE_CODE} tidak ada di tabel roles")
        if not role.keycloak_group_id:
            raise RuntimeError(f"Role {ROLE_CODE} tidak punya keycloak_group_id")

        for nip, full_name, raw_email in DOSEN:
            email = default_email(nip, raw_email)
            password = nip[:6]
            try:
                found = await keycloak_admin.find_user(username=nip)
                if found is None:
                    if dry_run:
                        created_kc += 1
                        kc_id = f"(baru: {nip})"
                    else:
                        first, last = split_name(full_name)
                        try:
                            kc_id = await keycloak_admin.create_user(
                                username=nip,
                                email=email,
                                first_name=first,
                                last_name=last,
                                password=password,
                            )
                        except Exception:  # noqa: BLE001
                            # Email mungkin sudah dipakai akun Keycloak lain.
                            existing = await keycloak_admin.find_user(email=email)
                            if not existing:
                                raise
                            kc_id = existing["id"]
                        # Bypass verifikasi: langsung aktif & email terverifikasi.
                        await keycloak_admin.activate_user(kc_id)
                        created_kc += 1
                else:
                    kc_id = found["id"]
                    reused_kc += 1

                if not dry_run and not str(kc_id).startswith("("):
                    await keycloak_admin.add_user_to_group(
                        kc_id, role.keycloak_group_id
                    )

                # --- database lokal ---
                res = await db.execute(select(User).where(User.username == nip))
                user = res.scalar_one_or_none()
                if user is None:
                    created_db += 1
                    if dry_run:
                        continue
                    user = User(
                        keycloak_id=kc_id,
                        username=nip,
                        email=email,
                        full_name=full_name,
                        user_type="Internal",
                        status="ACTIVE",
                        is_email_verified=True,
                    )
                    db.add(user)
                    await db.flush()
                else:
                    updated_db += 1
                    if dry_run:
                        continue
                    user.keycloak_id = kc_id
                    user.email = email
                    user.full_name = full_name
                    user.status = "ACTIVE"
                    user.is_email_verified = True

                res = await db.execute(
                    select(EmployeeProfile).where(EmployeeProfile.user_id == user.id)
                )
                profile = res.scalar_one_or_none()
                if profile is None:
                    db.add(
                        EmployeeProfile(
                            user_id=user.id,
                            nip=nip,
                            type=EMPLOYEE_TYPE,
                            department=DEPARTMENT,
                        )
                    )
                else:
                    profile.nip = nip
                    profile.type = EMPLOYEE_TYPE
                    profile.department = DEPARTMENT

                res = await db.execute(
                    select(UserRole).where(
                        UserRole.user_id == user.id, UserRole.role_id == role.id
                    )
                )
                user_role = res.scalar_one_or_none()
                if user_role is None:
                    db.add(
                        UserRole(
                            user_id=user.id,
                            role_id=role.id,
                            assigned_by=user.id,
                        )
                    )
                else:
                    user_role.is_active = True
                    user_role.revoked_at = None

                await db.commit()
            except Exception as exc:  # noqa: BLE001
                await db.rollback()
                logger.exception("Gagal seed %s (%s)", nip, full_name)
                failed.append({"nip": nip, "name": full_name, "error": str(exc)[:200]})

    return {
        "keycloak_created": created_kc,
        "keycloak_reused": reused_kc,
        "db_created": created_db,
        "db_updated": updated_db,
        "failed": failed,
    }


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser(description="Seed daftar dosen")
    parser.add_argument("--dry-run", action="store_true", help="tidak menulis")
    args = parser.parse_args()

    configure_logging()
    logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)
    summary = asyncio.run(seed(dry_run=args.dry_run))
    print(
        "dosen: keycloak baru={keycloak_created} reuse={keycloak_reused} | "
        "db baru={db_created} update={db_updated} | gagal={failed_count}".format(
            failed_count=len(summary["failed"]), **summary
        )
    )
    for row in summary["failed"]:
        print(f"  GAGAL {row['nip']} {row['name']}: {row['error']}")
    return 1 if summary["failed"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
