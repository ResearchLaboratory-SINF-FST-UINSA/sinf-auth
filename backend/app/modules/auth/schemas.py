from pydantic import BaseModel, EmailStr

class LoginRequest(BaseModel):
    username: str
    password: str

class RegisterRequest(BaseModel):
    username: str
    email: EmailStr
    password: str
    full_name: str
    phone: str | None = None

class RequestPasswordReset(BaseModel):
    email: EmailStr

class ConfirmPasswordReset(BaseModel):
    email: EmailStr
    otp_code: str
    new_password: str

class VerifyOTPRequest(BaseModel):
    email: EmailStr
    otp_code: str

class ClaimRoleRequest(BaseModel):
    role_id: str
    reason: str | None = None
    supporting_doc_url: str | None = None

class RefreshRequest(BaseModel):
    refresh_token: str

class ResendOtpRequest(BaseModel):
    """Request untuk kirim ulang OTP. `purpose` membedakan antara aktivasi
    akun (setelah register) vs reset password (kalau user ingin kode baru)."""
    email: EmailStr
    purpose: str  # "register" | "reset"


class LogoutRequest(BaseModel):
    """Request logout. Field opsional agar FE boleh logout bahkan kalau
    refresh_token sudah tidak ada di store (mis. setelah tab lain clear)."""
    refresh_token: str | None = None
    # Path FE tujuan setelah logout selesai. Dipakai oleh backend untuk
    # membangun `post_logout_redirect_uri`. Wajib path relatif agar tidak
    # jadi open-redirect.
    next: str | None = None