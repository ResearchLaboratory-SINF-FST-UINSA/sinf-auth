import time
from email.message import EmailMessage
from html import escape

import aiosmtplib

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


# Label subjek per status (bahasa Indonesia).
ALERT_SUBJECT_LABELS = {
    "down": "APLIKASI MATI",
    "degraded": "GANGUANGAN",
    "up": "APLIKASI PULIH",
    "renotify": "MASIH MATI",
}


async def send_health_alert_email(
    *,
    to_emails: list[str],
    portal_name: str,
    subject_name: str,
    status: str,
    previous_status: str | None,
    target: str,
    message: str,
    latency_ms: int | None,
    occurred_at: int,
    down_count: int,
    portal_url: str | None = None,
) -> None:
    """Kirim notifikasi email saat status kesehatan aplikasi berubah.

    `status` adalah label status yang ditampilkan (`down`, `degraded`,
    `up`, atau `renotify`). Caller (monitor) yang menangani exception
    supaya kegagalan SMTP tidak menghentikan monitoring.
    """
    if not to_emails:
        return

    label = ALERT_SUBJECT_LABELS.get(status, "PERUBAHAN STATUS")
    timestamp = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(occurred_at))
    prev_label = previous_status or "tidak diketahui"
    latency_label = f"{latency_ms} ms" if latency_ms is not None else "-"
    # Status "renotify" ditampilkan sebagai "down (masih mati)".
    status_label = "down (masih mati)" if status == "renotify" else status

    message_obj = EmailMessage()
    message_obj["From"] = f"{get_smtp_from_name()} <{get_smtp_from_email()}>"
    message_obj["To"] = ", ".join(to_emails)
    message_obj["Subject"] = f"[{portal_name}] {label} — {subject_name}"

    text_lines = [
        f"Status aplikasi {subject_name} berubah: {prev_label} -> {status_label}.",
        "",
        f"Aplikasi  : {subject_name}",
        f"Target    : {target}",
        f"Pesan     : {message}",
        f"Latency   : {latency_label}",
        f"Waktu     : {timestamp}",
        f"Aplikasi lain yang sedang mati: {down_count}",
    ]
    if portal_url:
        text_lines.append(f"Detail    : {portal_url}")
    text_lines.append("")
    text_lines.append(
        f"Email ini dikirim otomatis oleh sistem monitoring {portal_name}. "
        "Balasan email ini tidak diproses."
    )
    message_obj.set_content("\n".join(text_lines))

    # Nilai dinamis di-escape supaya karakter HTML dari data aplikasi
    # tidak merusak tampilan (atau menyisipkan markup).
    e_subject = escape(subject_name)
    e_prev = escape(prev_label)
    e_status = escape(status_label)
    e_target = escape(target)
    e_message = escape(message)
    e_latency = escape(latency_label)
    e_timestamp = escape(timestamp)
    e_portal = escape(portal_name)
    link_html = (
        f'<p style="margin-top:16px;"><a href="{escape(portal_url)}">Lihat detail di portal</a></p>'
        if portal_url
        else ""
    )

    html_content = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
        <h2 style="color: #2b3a4a; margin: 0 0 12px;">{label}: {e_subject}</h2>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #444;">
            <tr><td style="padding: 6px 0; width: 140px; color: #888;">Status</td><td style="padding: 6px 0;"><b>{e_prev} &rarr; {e_status}</b></td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Target</td><td style="padding: 6px 0;">{e_target}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Pesan</td><td style="padding: 6px 0;">{e_message}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Latency</td><td style="padding: 6px 0;">{e_latency}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Waktu</td><td style="padding: 6px 0;">{e_timestamp}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">App lain mati</td><td style="padding: 6px 0;">{down_count}</td></tr>
        </table>
        {link_html}
        <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0 12px 0;" />
        <p style="color: #999; font-size: 11px;">Email otomatis dari sistem monitoring {e_portal}. Balasan email ini tidak diproses.</p>
    </div>
    """
    message_obj.add_alternative(html_content, subtype="html")

    is_secure = get_smtp_secure()
    await aiosmtplib.send(
        message_obj,
        hostname=get_smtp_host(),
        port=get_smtp_port(),
        username=get_smtp_user(),
        password=get_smtp_pass(),
        start_tls=not is_secure,
        use_tls=is_secure,
    )


async def send_project_email(
    to_emails: list[str], subject: str, body: str
) -> None:
    """Notifikasi generik modul App Deployment.

    Dipakai untuk event siklus hidup proyek (disetujui, ditolak, deploy sukses,
    disuspend). Caller yang menangani exception supaya kegagalan SMTP tidak
    menghentikan alur bisnis.
    """
    if not to_emails:
        return

    portal = get_app_name()
    message_obj = EmailMessage()
    message_obj["From"] = f"{get_smtp_from_name()} <{get_smtp_from_email()}>"
    message_obj["To"] = ", ".join(to_emails)
    message_obj["Subject"] = f"[{portal}] {subject}"

    message_obj.set_content(
        f"{body}\n\n"
        f"---\n"
        f"Email ini dikirim otomatis oleh sistem {portal}.\n"
        "Balasan email ini tidak diproses."
    )

    e_subject = escape(subject)
    e_body = escape(body)
    e_portal = escape(portal)
    html_content = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
        <h2 style="color: #2b3a4a; margin: 0 0 12px;">{e_subject}</h2>
        <p style="color: #444; font-size: 13px; line-height: 1.6; white-space: pre-line;">{e_body}</p>
        <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0 12px 0;" />
        <p style="color: #999; font-size: 11px;">Email otomatis dari sistem {e_portal}. Balasan email ini tidak diproses.</p>
    </div>
    """
    message_obj.add_alternative(html_content, subtype="html")

    is_secure = get_smtp_secure()
    await aiosmtplib.send(
        message_obj,
        hostname=get_smtp_host(),
        port=get_smtp_port(),
        username=get_smtp_user(),
        password=get_smtp_pass(),
        start_tls=not is_secure,
        use_tls=is_secure,
    )