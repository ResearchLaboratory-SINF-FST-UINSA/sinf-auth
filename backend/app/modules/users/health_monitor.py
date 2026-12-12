"""Background monitor kesehatan aplikasi + aturan transisi alert.

Modul ini berisi dua hal yang berdiri sendiri:

1. `decide_alert_action` — fungsi PURE yang memutuskan apakah perlu
   mengirim email berdasarkan status lama → status baru, cooldown, dan
   interval renotify. Tidak ada I/O, tidak ada DB, tidak ada jam sistem:
   waktu selalu di-inject lewat parameter `now` supaya deterministik dan
   bisa diuji tanpa `sleep`.

2. `send_alert_email` — pembungkus pengiriman email alert. Mengambil
   daftar penerima dari runtime config (bisa diubah admin lewat UI tanpa
   restart) dan tidak pernah melempar error keluar: kegagalan SMTP
   tidak boleh menghentikan monitor.
"""
from __future__ import annotations

import logging

from app.core import email as email_module
from app.core.runtime_config import (
    get_alert_emails,
    get_alert_enabled,
    get_alert_notify_degraded,
    get_alert_notify_recovery,
    get_alert_renotify_hours,
    get_app_name,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Konstanta action
# ---------------------------------------------------------------------------

ACTION_NONE = "none"
ACTION_DOWN = "notify_down"
ACTION_DEGRADED = "notify_degraded"
ACTION_RECOVERY = "notify_recovery"
ACTION_RENOTIFY = "renotify_down"

#: Cooldown default antar email untuk aplikasi yang sama (detik).
DEFAULT_COOLDOWN_SECONDS = 300

#: Status sehat yang dipakai seluruh sistem.
STATUS_UP = "up"
STATUS_DEGRADED = "degraded"
STATUS_DOWN = "down"
STATUS_UNKNOWN = "unknown"


def _action_to_email_status(action: str) -> str:
    """Terjemahkan action ke label status yang dipakai template email."""
    return {
        ACTION_DOWN: STATUS_DOWN,
        ACTION_DEGRADED: STATUS_DEGRADED,
        ACTION_RECOVERY: STATUS_UP,
        ACTION_RENOTIFY: "renotify",
    }.get(action, action)


def alert_status_for_action(action: str) -> str:
    """Status yang ditampilkan di email untuk sebuah action."""
    return _action_to_email_status(action)


# ---------------------------------------------------------------------------
# Aturan transisi (PURE)
# ---------------------------------------------------------------------------

def decide_alert_action(
    previous_status: str | None,
    current_status: str,
    notified_status: str | None,
    last_notified_at: int | None,
    now: int,
    *,
    cooldown_seconds: int = DEFAULT_COOLDOWN_SECONDS,
    renotify_seconds: int = 21_600,
    notify_recovery: bool = True,
    notify_degraded: bool = True,
) -> str:
    """Tentukan action alert untuk satu iterasi monitoring.

    Parameter:
        previous_status: status hasil observasi sebelumnya. `None` berarti
            observasi pertama (baseline) → tidak ada email sama sekali.
        current_status: status hasil observasi sekarang
            (`up` | `degraded` | `down` | `unknown`).
        notified_status: status terakhir yang **sudah** dinotifikasi lewat
            email (None kalau belum pernah).
        last_notified_at: epoch detik notifikasi email terakhir (None kalau
            belum pernah). Dipakai untuk cooldown & renotify.
        now: epoch detik "sekarang" — di-inject, bukan jam sistem.

    Return: salah satu konstanta `ACTION_*`.
    """
    # Observasi pertama = baseline, bukan transisi. Tidak ada email supaya
    # monitor yang baru start / restart tidak membanjiri inbox.
    if previous_status is None:
        return ACTION_NONE

    in_cooldown = (
        last_notified_at is not None and (now - last_notified_at) < cooldown_seconds
    )

    # Status tidak berubah dari observasi sebelumnya.
    if current_status == previous_status:
        if current_status != STATUS_DOWN:
            return ACTION_NONE
        # Masih down.
        if notified_status != STATUS_DOWN:
            # Outage ini belum pernah dikonfirmasi lewat email -> kirim,
            # tetap tunduk pada cooldown supaya tidak spam.
            return ACTION_NONE if in_cooldown else ACTION_DOWN
        # Sudah pernah dinotifikasi: renotify hanya setelah interval lama.
        if last_notified_at is not None and (now - last_notified_at) >= renotify_seconds:
            return ACTION_RENOTIFY
        return ACTION_NONE

    # Ada transisi status.
    if current_status == STATUS_DOWN:
        return ACTION_NONE if in_cooldown else ACTION_DOWN

    if current_status == STATUS_DEGRADED:
        if not notify_degraded:
            return ACTION_NONE
        return ACTION_NONE if in_cooldown else ACTION_DEGRADED

    if current_status == STATUS_UP and previous_status == STATUS_DOWN:
        # Recovery. `degraded -> up` bukan recovery (hanya perbaikan
        # parsial) sehingga tidak pernah mengirim email.
        if not notify_recovery:
            return ACTION_NONE
        return ACTION_NONE if in_cooldown else ACTION_RECOVERY

    return ACTION_NONE


def runtime_alert_policy() -> dict:
    """Ambil parameter alert yang live dari runtime config (Admin UI)."""
    renotify_hours = get_alert_renotify_hours()
    try:
        renotify_hours = int(renotify_hours)
    except (TypeError, ValueError):
        renotify_hours = 6
    return {
        "cooldown_seconds": DEFAULT_COOLDOWN_SECONDS,
        "renotify_seconds": max(1, renotify_hours) * 3600,
        "notify_recovery": get_alert_notify_recovery(),
        "notify_degraded": get_alert_notify_degraded(),
    }


# ---------------------------------------------------------------------------
# Pengirim email
# ---------------------------------------------------------------------------

async def send_alert_email(
    *,
    subject_name: str,
    status: str,
    previous_status: str | None,
    target: str,
    message: str,
    latency_ms: int | None,
    occurred_at: int,
    down_count: int,
    portal_url: str | None = None,
    portal_name: str | None = None,
) -> bool:
    """Kirim email alert. Return True kalau terkirim.

    Tidak melempar error: kalau SMTP gagal, error dicatat sebagai warning
    dan fungsi return False — kegagalan email tidak boleh menghentikan
    background monitor.
    """
    if not get_alert_enabled():
        logger.info("Alert email dilewati: alert.enabled = false")
        return False

    to_emails = get_alert_emails()
    if not to_emails:
        logger.info("Alert email dilewati: alert.emails kosong")
        return False

    try:
        await email_module.send_health_alert_email(
            to_emails=to_emails,
            portal_name=portal_name or get_app_name(),
            subject_name=subject_name,
            status=status,
            previous_status=previous_status,
            target=target,
            message=message,
            latency_ms=latency_ms,
            occurred_at=occurred_at,
            down_count=down_count,
            portal_url=portal_url,
        )
    except Exception:
        logger.warning(
            "Gagal mengirim email alert untuk %s (status %s)",
            subject_name,
            status,
            exc_info=True,
        )
        return False

    logger.info("Email alert terkirim ke %d penerima untuk %s", len(to_emails), subject_name)
    return True


__all__ = [
    "ACTION_NONE",
    "ACTION_DOWN",
    "ACTION_DEGRADED",
    "ACTION_RECOVERY",
    "ACTION_RENOTIFY",
    "DEFAULT_COOLDOWN_SECONDS",
    "STATUS_UP",
    "STATUS_DEGRADED",
    "STATUS_DOWN",
    "STATUS_UNKNOWN",
    "alert_status_for_action",
    "decide_alert_action",
    "runtime_alert_policy",
    "send_alert_email",
]
