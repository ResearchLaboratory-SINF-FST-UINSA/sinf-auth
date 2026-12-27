import time
from types import SimpleNamespace

import pytest

from app.modules.users import router as users_router
from app.modules.users.health_service import HealthResult, health_cache


def _app(id="app-1", roles=(), health_enabled=True, health_url=None, app_url="https://example.test/"):
    allowed_roles = [SimpleNamespace(role=SimpleNamespace(code=code)) for code in roles]
    return SimpleNamespace(
        id=id,
        name=id,
        slug=id,
        app_url=app_url,
        icon_url=None,
        display_order=0,
        version="v1.0.0",
        short_description="deskripsi singkat",
        full_description="deskripsi lengkap",
        health_enabled=health_enabled,
        health_url=health_url,
        health_path="/health",
        health_timeout_ms=1000,
        allowed_roles=allowed_roles,
    )


def _state(app_id, status="up", latency_ms=12, http_status=200, message="OK", checked_at=None):
    """Baris `app_health_states` (dipopolasi background monitor)."""
    return SimpleNamespace(
        app_id=app_id,
        status=status,
        latency_ms=latency_ms,
        http_status=http_status,
        message=message,
        target="https://example.test/health",
        last_checked_at=checked_at if checked_at is not None else int(time.time()),
    )


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self

    def all(self):
        return self._rows


class _FakeDb:
    """Fake `db.execute` yang mengembalikan baris berbeda per panggilan.

    Urutan panggilan pada `get_apps_health`:
      1. daftar aplikasi yang bisa diakses (role filter),
      2. baris `app_health_states` untuk aplikasi-aplikasi itu.
    """

    def __init__(self, *row_sets):
        self._row_sets = list(row_sets)

    async def execute(self, query):
        if not self._row_sets:
            return _FakeResult([])
        return _FakeResult(self._row_sets.pop(0))


@pytest.fixture(autouse=True)
def _clear_cache():
    health_cache.invalidate()
    yield
    health_cache.invalidate()


# ---------------------------------------------------------------- role codes


def test_user_role_codes_merges_realm_and_groups():
    codes = users_router._user_role_codes(
        {"realm_access": {"roles": ["admin"]}, "groups": ["/mahasiswa"]}
    )
    assert codes == {"admin", "mahasiswa"}


def test_user_role_codes_handles_missing_claims():
    assert users_router._user_role_codes({}) == set()
    assert users_router._user_role_codes({"groups": None, "realm_access": None}) == set()


# ------------------------------------------------------------- accessible apps


async def test_accessible_apps_default_deny():
    apps = [
        _app(id="public", roles=[]),
        _app(id="mine", roles=["mahasiswa"]),
        _app(id="other", roles=["dosen"]),
    ]
    user = {"groups": ["/mahasiswa"]}
    result = await users_router._accessible_apps(_FakeDb(apps), user)
    assert [a.id for a in result] == ["mine"]


async def test_accessible_apps_default_allow_includes_public_apps():
    apps = [
        _app(id="public", roles=[]),
        _app(id="mine", roles=["mahasiswa"]),
        _app(id="other", roles=["dosen"]),
    ]
    user = {"groups": ["/mahasiswa"]}
    result = await users_router._accessible_apps(_FakeDb(apps), user, default_allow=True)
    assert [a.id for a in result] == ["public", "mine"]


# ------------------------------------------------- endpoint /apps/health (DB)


async def test_health_reads_status_from_db(monkeypatch):
    """Endpoint tidak boleh probe — status diambil dari `app_health_states`."""

    async def fake_probe(*args, **kwargs):
        raise AssertionError("endpoint tidak boleh mem-probe aplikasi")

    monkeypatch.setattr(users_router, "probe_health", fake_probe)

    app = _app(id="app-1", roles=["mahasiswa"])
    out = await users_router.get_apps_health(
        current_user={"groups": ["/mahasiswa"]},
        db=_FakeDb([app], [_state("app-1", status="up", latency_ms=12)]),
    )
    assert set(out.keys()) == {"checked_at", "results"}
    assert isinstance(out["checked_at"], int)
    assert len(out["results"]) == 1
    item = out["results"][0]
    assert set(item.keys()) == {
        "app_id",
        "status",
        "latency_ms",
        "http_status",
        "message",
        "target",
        "checked_at",
    }
    assert item["app_id"] == "app-1"
    assert item["status"] == "up"
    assert item["latency_ms"] == 12
    assert item["http_status"] == 200


async def test_health_without_state_row_is_unknown():
    app = _app(id="app-1", roles=["mahasiswa"])
    out = await users_router.get_apps_health(
        current_user={"groups": ["/mahasiswa"]},
        db=_FakeDb([app], []),
    )
    item = out["results"][0]
    assert item["status"] == "unknown"
    assert item["http_status"] is None
    assert item["checked_at"] == 0


async def test_health_reports_degraded_state_from_db():
    app = _app(id="app-1", roles=["mahasiswa"])
    out = await users_router.get_apps_health(
        current_user={"groups": ["/mahasiswa"]},
        db=_FakeDb([app], [_state("app-1", status="degraded", http_status=500, message="HTTP 500")]),
    )
    item = out["results"][0]
    assert item["status"] == "degraded"
    assert item["message"] == "HTTP 500"


async def test_health_empty_when_no_accessible_apps():
    out = await users_router.get_apps_health(
        current_user={"groups": ["/mahasiswa"]},
        db=_FakeDb([]),
    )
    assert out == {"checked_at": 0, "results": []}


async def test_health_only_returns_apps_accessible_by_role():
    apps = [
        _app(id="mine", roles=["mahasiswa"]),
        _app(id="other", roles=["dosen"]),
    ]
    out = await users_router.get_apps_health(
        current_user={"groups": ["/mahasiswa"]},
        db=_FakeDb(apps, [_state("mine")]),
    )
    assert [i["app_id"] for i in out["results"]] == ["mine"]


# ----------------------- probe live (DI NONAKTIFKAN, dipakai sebagai referensi)


async def test_live_probe_response_shape(monkeypatch):
    async def fake_probe(target, path, timeout):
        return HealthResult(
            status="up",
            latency_ms=12,
            http_status=200,
            message="OK",
            target="https://example.test/health",
            checked_at=int(time.time()),
        )

    monkeypatch.setattr(users_router, "probe_health", fake_probe)
    out = await users_router._probe_apps_health_live(
        [_app(id="app-1", roles=["mahasiswa"])], refresh=False
    )
    assert set(out.keys()) == {"checked_at", "results"}
    item = out["results"][0]
    assert item["app_id"] == "app-1"
    assert item["status"] == "up"
    assert item["http_status"] == 200


async def test_live_probe_disabled_is_unknown_and_not_probed(monkeypatch):
    called = []

    async def fake_probe(*args, **kwargs):
        called.append(args)
        raise AssertionError("tidak boleh probe")

    monkeypatch.setattr(users_router, "probe_health", fake_probe)
    out = await users_router._probe_apps_health_live(
        [_app(id="app-1", roles=["mahasiswa"], health_enabled=False)], refresh=False
    )
    item = out["results"][0]
    assert item["status"] == "unknown"
    assert item["message"] == "Pemeriksaan health dimatikan"
    assert item["http_status"] is None
    assert not called


async def test_live_probe_invalid_url_is_unknown_not_error(monkeypatch):
    async def fake_probe(*args, **kwargs):
        raise AssertionError("tidak boleh probe")

    monkeypatch.setattr(users_router, "probe_health", fake_probe)
    out = await users_router._probe_apps_health_live(
        [_app(id="app-1", roles=["mahasiswa"], health_url="ftp://bad-host")], refresh=False
    )
    item = out["results"][0]
    assert item["status"] == "unknown"
    assert "URL health tidak valid" in item["message"]


async def test_live_probe_error_does_not_break_other_apps(monkeypatch):
    async def fake_probe(target, path, timeout):
        if "bad" in target.host:
            raise RuntimeError("boom")
        return HealthResult(
            status="up",
            latency_ms=5,
            http_status=200,
            message="OK",
            target="https://good.test/health",
            checked_at=int(time.time()),
        )

    monkeypatch.setattr(users_router, "probe_health", fake_probe)
    out = await users_router._probe_apps_health_live(
        [
            _app(id="bad", roles=["mahasiswa"], health_url="https://bad.test/"),
            _app(id="good", roles=["mahasiswa"], health_url="https://good.test/"),
        ],
        refresh=False,
    )
    by_id = {i["app_id"]: i for i in out["results"]}
    assert by_id["bad"]["status"] == "unknown"
    assert "boom" in by_id["bad"]["message"]
    assert by_id["good"]["status"] == "up"


async def test_live_probe_uses_cache_when_refresh_false(monkeypatch):
    calls = []

    async def fake_probe(*args, **kwargs):
        calls.append(args)
        raise AssertionError("tidak boleh probe")

    monkeypatch.setattr(users_router, "probe_health", fake_probe)
    health_cache.put(
        "app-1",
        HealthResult(
            status="degraded",
            latency_ms=7,
            http_status=500,
            message="HTTP 500",
            target="https://example.test/health",
            checked_at=123,
        ),
    )
    out = await users_router._probe_apps_health_live(
        [_app(id="app-1", roles=["mahasiswa"])], refresh=False
    )
    item = out["results"][0]
    assert item["status"] == "degraded"
    assert item["checked_at"] == 123
    assert not calls


async def test_live_probe_refresh_bypasses_cache(monkeypatch):
    calls = []

    async def fake_probe(target, path, timeout):
        calls.append(target.host)
        return HealthResult(
            status="up",
            latency_ms=5,
            http_status=200,
            message="OK",
            target="https://example.test/health",
            checked_at=int(time.time()),
        )

    monkeypatch.setattr(users_router, "probe_health", fake_probe)
    health_cache.put(
        "app-1",
        HealthResult(
            status="degraded",
            latency_ms=7,
            http_status=500,
            message="HTTP 500",
            target="https://example.test/health",
            checked_at=123,
        ),
    )
    out = await users_router._probe_apps_health_live(
        [_app(id="app-1", roles=["mahasiswa"])], refresh=True
    )
    assert out["results"][0]["status"] == "up"
    assert calls == ["example.test"]
