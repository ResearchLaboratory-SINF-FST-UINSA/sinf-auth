import aiosmtplib
from email.message import EmailMessage

from app.core.runtime_config import (
    get_app_name,
    get_smtp_from_name,
    get_smtp_from_email,
    get_smtp_reply_to_name,
    get_smtp_host,
    get_smtp_port,
    get_smtp_user,
    get_smtp_pass,
    get_smtp_secure,
)


async def send_otp_email(to_email: str, otp_code: str, purpose: str = "Aktivasi Akun"):
    app_name = get_app_name()
    message = EmailMessage()
    message["From"] = f"{get_smtp_from_name()} <{get_smtp_from_email()}>"
    message["To"] = to_email
    
    # 1. Format Subjek Diubah: Angka di awal agar mudah dideteksi OS (Android/iOS)
    message["Subject"] = f"{otp_code} adalah kode verifikasi {app_name} Anda - {purpose}"

    # 2. Fallback Plain Text: Dideklarasikan pertama untuk lolos filter spam
    message.set_content(
        f"Gunakan kode OTP berikut untuk melanjutkan proses {purpose}:\n\n"
        f"{otp_code}\n\n"
        f"Kode ini berlaku selama 15 menit. Jangan bagikan kode ini kepada siapa pun.\n\n"
        f"Anda menerima email ini karena meminta kode verifikasi di {app_name}. "
        f"Jika Anda tidak merasa meminta kode ini, abaikan email ini."
    )

    # 3. HTML Content
    html_content = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
        
        <!-- Preheader: Muncul di preview inbox Gmail, tidak terlihat saat email dibuka -->
        <div style="display: none; max-height: 0px; overflow: hidden;">
            Gunakan kode OTP {otp_code} untuk {purpose} di {app_name}. Jangan bagikan kode ini.
        </div>

        <h2 style="color: #2b3a4a; text-align: center;">Verifikasi Identitas {app_name}</h2>
        <p>Gunakan kode OTP berikut untuk melanjutkan proses <b>{purpose}</b>:</p>
        
        <div style="background-color: #f4f6f8; padding: 15px; text-align: center; border-radius: 6px; margin: 20px 0;">
            <span style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #1a73e8;">{otp_code}</span>
        </div>
        
        <p style="color: #666; font-size: 13px;">Kode ini berlaku selama 15 menit. Jangan bagikan kode ini kepada siapa pun.</p>
        
        <!-- Footer: Penjelasan transaksional wajib untuk anti-spam -->
        <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;" />
        <p style="color: #999; font-size: 11px; text-align: center;">
            Anda menerima email ini karena permintaan {purpose} di {app_name}.<br>
            Jika Anda tidak merasa meminta kode ini, abaikan email ini.
        </p>
    </div>
    """
    
    # Tambahkan HTML sebagai alternatif (Multipart email)
    message.add_alternative(html_content, subtype="html")

    is_secure = get_smtp_secure()

    await aiosmtplib.send(
        message,
        hostname=get_smtp_host(),
        port=get_smtp_port(),
        username=get_smtp_user(),
        password=get_smtp_pass(),
        start_tls=not is_secure, 
        use_tls=is_secure        
    )