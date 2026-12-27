"""Test untuk background monitor health (loop + persistensi state).

Fokus test:
- helper murni (`recipients_from_setting`, `build_transition`)
- satu iterasi monitor: probe -> simpan status -> kirim email
- baseline (observasi pertama) tidak kirim email tapi tetap menyimpan state
- bookkeeping notifikasi (`notified_status`, `last_notified_at`)
- `alert.enabled = false` -> email dimatikan, tapi probe + simpan state tetap jalan
- URL invalid -> status `unknown`, bukan exception
- satu app gagal -> app lain tetap diprobe
- task monitor bisa di-cancel bersih saat shutdown
"""
from __future__ import annotations

import asyncio
import time
import types
import uuid

import pytest

from app.modules.users import health_monitor as hm
from app.modules.users.health_monitor import (
    HealthMonitor,
    build_transition,
    get_alert_recipients,
    recipients_from_setting,
)
from app.modules.users.health_service import HealthResult
from app.modules.users.models import AppHealthState


# --------------------------------------------------------------- helper murni


def test_recipients_from_setting_trims_and_drops_empty():
    assert recipients_from_setting(" a@x.id , , b@y.id ") == ["a@x.id", "b@y.id"]


def test_recipients_from_setting_empty():
    assert recipients_from_setting("") == []


def test_build_transition_down_creates_notification():
    transition = build_transition(
        previous_status="up",
        current_status="down",
        notified_status="up",
        last_notified_at=1_699_999_000,
        now=1_700_000_000,
        cooldown_seconds=300,
        renotify_seconds=21_600,
        notify_recovery=True,
        notify_degraded=True,
    )
    assert transition.action == "notify_down"
    assert transition.should_notify is True
    assert transition.notified_status == "down"


def test_build_transition_baseline_does_not_notify():
    transition = build_transition(
        previous_status=None,
        current_status="down",
        notified_status=None,
        last_notified_at=None,
        now=1_700_000_000,
        cooldown_seconds=300,
        renotify_seconds=21_600,
        notify_recovery=True,
        notify_degraded=True,
    )
    assert transition.action == "none"
    assert transition.should_notify is False


def test_build_transition_recovery_notifies():
    transition = build_transition(
        previous_status="down",
        current_status="up",
        notified_status="down",
        last_notified_at=1_699_999_000,
        now=1_700_000_000,
        cooldown_seconds=300,
        renotify_seconds=21_600,
        notify_recovery=True,
        notify_degraded=True,
    )
    assert transition.action == "notify_recovery"
    assert transition.should_notify is True
    assert transition.notified_status == "up"


def test_build_transition_renotify_keeps_down():
    transition = build_transition(
        previous_status="down",
        current_status="down",
        notified_status="down",
        last_notified_at=1_700_000_000 - 21_601,
        now=1_700_000_000,
        cooldown_seconds=300,
        renotify_seconds=21_600,
        notify_recovery=True,
        notify_degraded=True,
    )
    assert transition.action == "renotify_down"
    assert transition.should_notify is True
    assert transition.notified_status == "down"


# ------------------------------------------------------------- test doubles


class _FakeSession:
    """Session DB palsu — hanya butuh `add()` dan `commit()`."""

    def __init__(self) -> None:
        self.added: list[object] = []
        self.commit_count = 0

    def add(self, obj) -> None:
        self.added.append(obj)

    async def commit(self) -> None:
        self.commit_count += 1

    async def rollback(self) -> None:
        pass

    async def execute(self, *args, **kwargs):  # pragma: no cover - tidak dipakai
        raise AssertionError("execute tidak boleh dipanggil di test ini")


class _FakeSessionCtx:
    def __init__(self, session: _FakeSession) -> None:
        self._session = session

    async def __aenter__(self) -> _FakeSession:
        return self._session

    async def __aexit__(self, *exc) -> bool:
        return False


def _app(name="app-1", host="good.test", health_url=None, health_enabled=True):
    return types.SimpleNamespace(
        id=uuid.uuid4(),
        name=name,
        slug=name,
        app_url=f"http://{host}/",
        health_url=health_url,
        health_path="/health",
        health_timeout_ms=1000,
        health_enabled=health_enabled,
        is_active=True,
    )


def _result(status="up", host="good.test", latency=12, http_status=200, message="OK"):
    return HealthResult(
        status=status,
        latency_ms=latency,
        http_status=http_status,
        message=message,
        target=f"http://{host}/health",
        checked_at=int(time.time()),
    )


@pytest.fixture
def session(monkeypatch):
    fake = _FakeSession()
    monkeypatch.setattr(hm, "AsyncSessionLocal", lambda: _FakeSessionCtx(fake))
    return fake


def _patch_targets(monkeypatch, apps):
    async def loader(_db):
        return list(apps)

    monkeypatch.setattr(hm, "load_health_targets", loader)


def _patch_states(monkeypatch, mapping):
    async def loader(_db, app_id):
        return mapping.get(app_id)

    monkeypatch.setattr(hm, "load_health_state", loader)


def _patch_recipients(monkeypatch, emails):
    async def loader(_db):
        return list(emails)

    monkeypatch.setattr(hm, "get_alert_recipients", loader)


def _patch_policy(monkeypatch, enabled=True):
    monkeypatch.setattr(hm, "get_alert_enabled", lambda: enabled)
    monkeypatch.setattr(hm, "get_alert_renotify_hours", lambda: 6)
    monkeypatch.setattr(hm, "get_alert_notify_recovery", lambda: True)
    monkeypatch.setattr(hm, "get_alert_notify_degraded", lambda: True)


def _patch_probe(monkeypatch, fn):
    monkeypatch.setattr(hm, "probe_health", fn)


# ------------------------------------------------------------- iterasi monitor


async def test_run_once_probes_and_persists_state(monkeypatch, session):
    app = _app()
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    probed = []

    async def fake_probe(target, path, timeout):
        probed.append((target.host, path, timeout))
        return _result("up")

    _patch_probe(monkeypatch, fake_probe)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 0
    assert probed == [("good.test", "/health", 1000)]
    assert len(session.added) == 1
    state = session.added[0]
    assert isinstance(state, AppHealthState)
    assert state.app_id == app.id
    assert state.status == "up"
    assert state.last_checked_at > 0
    assert state.last_changed_at > 0
    assert state.notified_status is None
    assert state.last_notified_at is None


async def test_run_once_baseline_does_not_email_but_saves_state(monkeypatch, session):
    app = _app()
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    async def fake_probe(target, path, timeout):
        return _result("down", http_status=None, message="Connection refused")

    _patch_probe(monkeypatch, fake_probe)

    sent_emails = []

    async def fake_send(**kwargs):
        sent_emails.append(kwargs)
        return True

    monkeypatch.setattr(hm, "send_alert_email", fake_send)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 0
    assert sent_emails == []
    assert len(session.added) == 1
    assert session.added[0].status == "down"


async def test_run_once_email_updates_notified_bookkeeping(monkeypatch, session):
    app = _app()
    now = int(time.time())
    state = AppHealthState(
        app_id=app.id,
        status="up",
        message="OK",
        latency_ms=10,
        http_status=200,
        target="http://good.test/health",
        last_checked_at=now - 600,
        last_changed_at=now - 600,
        last_notified_at=now - 600,
        notified_status="up",
    )
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {app.id: state})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    async def fake_probe(target, path, timeout):
        return _result("down", http_status=None, message="Connection refused")

    _patch_probe(monkeypatch, fake_probe)

    sent_emails = []

    async def fake_send(**kwargs):
        sent_emails.append(kwargs)
        return True

    monkeypatch.setattr(hm, "send_alert_email", fake_send)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 1
    assert len(sent_emails) == 1
    assert sent_emails[0]["to_emails"] == ["ops@x.id"]
    assert sent_emails[0]["subject_name"] == app.name
    assert sent_emails[0]["status"] == "down"
    # Bookkeeping WAJIB di-update hanya kalau email benar-benar terkirim.
    assert state.status == "down"
    assert state.notified_status == "down"
    assert state.last_notified_at >= now


async def test_run_once_failed_email_does_not_update_bookkeeping(monkeypatch, session):
    app = _app()
    now = int(time.time())
    state = AppHealthState(
        app_id=app.id,
        status="up",
        last_checked_at=now - 600,
        last_changed_at=now - 600,
        last_notified_at=now - 600,
        notified_status="up",
    )
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {app.id: state})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    async def fake_probe(target, path, timeout):
        return _result("down", http_status=None, message="Connection refused")

    _patch_probe(monkeypatch, fake_probe)

    async def fake_send(**kwargs):
        return False

    monkeypatch.setattr(hm, "send_alert_email", fake_send)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 0
    assert state.status == "down"
    assert state.notified_status == "up"
    assert state.last_notified_at == now - 600


async def test_run_once_disabled_still_probes_and_persists_state(monkeypatch, session):
    """`alert.enabled=false` mematikan EMAIL saja — probe tetap jalan.

    Status kesehatan harus tetap terisi di DB supaya portal bisa
    menampilkan health tanpa harus menyalakan alert email.
    """
    app = _app()
    _patch_policy(monkeypatch, enabled=False)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    probed = []

    async def fake_probe(target, path, timeout):
        probed.append(target.host)
        return _result("up")

    _patch_probe(monkeypatch, fake_probe)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 0
    assert probed == ["good.test"]
    assert len(session.added) == 1
    assert session.added[0].status == "up"


async def test_run_once_invalid_url_is_unknown_not_exception(monkeypatch, session):
    app = _app(health_url="ftp://bad-host")
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    async def fake_probe(*args, **kwargs):
        raise AssertionError("tidak boleh probe URL invalid")

    _patch_probe(monkeypatch, fake_probe)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 0
    assert len(session.added) == 1
    assert session.added[0].status == "unknown"
    assert "tidak valid" in session.added[0].message


async def test_run_one_app_failure_does_not_stop_other_apps(monkeypatch, session):
    bad = _app(name="bad", host="bad.test")
    good = _app(name="good", host="good.test")
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [bad, good])
    _patch_states(monkeypatch, {})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    async def fake_probe(target, path, timeout):
        if target.host == "bad.test":
            raise RuntimeError("boom")
        return _result("up")

    _patch_probe(monkeypatch, fake_probe)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 0
    assert len(session.added) == 2
    by_app = {s.app_id: s for s in session.added}
    assert by_app[bad.id].status == "unknown"
    assert "boom" in by_app[bad.id].message
    assert by_app[good.id].status == "up"


async def test_run_once_updates_existing_state_fields(monkeypatch, session):
    app = _app()
    now = int(time.time())
    state = AppHealthState(
        app_id=app.id,
        status="up",
        message="OK",
        latency_ms=10,
        http_status=200,
        target="http://good.test/health",
        last_checked_at=now - 600,
        last_changed_at=now - 600,
    )
    _patch_policy(monkeypatch)
    _patch_targets(monkeypatch, [app])
    _patch_states(monkeypatch, {app.id: state})
    _patch_recipients(monkeypatch, ["ops@x.id"])

    async def fake_probe(target, path, timeout):
        return _result("degraded", http_status=500, message="HTTP 500")

    _patch_probe(monkeypatch, fake_probe)

    async def fake_send(**kwargs):
        return True

    monkeypatch.setattr(hm, "send_alert_email", fake_send)

    monitor = HealthMonitor()
    sent = await monitor.run_once()

    assert sent == 1
    assert state.status == "degraded"
    assert state.http_status == 500
    assert state.message == "HTTP 500"
    assert state.last_checked_at >= now
    assert state.last_changed_at >= now
    assert state.notified_status == "degraded"


# --------------------------------------------------------------- loop & cancel


async def test_monitor_stop_cancels_task_cleanly(monkeypatch):
    monkeypatch.setattr(hm, "get_alert_interval_minutes", lambda: 5)

    monitor = HealthMonitor()

    async def noop():
        return 0

    monkeypatch.setattr(monitor, "run_once", noop)

    monitor.start()
    task = monitor._task
    assert task is not None
    await asyncio.sleep(0)

    await monitor.stop()

    assert task.done()
    assert monitor._task is None


async def test_monitor_start_is_idempotent(monkeypatch):
    monkeypatch.setattr(hm, "get_alert_interval_minutes", lambda: 5)

    monitor = HealthMonitor()

    async def noop():
        return 0

    monkeypatch.setattr(monitor, "run_once", noop)

    monitor.start()
    first = monitor._task
    monitor.start()
    assert monitor._task is first

    await monitor.stop()


async def test_run_forever_survives_run_once_error(monkeypatch):
    monkeypatch.setattr(hm, "get_alert_interval_minutes", lambda: 5)

    calls = []

    async def boom():
        calls.append(1)
        raise RuntimeError("run_once gagal")

    monitor = HealthMonitor()
    monkeypatch.setattr(monitor, "run_once", boom)

    monitor.start()
    await asyncio.sleep(0.05)
    assert monitor._task is not None
    assert not monitor._task.done(), "loop harus tetap hidup meski run_once error"

    await monitor.stop()


async def test_stop_without_start_is_noop():
    monitor = HealthMonitor()
    await monitor.stop()
    assert monitor._task is None


# ------------------------------------------------------------------ recipients


async def test_get_alert_recipients_prefers_configured(monkeypatch):
    monkeypatch.setattr(
        hm, "get_runtime_value", lambda key, default=None: "ops@x.id"
    )

    async def loader(_db):
        return ["admin@x.id"]

    monkeypatch.setattr(hm, "_load_sysadmin_emails", loader)

    assert await get_alert_recipients(object()) == ["ops@x.id"]


async def test_get_alert_recipients_falls_back_to_sysadmin(monkeypatch):
    monkeypatch.setattr(hm, "get_runtime_value", lambda key, default=None: "")

    async def loader(_db):
        return ["admin@x.id"]

    monkeypatch.setattr(hm, "_load_sysadmin_emails", loader)

    assert await get_alert_recipients(object()) == ["admin@x.id"]


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(pytest.main([__file__, "-v"]))
