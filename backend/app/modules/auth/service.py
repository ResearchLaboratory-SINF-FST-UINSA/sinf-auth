import logging
import random
import time
import httpx
import re
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.core.keycloak_admin import keycloak_admin
from app.common.exceptions import AppException
from app.common.http import safe_json_dict
from app.modules.users.repository import UserRepository
from app.modules.users.models import EmailVerification, Role, UserRole, StudentProfile
from app.modules.auth.schemas import RegisterRequest, ConfirmPasswordReset
from app.core.email import send_otp_email

logger = logging.getLogger(__name__)

class AuthService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.user_repo = UserRepository(db)

    async def login_bff(self, username: str, password: str) -> dict:
        data = {
            "client_id": settings.KEYCLOAK_CLIENT_ID,
            "grant_type": "password",
            "username": username,
            "password": password,
            "scope": "openid profile email",
        }
        if settings.KEYCLOAK_CLIENT_SECRET:
            data["client_secret"] = settings.KEYCLOAK_CLIENT_SECRET

        async with httpx.AsyncClient() as client:
            res = await client.post(
                settings.token_endpoint,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"}
            )
        if res.status_code != 200:
            err = safe_json_dict(res)
            detail = err.get("error_description") or err.get("error")
            if not detail:
                detail = f"Autentikasi gagal (HTTP {res.status_code})"
            raise AppException(detail, 401)
        return safe_json_dict(res)

    async def register(self, payload: RegisterRequest) -> dict:
        # Cek duplikasi di DB lokal
        if await self.user_repo.get_by_email(payload.email):
            raise AppException("Email sudah terdaftar", 400)
        
        name_parts = payload.full_name.split(" ", 1)
        first_name = name_parts[0]
        last_name = name_parts[1] if len(name_parts) > 1 else first_name

        # 1. Daftarkan ke Keycloak (dengan Error Handling jika user sudah ada di Keycloak)
        try:
            keycloak_id = await keycloak_admin.create_user(
                username=payload.username,
                email=payload.email,
                first_name=first_name,
                last_name=last_name,
                password=payload.password
            )
        except Exception as e:
            # Jika user sudah ada di Keycloak, lempar pesan error yang ramah ke pengguna
            logger.error("Gagal membuat user di Keycloak: %s", str(e))
            raise AppException("Username atau Email sudah terdaftar di Keycloak/SSO", 400)

        # 2. Simpan ke database lokal
        user = await self.user_repo.create({
            "keycloak_id": keycloak_id,
            "username": payload.username,
            "email": payload.email,
            "full_name": payload.full_name,
            "phone": payload.phone,
            "status": "PENDING_VERIFICATION",
            "is_email_verified": False
        })

        # 3. Generate OTP verifikasi email
        otp = str(random.randint(100000, 999999))
        await self.user_repo.create_otp(user.id, payload.email, otp, "EMAIL_VERIFICATION")
        
        await send_otp_email(to_email=payload.email, otp_code=otp, purpose="Registrasi Akun")
        # Logika SMTP kirim email dijalankan di sini
        return {"message": "Registrasi berhasil, silakan cek email untuk kode OTP", "user_id": str(user.id)}

    async def request_password_reset(self, email: str) -> dict:
        user = await self.user_repo.get_by_email(email)
        if not user:
            # Tetap return success response agar tidak terjadi user enumeration
            return {"message": "Jika email terdaftar, kode OTP reset password telah dikirim"}

        otp = str(random.randint(100000, 999999))
        await self.user_repo.create_otp(user.id, email, otp, "PASSWORD_RESET")
        # Logika SMTP kirim email dijalankan di sini
        await send_otp_email(to_email=email, otp_code=otp, purpose="Reset Password")
        return {"message": "Kode OTP reset password telah dikirim"}

    async def confirm_password_reset(self, payload: ConfirmPasswordReset) -> dict:
        user = await self.user_repo.get_by_email(payload.email)
        if not user:
            raise AppException("Permintaan reset password tidak valid", 400)

        otp_record = await self.user_repo.get_valid_otp(user.id, payload.otp_code, "PASSWORD_RESET")
        if not otp_record:
            raise AppException("Kode OTP salah atau telah kadaluarsa", 400)

        # 1. Reset password di Keycloak
        await keycloak_admin.reset_password(user.keycloak_id, payload.new_password)

        # 2. Tandai OTP hangus
        otp_record.is_used = True
        await self.db.commit()

        return {"message": "Password berhasil diperbarui. Silakan login kembali."}

    async def resend_otp(self, email: str, purpose: str) -> dict:
        """Kirim ulang OTP aktivasi akun atau reset password.

        - Untuk `purpose=register`: hanya untuk user yang belum
          `is_email_verified`. Pesan selalu generik (jangan bocor status).
        - Untuk `purpose=reset`: kirim OTP baru tanpa peduli status aktif
          user; user yang ingin reset biasanya belum login.
        - Anti-enumeration: kalau email tidak ada, return pesan sukses
          tanpa kirim apa-apa.
        """
        # Validasi purpose di awal agar tidak salah tipe OTP.
        if purpose not in ("register", "reset"):
            raise AppException("Tujuan OTP tidak valid (pakai 'register' atau 'reset')", 400)

        user = await self.user_repo.get_by_email(email)
        if not user:
            # Anti-enumeration: balas pesan generik tanpa kirim email.
            return {"message": "Jika email terdaftar, OTP baru akan dikirim."}

        if purpose == "register":
            if user.is_email_verified:
                return {"message": "Akun sudah terverifikasi, silakan login."}
            otp_type = "EMAIL_VERIFICATION"
            purpose_label = "Aktivasi Akun"
        else:
            otp_type = "PASSWORD_RESET"
            purpose_label = "Reset Password"

        # Hanguskan OTP lama yang masih aktif, supaya tidak ada 2 kode valid
        # bareng (mencegah kebingungan user yang pakai kode lama).
        await self.user_repo.invalidate_active_otps(user.id, otp_type)

        otp = str(random.randint(100000, 999999))
        await self.user_repo.create_otp(user.id, email, otp, otp_type)
        await send_otp_email(to_email=email, otp_code=otp, purpose=purpose_label)
        return {"message": "OTP baru telah dikirim ke email Anda."}
    async def verify_registration_otp(self, email: str, otp_code: str) -> dict:
        # 1. Cari user berdasarkan email
        user = await self.user_repo.get_by_email(email)
        if not user:
            raise AppException("User tidak ditemukan", 404)

        if user.is_email_verified:
            return {"message": "Akun sudah terverifikasi sebelumnya, silakan login"}

        # 2. Validasi kode OTP
        otp_record = await self.user_repo.get_valid_otp(user.id, otp_code, "EMAIL_VERIFICATION")
        if not otp_record:
            raise AppException("Kode OTP tidak valid atau sudah kadaluarsa", 400)

        # 3. Tandai OTP hangus & aktifkan user
        otp_record.is_used = True
        user.is_email_verified = True
        user.status = "ACTIVE"

        # Sinkronisasi status email terverifikasi & bersihkan required actions di Keycloak
        await keycloak_admin.activate_user(user.keycloak_id)

        # 4. Deteksi Role Berdasarkan Domain Email
        # Contoh: 07020121001@uinsa.ac.id -> Mahasiswa
        normalized_email = email.strip().lower()
        student_match = re.match(r"^(\d{11})@(?:student\.)?uinsa\.ac\.id$", normalized_email)
        lecturer_match = re.match(r"^[a-z0-9._%+-]+@uinsa\.ac\.id$", normalized_email)

        if student_match:
            role_code = "SINF_Role_Mahasiswa"
            nim = student_match.group(1)
            # Inisialisasi profil mahasiswa jika belum ada
            existing_profile = await self.db.execute(
                select(StudentProfile).where(StudentProfile.user_id == user.id)
            )
            if not existing_profile.scalar_one_or_none():
                # Estimasi tahun angkatan dari 2 digit atau 4 digit depan NIM (sesuaikan pola prodi)
                batch_year = int("20" + nim[4:6]) if len(nim) >= 6 else 2024
                student_profile = StudentProfile(
                    user_id=user.id,
                    nim=nim,
                    study_program="Sistem Informasi",
                    batch_year=batch_year
                )
                self.db.add(student_profile)

        elif lecturer_match:
            role_code = "SINF_Role_Dosen"
        else:
            role_code = "SINF_Role_TamuUmum"

        # 5. Pasang Role di Database Lokal & Keycloak
        role_res = await self.db.execute(select(Role).where(Role.code == role_code))
        role = role_res.scalar_one_or_none()

        if role:
            # Sync ke Keycloak jika keycloak_group_id terdefinisi
            if role.keycloak_group_id:
                try:
                    await keycloak_admin.add_user_to_group(user.keycloak_id, role.keycloak_group_id)
                except Exception as e:
                    # Log error sync Keycloak jika diperlukan
                    pass

            # Catat mapping role di user_roles
            user_role = UserRole(
                user_id=user.id,
                role_id=role.id,
                assigned_by=user.id
            )
            self.db.add(user_role)

        await self.db.commit()

        return {
            "message": "Verifikasi OTP berhasil, akun aktif",
            "assigned_role": role_code
        }