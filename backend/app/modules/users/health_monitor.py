"""Background monitor kesehatan aplikasi + aturan transisi alert.

Modul ini berisi dua hal yang berdiri sendiri:

1. `decide_alert_action` — fungsi PURE yang memutuskan apakah perlu
   mengirim email berdasarkan status lama → status baru, cooldown, dan
   interval renotify. Tidak ada I/O, tidak ada DB, tidak ada jam sistem:
   waktu selalu di-inject lewat parameter `now` supaya deterministik dan
   bisa diuji tanpa `sleep`.

3. `HealthMonitor` — loop background yang mem-probe semua aplikasi aktif,
   menyimpan status terakhir ke tabel `app_health_states`, lalu memanggil
   aturan transisi di atas dan mengirim email saat memang perlu.
"""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass

from sqlalchemy import select

from app.core import email as email_module
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.runtime_config import (
    get_alert_emails,
    get_alert_enabled,
    get_alert_interval_minutes,
    get_alert_notify_degraded,
    get_alert_notify_recovery,
    get_alert_renotify_hours,
    get_app_name,
    get_runtime_value,
)
from app.modules.users.health_service import (
    HealthResult,
    parse_health_target,
    probe_health,
)
from app.modules.users.models import (
    AppHealthState,
    ExternalApplication,
    Role,
    User,
    UserRole,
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
    to_emails: list[str] | None = None,
) -> bool:
    """Kirim email alert. Return True kalau terkirim.

    Tidak melempar error: kalau SMTP gagal, error dicatat sebagai warning
    dan fungsi return False — kegagalan email tidak boleh menghentikan
    background monitor.

    `to_emails` dipakai oleh background monitor untuk mengoverride daftar
    penerima dari setting (mis. fallback ke email SysAdmin). Kalau None,
    penerima diambil dari `alert.emails` di runtime config.
    """
    if not get_alert_enabled():
        logger.info("Alert email dilewati: alert.enabled = false")
        return False

    recipients = list(to_emails) if to_emails is not None else get_alert_emails()
    if not recipients:
        logger.info("Alert email dilewati: tidak ada penerima")
        return False

    try:
        await email_module.send_health_alert_email(
            to_emails=recipients,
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

    logger.info("Email alert terkirim ke %d penerima untuk %s", len(recipients), subject_name)
    return True


# ---------------------------------------------------------------------------
# Helper transisi + loop monitor
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Transition:
    """Hasil keputusan transisi untuk satu aplikasi pada satu iterasi."""

    action: str
    should_notify: bool
    notified_status: str | None


def recipients_from_setting(raw: str | None) -> list[str]:
    """Parse daftar penerima dari nilai setting (dipisah koma)."""
    return [e.strip() for e in str(raw or "").split(",") if e.strip()]


def build_transition(
    *,
    previous_status: str | None,
    current_status: str,
    notified_status: str | None,
    last_notified_at: int | None,
    now: int,
    cooldown_seconds: int,
    renotify_seconds: int,
    notify_recovery: bool,
    notify_degraded: bool,
) -> Transition:
    """Bungkus `decide_alert_action` jadi objek transisi.

    Logika keputusan TIDAK diduplikasi di sini — murni meneruskan ke
    `decide_alert_action`. `notified_status` adalah status yang AKAN
    dinotifikasi; kalau tidak ada action (tidak ada email), status
    sebelumnya dipertahankan.
    """
    action = decide_alert_action(
        previous_status,
        current_status,
        notified_status,
        last_notified_at,
        now,
        cooldown_seconds=cooldown_seconds,
        renotify_seconds=renotify_seconds,
        notify_recovery=notify_recovery,
        notify_degraded=notify_degraded,
    )
    if action == ACTION_NONE:
        notified = notified_status
    else:
        notified = current_status
    return Transition(
        action=action,
        should_notify=action != ACTION_NONE,
        notified_status=notified,
    )


async def load_health_targets(db) -> list[ExternalApplication]:
    """Ambil aplikasi aktif yang health check-nya diaktifkan."""
    result = await db.execute(
        select(ExternalApplication).where(
            ExternalApplication.is_active.is_(True),
            ExternalApplication.health_enabled.is_(True),
        )
    )
    return list(result.scalars().all())


async def load_health_state(db, app_id) -> AppHealthState | None:
    """Ambil state health terakhir untuk satu aplikasi (kalau ada)."""
    result = await db.execute(
        select(AppHealthState).where(AppHealthState.app_id == app_id)
    )
    return result.scalar_one_or_none()


async def _load_sysadmin_emails(db) -> list[str]:
    """Email user aktif ber-role SysAdmin (fallback penerima alert)."""
    admin_codes = ("SINF_Role_SysAdmin", "admin", "sinf-admin")
    result = await db.execute(
        select(User.email)
        .select_from(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(Role.code.in_(admin_codes))
        .where(UserRole.is_active.is_(True))
        .where(User.deleted_at.is_(None))
        .where(User.is_email_verified.is_(True))
        .distinct()
    )
    return [e for e in result.scalars().all() if e]


async def get_alert_recipients(db) -> list[str]:
    """Daftar penerima email alert.

    Prioritas: `alert.emails` dari runtime config. Kalau kosong, fallback
    ke email SysAdmin yang aktif & terverifikasi.
    """
    raw = get_runtime_value("alert.emails", settings.ALERT_EMAILS)
    configured = recipients_from_setting(raw)
    if configured:
        return configured
    return await _load_sysadmin_emails(db)


class HealthMonitor:
    """Loop background: probe aplikasi aktif, deteksi transisi, kirim email.

    Satu iterasi (`run_once`) dipisah dari loop tak berujung
    (`run_forever`) supaya iterasi bisa diuji tanpa `sleep`/timer.
    """

    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._stop_event: asyncio.Event | None = None

    # -- lifecycle -------------------------------------------------------

    def start(self) -> None:
        """Nyalakan loop monitor (idempotent)."""
        if self._task is not None and not self._task.done():
            return
        self._stop_event = asyncio.Event()
        self._task = asyncio.create_task(self.run_forever())

    async def stop(self) -> None:
        """Matikan loop monitor dengan rapi (cancel + await).

        Error (termasuk `CancelledError` dari cancel yang kita picu)
        ditelan supaya shutdown container tidak menghasilkan traceback.
        """
        if self._stop_event is not None:
            self._stop_event.set()
        task, self._task = self._task, None
        if task is None:
            return
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        except Exception:
            logger.exception("health monitor: error saat shutdown")

    # -- loop ------------------------------------------------------------

    async def run_forever(self) -> None:
        """Loop tanpa akhir: probe -> tunggu interval -> probe -> ..."""
        while True:
            try:
                await self.run_once()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("health monitor: run_once gagal")
            stop_event = self._stop_event
            if stop_event is None:
                return
            interval = max(1, get_alert_interval_minutes()) * 60
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=interval)
                return
            except asyncio.TimeoutError:
                continue

    # -- satu iterasi ---------------------------------------------------

    async def run_once(self) -> int:
        """Probe semua aplikasi sekali. Return jumlah email terkirim.

        Probe + penyimpanan status ke DB (`app_health_states`) selalu jalan,
        apa pun status `alert.enabled`. Email alert hanya dikirim kalau
        alert menyala (dicek di dalam `send_alert_email`). Pemisahan ini
        supaya status kesehatan tetap terisi di DB untuk ditampilkan di
        portal, walau admin mematikan alert email.
        """
        async with AsyncSessionLocal() as db:
            targets = await load_health_targets(db)
            results = await asyncio.gather(
                *(self._probe(app) for app in targets),
                return_exceptions=True,
            )
            recipients = await get_alert_recipients(db)
            now = int(time.time())
            policy = runtime_alert_policy()
            down_count = sum(
                1 for r in results
                if isinstance(r, HealthResult) and r.status == STATUS_DOWN
            )

            sent = 0
            for app, result in zip(targets, results):
                if isinstance(result, BaseException):
                    result = HealthResult(
                        status=STATUS_UNKNOWN,
                        latency_ms=0,
                        http_status=None,
                        message=f"{type(result).__name__}: {result}",
                        target=app.health_url or app.app_url,
                        checked_at=now,
                    )
                try:
                    if await self._process_app(
                        db, app, result, recipients, now, policy, down_count
                    ):
                        sent += 1
                except Exception:
                    logger.exception(
                        "health monitor: gagal memproses app %s", getattr(app, "name", app)
                    )
            await db.commit()
            return sent

    async def _process_app(
        self,
        db,
        app,
        result: HealthResult,
        recipients: list[str],
        now: int,
        policy: dict,
        down_count: int,
    ) -> bool:
        """Simpan status satu aplikasi & (bila perlu) kirim email.

        Return True kalau email benar-benar terkirim.
        """
        state = await load_health_state(db, app.id)
        previous_status = state.status if state is not None else None
        transition = build_transition(
            previous_status=previous_status,
            current_status=result.status,
            notified_status=state.notified_status if state is not None else None,
            last_notified_at=state.last_notified_at if state is not None else None,
            now=now,
            cooldown_seconds=policy["cooldown_seconds"],
            renotify_seconds=policy["renotify_seconds"],
            notify_recovery=policy["notify_recovery"],
            notify_degraded=policy["notify_degraded"],
        )
        changed = previous_status != result.status

        if state is None:
            # Observasi pertama = baseline. Simpan statusnya supaya iterasi
            # berikutnya punya pembanding, tapi jangan kirim email.
            db.add(
                AppHealthState(
                    app_id=app.id,
                    status=result.status,
                    message=result.message,
                    latency_ms=result.latency_ms,
                    http_status=result.http_status,
                    target=result.target,
                    last_checked_at=now,
                    last_changed_at=now,
                    last_notified_at=None,
                    notified_status=None,
                )
            )
            await db.commit()
            return False

        state.status = result.status
        state.message = result.message
        state.latency_ms = result.latency_ms
        state.http_status = result.http_status
        state.target = result.target
        state.last_checked_at = now
        if changed:
            state.last_changed_at = now

        if transition.should_notify and recipients:
            delivered = await send_alert_email(
                to_emails=recipients,
                portal_name=get_app_name(),
                subject_name=app.name,
                status=alert_status_for_action(transition.action),
                previous_status=previous_status,
                target=result.target,
                message=result.message,
                latency_ms=result.latency_ms,
                occurred_at=now,
                down_count=down_count,
                portal_url=None,
            )
            if delivered:
                # Bookkeeping WAJIB: tanpa ini `down -> down` akan mengulang
                # email tiap cooldown, bukan tiap interval renotify.
                state.notified_status = transition.notified_status
                state.last_notified_at = now
                await db.commit()
                return True

        await db.commit()
        return False

    async def _probe(self, app) -> HealthResult:
        """Probe satu aplikasi. Error tidak boleh menghentikan iterasi."""
        raw = app.health_url or app.app_url
        try:
            target = parse_health_target(raw)
        except ValueError as exc:
            return HealthResult(
                status=STATUS_UNKNOWN,
                latency_ms=0,
                http_status=None,
                message=f"URL health tidak valid: {exc}",
                target=raw,
                checked_at=int(time.time()),
            )
        try:
            return await probe_health(
                target, app.health_path or "/health", app.health_timeout_ms or 5000
            )
        except Exception as exc:
            return HealthResult(
                status=STATUS_UNKNOWN,
                latency_ms=0,
                http_status=None,
                message=f"{type(exc).__name__}: {exc}",
                target=raw,
                checked_at=int(time.time()),
            )


#: Singleton modul — dipakai `app.main` untuk start/stop saat lifespan.
health_monitor = HealthMonitor()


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
    "HealthMonitor",
    "Transition",
    "alert_status_for_action",
    "build_transition",
    "decide_alert_action",
    "get_alert_recipients",
    "health_monitor",
    "load_health_state",
    "load_health_targets",
    "recipients_from_setting",
    "runtime_alert_policy",
    "send_alert_email",
]
