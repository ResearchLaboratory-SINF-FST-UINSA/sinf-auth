"""Test untuk aturan transisi alert (pure) + pengirim email notifikasi.

Aturan transisi harus deterministik: waktu selalu di-inject lewat
parameter `now`, tidak pernah `time.time()` di dalam logika.
"""
import pytest

from app.core import email as email_module
from app.modules.users import health_monitor as hm
from app.modules.users.health_monitor import (
    ACTION_DEGRADED,
    ACTION_DOWN,
    ACTION_NONE,
    ACTION_RECOVERY,
    ACTION_RENOTIFY,
    decide_alert_action,
)

NOW = 1_700_000_000


# --------------------------------------------------------------- aturan dasar


def test_first_observation_is_baseline_no_email():
    assert decide_alert_action(None, "down", None, None, NOW) == ACTION_NONE


def test_first_observation_healthy_is_baseline_no_email():
    assert decide_alert_action(None, "up", None, None, NOW) == ACTION_NONE


def test_up_to_down_notifies():
    assert decide_alert_action("up", "down", "up", NOW - 1000, NOW) == ACTION_DOWN


def test_down_to_up_notifies_recovery():
    assert decide_alert_action("down", "up", "down", NOW - 1000, NOW) == ACTION_RECOVERY


def test_up_to_degraded_notifies():
    assert decide_alert_action("up", "degraded", "up", NOW - 1000, NOW) == ACTION_DEGRADED


def test_degraded_to_down_notifies():
    assert decide_alert_action("degraded", "down", "degraded", NOW - 1000, NOW) == ACTION_DOWN


def test_degraded_to_up_does_not_notify():
    """Perbaikan parsial (degraded -> up) bukan recovery, tidak kirim email."""
    assert decide_alert_action("degraded", "up", "degraded", NOW - 1000, NOW) == ACTION_NONE


def test_same_status_no_action():
    assert decide_alert_action("down", "down", "down", NOW - 1000, NOW) == ACTION_NONE


def test_same_status_healthy_no_action():
    assert decide_alert_action("up", "up", "up", NOW - 1000, NOW) == ACTION_NONE


def test_same_status_degraded_no_action():
    assert decide_alert_action("degraded", "degraded", "degraded", NOW - 1000, NOW) == ACTION_NONE


def test_cooldown_suppresses_new_alert():
    assert decide_alert_action("up", "down", "up", NOW - 60, NOW, cooldown_seconds=300) == ACTION_NONE


def test_cooldown_suppresses_degraded_alert():
    assert (
        decide_alert_action("up", "degraded", "up", NOW - 60, NOW, cooldown_seconds=300)
        == ACTION_NONE
    )


def test_renotify_after_interval_while_still_down():
    assert (
        decide_alert_action("down", "down", "down", NOW - 21601, NOW, renotify_seconds=21600)
        == ACTION_RENOTIFY
    )


def test_no_renotify_before_interval():
    assert (
        decide_alert_action("down", "down", "down", NOW - 3600, NOW, renotify_seconds=21600)
        == ACTION_NONE
    )


def test_recovery_can_be_disabled():
    assert (
        decide_alert_action("down", "up", "down", NOW - 1000, NOW, notify_recovery=False)
        == ACTION_NONE
    )


def test_degraded_can_be_disabled():
    assert (
        decide_alert_action("up", "degraded", "up", NOW - 1000, NOW, notify_degraded=False)
        == ACTION_NONE
    )


def test_degraded_disabled_still_allows_down():
    assert (
        decide_alert_action("degraded", "down", "degraded", NOW - 1000, NOW, notify_degraded=False)
        == ACTION_DOWN
    )


def test_unknown_status_does_not_notify():
    assert decide_alert_action("up", "unknown", "up", NOW - 1000, NOW) == ACTION_NONE


def test_down_without_previous_notification_is_sent_once():
    """Outage yang belum pernah dinotifikasi -> harus dikirim (dibatasi cooldown)."""
    assert decide_alert_action("down", "down", None, None, NOW) == ACTION_DOWN


def test_down_without_previous_notification_respects_cooldown():
    assert (
        decide_alert_action("down", "down", None, NOW - 60, NOW, cooldown_seconds=300)
        == ACTION_NONE
    )


def test_unknown_previous_status_to_down_notifies():
    assert decide_alert_action("unknown", "down", "unknown", NOW - 1000, NOW) == ACTION_DOWN


def test_decide_is_deterministic():
    args = ("up", "down", "up", NOW - 1000, NOW)
    assert decide_alert_action(*args) == decide_alert_action(*args)


# ------------------------------------------------------- helper runtime policy


def test_runtime_policy_uses_runtime_config(monkeypatch):
    monkeypatch.setattr(hm, "get_alert_renotify_hours", lambda: 2)
    monkeypatch.setattr(hm, "get_alert_notify_recovery", lambda: False)
    monkeypatch.setattr(hm, "get_alert_notify_degraded", lambda: True)
    policy = hm.runtime_alert_policy()
    assert policy["renotify_seconds"] == 7200
    assert policy["notify_recovery"] is False
    assert policy["notify_degraded"] is True
    assert policy["cooldown_seconds"] == hm.DEFAULT_COOLDOWN_SECONDS


# ---------------------------------------------------------------- pengirim email


def _alert_kwargs():
    return dict(
        subject_name="Portal SIA",
        status="down",
        previous_status="up",
        target="http://portal-sia.local/health",
        message="Connection refused",
        latency_ms=None,
        occurred_at=NOW,
        down_count=2,
    )


async def test_send_alert_email_skipped_when_disabled(monkeypatch):
    sent = []

    async def fake(**kwargs):
        sent.append(kwargs)

    monkeypatch.setattr(email_module, "send_health_alert_email", fake)
    monkeypatch.setattr(hm, "get_alert_enabled", lambda: False)
    monkeypatch.setattr(hm, "get_alert_emails", lambda: ["ops@example.com"])

    ok = await hm.send_alert_email(**_alert_kwargs())
    assert ok is False
    assert sent == []


async def test_send_alert_email_skipped_when_no_recipient(monkeypatch):
    sent = []

    async def fake(**kwargs):
        sent.append(kwargs)

    monkeypatch.setattr(email_module, "send_health_alert_email", fake)
    monkeypatch.setattr(hm, "get_alert_enabled", lambda: True)
    monkeypatch.setattr(hm, "get_alert_emails", lambda: [])

    ok = await hm.send_alert_email(**_alert_kwargs())
    assert ok is False
    assert sent == []


async def test_send_alert_email_sends_and_returns_true(monkeypatch):
    sent = []

    async def fake(**kwargs):
        sent.append(kwargs)

    monkeypatch.setattr(email_module, "send_health_alert_email", fake)
    monkeypatch.setattr(hm, "get_alert_enabled", lambda: True)
    monkeypatch.setattr(hm, "get_alert_emails", lambda: ["ops@example.com"])

    ok = await hm.send_alert_email(**_alert_kwargs())
    assert ok is True
    assert len(sent) == 1
    assert sent[0]["to_emails"] == ["ops@example.com"]
    assert sent[0]["subject_name"] == "Portal SIA"


async def test_send_alert_email_swallows_smtp_error(monkeypatch):
    async def boom(**kwargs):
        raise RuntimeError("smtp down")

    monkeypatch.setattr(email_module, "send_health_alert_email", boom)
    monkeypatch.setattr(hm, "get_alert_enabled", lambda: True)
    monkeypatch.setattr(hm, "get_alert_emails", lambda: ["ops@example.com"])

    ok = await hm.send_alert_email(**_alert_kwargs())
    assert ok is False


def test_alert_status_label_for_action():
    assert hm.alert_status_for_action(hm.ACTION_DOWN) == "down"
    assert hm.alert_status_for_action(hm.ACTION_DEGRADED) == "degraded"
    assert hm.alert_status_for_action(hm.ACTION_RECOVERY) == "up"
    assert hm.alert_status_for_action(hm.ACTION_RENOTIFY) == "renotify"


async def test_send_health_alert_email_builds_indonesian_subject(monkeypatch):
    captured = {}

    async def fake_send(message, **kwargs):
        captured["message"] = message
        captured["kwargs"] = kwargs

    monkeypatch.setattr(email_module.aiosmtplib, "send", fake_send)
    monkeypatch.setattr(email_module, "get_smtp_host", lambda: "smtp.local")
    monkeypatch.setattr(email_module, "get_smtp_port", lambda: 587)
    monkeypatch.setattr(email_module, "get_smtp_user", lambda: "u")
    monkeypatch.setattr(email_module, "get_smtp_pass", lambda: "p")
    monkeypatch.setattr(email_module, "get_smtp_secure", lambda: False)
    monkeypatch.setattr(email_module, "get_smtp_from_name", lambda: "SINF")
    monkeypatch.setattr(email_module, "get_smtp_from_email", lambda: "no-reply@sinf.local")

    await email_module.send_health_alert_email(
        to_emails=["ops@example.com"],
        portal_name="SINF Portal",
        subject_name="Portal SIA",
        status="down",
        previous_status="up",
        target="http://portal-sia.local/health",
        message="Connection refused",
        latency_ms=150,
        occurred_at=NOW,
        down_count=2,
    )

    message = captured["message"]
    assert "SINF Portal" in message["Subject"]
    assert "Portal SIA" in message["Subject"]
    assert message["To"] == "ops@example.com"
    body = message.get_body(preferencelist=("plain",)).get_content()
    assert "up" in body and "down" in body
    assert "Connection refused" in body
    assert "http://portal-sia.local/health" in body
    assert captured["kwargs"]["hostname"] == "smtp.local"


async def test_send_health_alert_email_no_recipient_is_noop(monkeypatch):
    async def fake_send(*args, **kwargs):  # pragma: no cover - tidak boleh dipanggil
        raise AssertionError("SMTP tidak boleh dipanggil tanpa penerima")

    monkeypatch.setattr(email_module.aiosmtplib, "send", fake_send)
    await email_module.send_health_alert_email(
        to_emails=[],
        portal_name="SINF Portal",
        subject_name="Portal SIA",
        status="down",
        previous_status="up",
        target="http://portal-sia.local/health",
        message="Connection refused",
        latency_ms=None,
        occurred_at=NOW,
        down_count=0,
    )


async def test_send_health_alert_email_renotify_subject(monkeypatch):
    captured = {}

    async def fake_send(message, **kwargs):
        captured["message"] = message

    monkeypatch.setattr(email_module.aiosmtplib, "send", fake_send)
    monkeypatch.setattr(email_module, "get_smtp_host", lambda: "smtp.local")
    monkeypatch.setattr(email_module, "get_smtp_port", lambda: 587)
    monkeypatch.setattr(email_module, "get_smtp_user", lambda: "u")
    monkeypatch.setattr(email_module, "get_smtp_pass", lambda: "p")
    monkeypatch.setattr(email_module, "get_smtp_secure", lambda: False)
    monkeypatch.setattr(email_module, "get_smtp_from_name", lambda: "SINF")
    monkeypatch.setattr(email_module, "get_smtp_from_email", lambda: "no-reply@sinf.local")

    await email_module.send_health_alert_email(
        to_emails=["ops@example.com"],
        portal_name="SINF Portal",
        subject_name="Portal SIA",
        status="renotify",
        previous_status="down",
        target="http://portal-sia.local/health",
        message="Connection refused",
        latency_ms=None,
        occurred_at=NOW,
        down_count=1,
    )
    assert "MASIH MATI" in captured["message"]["Subject"]
    body = captured["message"].get_body(preferencelist=("plain",)).get_content()
    assert "masih mati" in body


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(pytest.main([__file__, "-v"]))
