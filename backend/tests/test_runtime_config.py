from app.core import runtime_config


def test_get_alert_emails_splits_and_trims(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "a@x.id, b@y.id ,")
    assert runtime_config.get_alert_emails() == ["a@x.id", "b@y.id"]


def test_get_alert_emails_empty_returns_empty_list(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "")
    assert runtime_config.get_alert_emails() == []


def test_get_alert_interval_minutes_int(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "7")
    assert runtime_config.get_alert_interval_minutes() == 7


# --- Nilai dari DB arrive sebagai string mentah (kolom TEXT). ---------------
# Lihat `runtime_config._read_cache`: value dikembalikan apa adanya tanpa
# coercion, jadi "false" harus di-parse eksplisit (pola `get_smtp_secure`).


def test_get_alert_enabled_parses_string_false(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "false")
    assert runtime_config.get_alert_enabled() is False


def test_get_alert_enabled_parses_string_true(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "true")
    assert runtime_config.get_alert_enabled() is True


def test_get_alert_notify_recovery_parses_string_false(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "false")
    assert runtime_config.get_alert_notify_recovery() is False


def test_get_alert_notify_degraded_parses_string_false(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "false")
    assert runtime_config.get_alert_notify_degraded() is False


def test_get_alert_interval_minutes_accepts_float_string(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "5.0")
    assert runtime_config.get_alert_interval_minutes() == 5


def test_get_alert_interval_minutes_invalid_falls_back_to_default(monkeypatch):
    monkeypatch.setattr(runtime_config, "get_runtime_value", lambda key, default: "bukan-angka")
    assert runtime_config.get_alert_interval_minutes() == runtime_config.settings.ALERT_INTERVAL_MINUTES


# --- Key alert.* harus live-update dari DB, jadi harus ada di LIVE_FIELDS ----
# `hydrate_from_db` hanya memuat key yang terdaftar di LIVE_FIELDS.


def test_alert_keys_are_live_fields():
    expected = {
        "alert.enabled": "ALERT_ENABLED",
        "alert.emails": "ALERT_EMAILS",
        "alert.interval_minutes": "ALERT_INTERVAL_MINUTES",
        "alert.renotify_hours": "ALERT_RENOTIFY_HOURS",
        "alert.notify_recovery": "ALERT_NOTIFY_RECOVERY",
        "alert.notify_degraded": "ALERT_NOTIFY_DEGRADED",
    }
    for key, attr in expected.items():
        assert runtime_config.LIVE_FIELDS.get(key) == attr
