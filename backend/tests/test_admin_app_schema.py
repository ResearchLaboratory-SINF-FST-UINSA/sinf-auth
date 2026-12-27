"""Validasi schema konfigurasi health per aplikasi (admin apps).

Cakupan:
- Default field health pada `AppCreate`.
- Validasi `health_url` (harus http/https + punya host).
- Validasi `health_path` (harus diawali `/`).
- Validasi `health_timeout_ms` (harus > 0 dan <= 120000).
- `AppUpdate` bersifat partial (field yang tidak dikirim tidak ikut).
- Nilai `health_timeout_ms` tetap bertipe int saat diteruskan ke model DB.
"""
import pydantic
import pytest

from app.modules.admin.schemas import AppCreate, AppUpdate


def _base(**kwargs):
    data = {"name": "A", "slug": "a", "app_url": "http://a.local"}
    data.update(kwargs)
    return data


# --- Default ---------------------------------------------------------------

def test_app_create_defaults():
    app = AppCreate(**_base())
    assert app.health_enabled is True
    assert app.health_path == "/health"
    assert app.health_timeout_ms == 5000
    assert app.health_url is None


def test_app_create_accepts_health_url():
    app = AppCreate(**_base(health_url="http://10.0.0.5:8080/health"))
    assert app.health_url == "http://10.0.0.5:8080/health"


def test_app_create_health_enabled_false_allows_empty_url():
    app = AppCreate(**_base(health_enabled=False, health_url=None))
    assert app.health_enabled is False
    assert app.health_url is None


# --- Validasi health_url ---------------------------------------------------

@pytest.mark.parametrize(
    "bad_url",
    ["file:///etc/passwd", "ftp://x", "bukan-url", "http://", "https://"],
)
def test_app_create_rejects_invalid_health_url(bad_url):
    with pytest.raises(pydantic.ValidationError):
        AppCreate(**_base(health_url=bad_url))


def test_app_create_rejects_blank_host_url():
    with pytest.raises(pydantic.ValidationError):
        AppCreate(**_base(health_url="http://   "))


# --- Validasi health_path --------------------------------------------------

@pytest.mark.parametrize("bad_path", ["health", "api/health", ""])
def test_app_create_rejects_health_path_without_leading_slash(bad_path):
    with pytest.raises(pydantic.ValidationError):
        AppCreate(**_base(health_path=bad_path))


def test_app_create_accepts_health_path_with_leading_slash():
    app = AppCreate(**_base(health_path="/api/health"))
    assert app.health_path == "/api/health"


# --- Validasi health_timeout_ms --------------------------------------------

@pytest.mark.parametrize("bad_timeout", [0, -1, 120_001, 10**9])
def test_app_create_rejects_out_of_range_timeout(bad_timeout):
    with pytest.raises(pydantic.ValidationError):
        AppCreate(**_base(health_timeout_ms=bad_timeout))


@pytest.mark.parametrize("ok_timeout", [1, 500, 5_000, 120_000])
def test_app_create_accepts_valid_timeout(ok_timeout):
    app = AppCreate(**_base(health_timeout_ms=ok_timeout))
    assert app.health_timeout_ms == ok_timeout


def test_app_update_rejects_out_of_range_timeout():
    with pytest.raises(pydantic.ValidationError):
        AppUpdate(health_timeout_ms=120_001)


def test_app_update_rejects_invalid_health_url():
    with pytest.raises(pydantic.ValidationError):
        AppUpdate(health_url="ftp://x")


def test_app_update_rejects_health_path_without_leading_slash():
    with pytest.raises(pydantic.ValidationError):
        AppUpdate(health_path="health")


# --- Partial update --------------------------------------------------------

def test_app_update_is_partial():
    payload = AppUpdate(health_enabled=False)
    dumped = payload.model_dump(exclude_unset=True)
    assert dumped == {"health_enabled": False}
    # Field yang tidak dikirim bernilai None di model dan TIDAK ikut
    # payload ke DB (router pakai exclude_unset=True).
    assert payload.health_path is None
    assert payload.health_timeout_ms is None


def test_app_update_allows_clearing_health_url():
    payload = AppUpdate(health_url="")
    assert payload.health_url is None


# --- Integrasi ke model DB -------------------------------------------------

def test_health_timeout_ms_is_int_for_db_model():
    """Router admin menyimpan app via `ExternalApplication(**payload.model_dump())`,
    jadi `health_timeout_ms` harus tetap integer (bukan string)."""
    app = AppCreate(**_base(health_timeout_ms=7500))
    dumped = app.model_dump()
    assert isinstance(dumped["health_timeout_ms"], int)
    assert dumped["health_timeout_ms"] == 7500
    assert isinstance(dumped["health_enabled"], bool)
    assert isinstance(dumped["health_path"], str)


# --- Integrasi router (tanpa DB sungguhan) ---------------------------------

class _FakeResult:
    def __init__(self, value=None):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


class _FakeSession:
    """AsyncSession palsu untuk menguji handler router admin."""

    def __init__(self, existing=None):
        self.added = []
        self.committed = False
        self.existing = existing

    async def execute(self, *args, **kwargs):
        return _FakeResult(None)

    async def get(self, *args, **kwargs):
        return self.existing

    def add(self, obj):
        self.added.append(obj)

    async def commit(self):
        self.committed = True

    async def refresh(self, obj):
        return None


@pytest.mark.asyncio
async def test_router_create_app_persists_int_timeout():
    from app.modules.admin.router import create_app

    db = _FakeSession()
    payload = AppCreate(**_base(health_timeout_ms=7500, health_url="http://a.local/health"))
    await create_app(payload, db)

    assert len(db.added) == 1
    stored = db.added[0]
    assert stored.health_timeout_ms == 7500
    assert isinstance(stored.health_timeout_ms, int)
    assert stored.health_path == "/health"
    assert stored.health_enabled is True
    assert stored.health_url == "http://a.local/health"


@pytest.mark.parametrize(
    "bad_url",
    ["http://host:notaport/", "http://", "https://", "http://   "],
)
def test_app_create_rejects_malformed_health_url(bad_url):
    with pytest.raises(pydantic.ValidationError):
        AppCreate(**_base(health_url=bad_url))


@pytest.mark.parametrize(
    "field", ["health_enabled", "health_path", "health_timeout_ms"]
)
def test_app_update_rejects_explicit_null_for_not_null_columns(field):
    """Kolom NOT NULL di DB — update eksplisit null harus 422, bukan 500."""
    with pytest.raises(pydantic.ValidationError):
        AppUpdate(**{field: None})


@pytest.mark.asyncio
async def test_router_update_app_is_partial():
    """Router pakai `model_dump(exclude_unset=True)` → field yang tidak
    dikirim tidak boleh menimpa nilai existing di DB."""
    from types import SimpleNamespace

    from app.modules.admin.router import update_app

    existing = SimpleNamespace(
        health_enabled=True,
        health_url="http://old.local",
        health_path="/health",
        health_timeout_ms=5000,
        name="A",
        subdomain=None,
        host=None,
        port=None,
        slug="a",
        id="app-1",
        app_url="",
        cloudflare_record_id=None,
        tunnel_status="none",
    )
    db = _FakeSession(existing=existing)
    payload = AppUpdate(health_enabled=False)
    await update_app(existing.id if hasattr(existing, "id") else "app-1", payload, db)

    assert existing.health_enabled is False
    # Tidak dikirim → tetap nilai lama.
    assert existing.health_url == "http://old.local"
    assert existing.health_path == "/health"
    assert existing.health_timeout_ms == 5000
