# Portal Apps: Health Check + Alerting Email + Preferensi Server + Fix "Aplikasi Hilang" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Halaman daftar aplikasi menampilkan status kesehatan nyata per aplikasi (up/degraded/down), mengirim email notifikasi saat ada aplikasi yang mati, menyimpan preferensi user (kategori/bookmark/urutan) di server, dan tidak lagi menampilkan "tidak ada aplikasi" saat 其实 request-nya gagal.

**Architecture:** Backend menambah service probe health (TCP connect + HTTP GET ke health path), endpoint `GET /api/portal/apps/health` dengan cache TTL, background asyncio task yang memantau transisi status dan mengirim email lewat SMTP yang sudah ada, serta tabel `user_app_preferences` untuk preferensi per user. Frontend mengekstrak daftar aplikasi ke satu komponen bersama (`AppsExplorer`), membaca role secara reaktif dari cookie token, dan menampilkan badge status health + banner error yang jujur.

**Tech Stack:** Backend — FastAPI, SQLAlchemy 2.0 async, Alembic, httpx, aiosmtplib, pytest (dev only). Frontend — React 19, TanStack Query v5, Tailwind v4, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-12-portal-apps-health-preferences-design.md`

## Global Constraints

- Bahasa UI (tombol, label, badge, email) = **Bahasa Indonesia**.
- Copy email subjek: `[<NamaPortal>] APLIKASI MATI — <NamaApp>`, `[<NamaPortal>] GANGUANGAN — <NamaApp>`, `[<NamaPortal>] APLIKASI PULIH — <NamaApp>`, `[<NamaPortal>] MASIH MATI — <NamaApp>`.
- Setting key baru (tabel `settings`, group `monitoring`): `alert.enabled` (boolean, default `true`), `alert.emails` (string, default `""`), `alert.interval_minutes` (number, default `5`), `alert.renotify_hours` (number, default `6`), `alert.notify_recovery` (boolean, default `true`), `alert.notify_degraded` (boolean, default `true`).
- Default kolom health di tabel `external_applications`: `health_enabled=true`, `health_url=NULL`, `health_path='/health'`, `health_timeout_ms=5000`.
- Head Alembic saat ini = `b2c4d6e8f0a1`. Migrasi baru wajib `down_revision = "b2c4d6e8f0a1"`.
- Probe TCP + HTTP: timeout default 5000 ms, HTTP `verify=False` (self-signed di jaringan internal), `follow_redirects=True`.
- Health status: `up` | `degraded` | `down` | `unknown`. Aturan: TCP gagal → `down`; HTTP 2xx/3xx → `up`; HTTP ≥400 → `degraded`; error koneksi setelah TCP sukses → `degraded`.
- Alert: cooldown 300 detik (5 menit), re-notify `down` setelah 21 600 detik (6 jam) — keduanya dihitung dari `alert.interval_minutes`/`alert.renotify_hours`.
- Cache health endpoint: TTL 30 detik per app; query `?refresh=true` melewati cache.
- **Dilarang** memakai `timeout: 1500` lagi di `getPortalApps()` — itu penyebab bug "aplikasi hilang". Timeout minimum yang dipakai: 10 000 ms.
- **Dilarang** mengirim email saat observasi pertama (baseline) — mencegah spam setiap restart/deploy.
- Backend tidak boleh crash kalau SMTP gagal: exception email dicatch dan di-log, loop monitor tetap jalan.
- Pytest hanya untuk backend, dijalankan dari `backend/venv/bin/pytest`. `backend/requirements.txt` **tidak boleh** diubah (venv ikut ter-copy ke image produksi); deps pytest diletakkan di `backend/requirements-dev.txt`.
- Frontend **tidak** memakai test runner baru: server ini Node v20.20.2 dan vitest 5 mensyaratkan Node ≥22. Verifikasi FE = `npx tsc -b` + `npx vite build` + `npx eslint .` + smoke test manual di browser.
- Tidak ada dependensi npm baru. Tidak ada library UI baru (pakai komponen yang sudah ada di `src/components/ui/`).

## Review Focus

Lima kelas kegagalan yang paling mungkin menggigit pengguna — tiap baris harus punya test (backend) atau langkah verifikasi manual (frontend) di task pemiliknya:

1. **Target health写得 salah / kosong** (`health_url` kosong, `app_url` tanpa scheme seperti `10.0.0.5:9000`, `app_url` dengan path yang bukan `/health`) → probe harus tetap menghasilkan status yang masuk akal (`up` untuk TCP yang terbuka, `down` untuk port tertutup), bukan exception 500 yang membanjiri halaman.
2. **Aplikasi yang mati statusnya "up"** karena hanya HTTP yang dicek dan_reverse proxy membalas 200 halaman error → status `degraded`/`down` harus tampil, dan email "APLIKASI MATI" terkirim.
3. **Email bomb** — status berkedip (up→down→up dalam 1 menit) atau restart container → tidak boleh lebih dari satu email per cooldown; restart tidak boleh mengirim email "pulih" palsu.
4. **Role dibaca dari token kedaluwarsa** → daftar aplikasi kosong padahal user punya akses (bug "aplikasi hilang"). Setelah fix, daftar tetap muncul tanpa refresh halaman.
5. **Preferensi bocor antar akun** — user A logout, user B login di browser yang sama → kategori/bookmark/urutan user B tidak boleh ikut membawa data user A, dan preferensi lama user A tidak boleh hilang.

## File Structure

**Backend — baru:**
- `backend/requirements-dev.txt` — pytest + pytest-asyncio (dev only).
- `backend/pytest.ini` — konfigurasi pytest (testpaths, asyncio_mode).
- `backend/tests/` — test suite backend (satu file per unit).
- `backend/app/modules/users/health_service.py` — parsing target, klasifikasi status, probe async, cache TTL. Tanpa akses DB.
- `backend/app/modules/users/health_monitor.py` — aturan transisi (pure) + loop background monitor.
- `backend/app/modules/users/preferences.py` — schema payload + merge partial update (pure).

**Backend — dimodifikasi:**
- `backend/app/core/config.py` — field env `ALERT_*`.
- `backend/app/core/runtime_config.py` — getter `get_alert_*`.
- `backend/app/core/email.py` — `send_health_alert_email()`.
- `backend/app/modules/admin/seed_settings.py` — 6 `SeedSpec` baru group `monitoring`.
- `backend/app/modules/admin/schemas.py` — field health di `AppCreate`/`AppUpdate` + validator URL.
- `backend/app/modules/users/models.py` — kolom health, `UserAppPreference`, `AppHealthState`.
- `backend/app/modules/users/schemas.py` — `AppPreferencesOut`, `AppPreferencesUpdate`.
- `backend/app/modules/users/router.py` — helper `_accessible_apps`, endpoint health, endpoint preferensi.
- `backend/app/main.py` — start/stop monitor di `lifespan`.
- `backend/alembic/versions/20261212-140000_add_health_and_preferences.py` — migrasi.

**Frontend — baru:**
- `frontend/src/lib/appPreferences.ts` — tipe + helper murni preferensi, filter, sort, badge status.
- `frontend/src/hooks/useAuthRoles.ts` — role reaktif dari cookie token.
- `frontend/src/components/portal/AppsExplorer.tsx` — komponen bersama (card + toolbar + grid/list + modal kategori).
- `frontend/src/components/portal/HealthBadge.tsx` — badge status health.

**Frontend — dimodifikasi:**
- `frontend/src/api/config.ts` — path `portal.health`, `users.appPreferences`.
- `frontend/src/api/endpoints/api.service.ts` — `getPortalAppsHealth`, `getAppPreferences`, `saveAppPreferences`; hapus `timeout: 1500`.
- `frontend/src/api/hooks.ts` — `usePortalAppsHealth`, `useAppPreferences`, `useSaveAppPreferences`; perbaiki `usePortalApps`.
- `frontend/src/lib/permissions.ts` — extract `parseRolesFromToken()`.
- `frontend/src/pages/AppsPage.tsx` — pakai `AppsExplorer`.
- `frontend/src/pages/PortalAppsPage.tsx` — pakai `AppsExplorer` untuk seksi aplikasi.
- `frontend/src/pages/admin/components/AppFormDialog.tsx` — field health.
- `frontend/src/pages/admin/AdminAppPage.tsx` — tipe & pass-through field health.

---

### Task 1: Test infra backend + config runtime untuk setting alerting

**Files:**
- Create: `backend/requirements-dev.txt`
- Create: `backend/pytest.ini`
- Create: `backend/tests/test_runtime_config.py`
- Modify: `backend/app/core/config.py`
- Modify: `backend/app/core/runtime_config.py`

**Interfaces:**
- Consumes: pola existing `get_runtime_value(key, env_default)` di `app/core/runtime_config.py` dan `SeedSpec` di `app/modules/admin/seed_settings.py` (di Task 8).
- Produces: `get_alert_enabled() -> bool`, `get_alert_emails() -> list[str]`, `get_alert_interval_minutes() -> int`, `get_alert_renotify_hours() -> int`, `get_alert_notify_recovery() -> bool`, `get_alert_notify_degraded() -> bool`; konstanta env `ALERT_ENABLED`, `ALERT_EMAILS`, `ALERT_INTERVAL_MINUTES`, `ALERT_RENOTIFY_HOURS`, `ALERT_NOTIFY_RECOVERY`, `ALERT_NOTIFY_DEGRADED` di `app/core/config.py`.

- [ ] **Step 1: Siapkan venv test**

Buat `backend/requirements-dev.txt` berisi:
```
-r requirements.txt
pytest==9.2.0
pytest-asyncio==1.5.0
```
Buat `backend/pytest.ini`:
```ini
[pytest]
testpaths = tests
asyncio_mode = auto
pythonpath = .
```
Jalankan: `cd backend && ./venv/bin/pip install -r requirements-dev.txt`
Expected: `Successfully installed pytest-9.2.0 pytest-asyncio-1.5.0` (atau sudah satisfied).

- [ ] **Step 2: Tulis test yang gagal**

`backend/tests/test_runtime_config.py`:
```python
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
```
`get_alert_emails` harus memanggil `get_runtime_value("alert.emails", ...)` — pastikan test memanggil via monkeypatch modul, jadi implementasi WAJIB memakai `get_runtime_value` (bukan membaca cache langsung).

- [ ] **Step 3: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_runtime_config.py -v`
Expected: FAIL — `AttributeError: module 'app.core.runtime_config' has no attribute 'get_alert_emails'`

- [ ] **Step 4: Implementasi**

Di `backend/app/core/config.py` tambahkan blok baru setelah bagian SMTP:
```python
    # Monitoring / alerting aplikasi
    ALERT_ENABLED: bool = True
    ALERT_EMAILS: str = ""
    ALERT_INTERVAL_MINUTES: int = 5
    ALERT_RENOTIFY_HOURS: int = 6
    ALERT_NOTIFY_RECOVERY: bool = True
    ALERT_NOTIFY_DEGRADED: bool = True
```
Di `backend/app/core/runtime_config.py` tambahkan:
```python
def get_alert_enabled() -> bool:
    return bool(get_runtime_value("alert.enabled", settings.ALERT_ENABLED))

def get_alert_emails() -> list[str]:
    raw = get_runtime_value("alert.emails", settings.ALERT_EMAILS) or ""
    return [e.strip() for e in str(raw).split(",") if e.strip()]

def get_alert_interval_minutes() -> int:
    return int(get_runtime_value("alert.interval_minutes", settings.ALERT_INTERVAL_MINUTES))

def get_alert_renotify_hours() -> int:
    return int(get_runtime_value("alert.renotify_hours", settings.ALERT_RENOTIFY_HOURS))

def get_alert_notify_recovery() -> bool:
    return bool(get_runtime_value("alert.notify_recovery", settings.ALERT_NOTIFY_RECOVERY))

def get_alert_notify_degraded() -> bool:
    return bool(get_runtime_value("alert.notify_degraded", settings.ALERT_NOTIFY_DEGRADED))
```

- [ ] **Step 5: Jalankan test, pastikan lulus**

Run: `cd backend && ./venv/bin/pytest tests/test_runtime_config.py -v`
Expected: 3 passed

- [ ] **Step 6: Commit**

```bash
git add backend/requirements-dev.txt backend/pytest.ini backend/tests/test_runtime_config.py backend/app/core/config.py backend/app/core/runtime_config.py
git commit -m "feat(be): config runtime untuk setting alerting aplikasi"
```

---

### Task 2: Parsing target health + klasifikasi status (pure)

**Files:**
- Create: `backend/app/modules/users/health_service.py`
- Create: `backend/tests/test_health_service.py`

**Interfaces:**
- Consumes: tidak ada (modul baru).
- Produces:
  - `@dataclass(frozen=True) class HealthTarget: scheme: str; host: str; port: int; path: str`
  - `@dataclass class HealthResult: status: str; latency_ms: int; http_status: int | None; message: str; target: str; checked_at: int`
  - `parse_health_target(url: str) -> HealthTarget` — melempar `ValueError` kalau host kosong.
  - `classify_http_status(code: int) -> str` — `"up"` untuk 200–399, `"degraded"` untuk ≥400.

- [ ] **Step 1: Tulis test yang gagal**

`backend/tests/test_health_service.py`:
```python
import pytest
from app.modules.users.health_service import classify_http_status, parse_health_target


def test_parse_full_url():
    t = parse_health_target("http://10.0.0.5:8080/health")
    assert (t.scheme, t.host, t.port, t.path) == ("http", "10.0.0.5", 8080, "/health")


def test_parse_bare_host_port_defaults_http_80():
    t = parse_health_target("10.0.0.5:9000")
    assert (t.scheme, t.host, t.port) == ("http", "10.0.0.5", 9000)


def test_parse_https_defaults_443():
    t = parse_health_target("https://app.uinsa.ac.id")
    assert (t.scheme, t.host, t.port, t.path) == ("https", "app.uinsa.ac.id", 443, "/")


def test_parse_bare_host_defaults_http_80():
    t = parse_health_target("app.uinsa.ac.id")
    assert (t.scheme, t.host, t.port) == ("http", "app.uinsa.ac.id", 80)


def test_parse_keeps_query_and_strips_it():
    t = parse_health_target("http://host:8080/health?x=1")
    assert t.path == "/health"


def test_parse_empty_raises():
    with pytest.raises(ValueError):
        parse_health_target("   ")


def test_classify_http_status():
    assert classify_http_status(200) == "up"
    assert classify_http_status(204) == "up"
    assert classify_http_status(301) == "up"
    assert classify_http_status(404) == "degraded"
    assert classify_http_status(503) == "degraded"
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_health_service.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.modules.users.health_service'`

- [ ] **Step 3: Implementasi**

`backend/app/modules/users/health_service.py` (isi file ini di task ini hanya bagian ini; modul probe ditulis di Task 3):
```python
"""Utilitas probe kesehatan aplikasi eksternal.

Parsing target dan klasifikasi status HTTP adalah fungsi murni supaya
bisa diuji tanpa jaringan. Probe async ada di file yang sama (lihat
`probe_health`).
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class HealthTarget:
    scheme: str
    host: str
    port: int
    path: str


@dataclass
class HealthResult:
    status: str
    latency_ms: int
    http_status: int | None
    message: str
    target: str
    checked_at: int


def parse_health_target(url: str) -> HealthTarget:
    raw = (url or "").strip()
    if not raw:
        raise ValueError("URL health kosong")
    if "://" not in raw:
        raw = f"http://{raw}"
    scheme, _, rest = raw.partition("://")
    scheme = scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError(f"Scheme tidak didukung: {scheme}")
    authority, _, path_q = rest.partition("/")
    path = f"/{path_q.split('?')[0]}" if path_q else "/"
    if "@" in authority:
        authority = authority.rsplit("@", 1)[1]
    if authority.startswith("["):
        host, _, tail = authority.partition("]")
        host = host[1:]
        port = int(tail[1:]) if tail.startswith(":") and tail[1:].isdigit() else (443 if scheme == "https" else 80)
    else:
        host, _, port_s = authority.partition(":")
        port = int(port_s) if port_s.isdigit() else (443 if scheme == "https" else 80)
    if not host:
        raise ValueError("Host tidak ditemukan pada URL health")
    return HealthTarget(scheme=scheme, host=host, port=port, path=path)


def classify_http_status(code: int) -> str:
    return "up" if 200 <= code < 400 else "degraded"
```

- [ ] **Step 4: Jalankan test, pastikan lulus**

Run: `cd backend && ./venv/bin/pytest tests/test_health_service.py -v`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add backend/app/modules/users/health_service.py backend/tests/test_health_service.py
git commit -m "feat(be): parsing target health dan klasifikasi status HTTP"
```

---

### Task 3: Probe health async (TCP + HTTP) + cache TTL

**Files:**
- Modify: `backend/app/modules/users/health_service.py`
- Create: `backend/tests/test_health_probe.py`

**Interfaces:**
- Consumes: `HealthTarget`, `HealthResult`, `parse_health_target`, `classify_http_status` dari Task 2.
- Produces:
  - `async def probe_health(target: HealthTarget, health_path: str | None, timeout_ms: int) -> HealthResult`
  - `class HealthCache` dengan `__init__(self, ttl_seconds: int = 30)`, `get(app_id) -> HealthResult | None`, `put(app_id, result)`, `invalidate(app_id: str | None = None) -> None`
  - `health_cache = HealthCache()` (singleton modul).

- [ ] **Step 1: Tulis test yang gagal**

`backend/tests/test_health_probe.py` — pakai server HTTP lokal nyata (bukan mock) supaya tes TCP+HTTP sungguhan:
```python
import asyncio
import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app.modules.users.health_service import HealthCache, parse_health_target, probe_health


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"ok")
        else:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"err")

    def log_message(self, *args):
        pass


@pytest.fixture()
def http_server():
    srv = HTTPServer(("127.0.0.1", 0), _Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield srv.server_address[1]
    srv.shutdown()


def _closed_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


async def test_probe_up_when_health_path_200(http_server):
    target = parse_health_target(f"http://127.0.0.1:{http_server}")
    res = await probe_health(target, "/health", 3000)
    assert res.status == "up"
    assert res.http_status == 200
    assert res.latency_ms >= 0


async def test_probe_degraded_when_http_500(http_server):
    target = parse_health_target(f"http://127.0.0.1:{http_server}")
    res = await probe_health(target, "/tidak-ada", 3000)
    assert res.status == "degraded"
    assert res.http_status == 500


async def test_probe_down_when_port_closed():
    target = parse_health_target(f"http://127.0.0.1:{_closed_port()}")
    res = await probe_health(target, "/health", 2000)
    assert res.status == "down"
    assert res.http_status is None
    assert res.message


async def test_probe_uses_target_path_when_health_path_none(http_server):
    target = parse_health_target(f"http://127.0.0.1:{http_server}/health")
    res = await probe_health(target, None, 3000)
    assert res.status == "up"


def test_cache_returns_none_when_empty():
    cache = HealthCache(ttl_seconds=30)
    assert cache.get("a") is None


def test_cache_returns_stored_result():
    cache = HealthCache(ttl_seconds=30)
    result = HealthResult(status="up", latency_ms=1, http_status=200, message="OK", target="t", checked_at=0)
    cache.put("a", result)
    assert cache.get("a") is result


def test_cache_expires_after_ttl():
    cache = HealthCache(ttl_seconds=30)
    cache.put("a", HealthResult(status="up", latency_ms=1, http_status=200, message="OK", target="t", checked_at=0))
    cache._now = lambda: 10**12  # masa depan: entri dianggap kedaluwarsa
    assert cache.get("a") is None
```
`HealthCache` harus menyimpan waktu kedaluwarsa sebagai `expires_at` dan membandingkan dengan `time.time()`; simpan sebagai atribut instance `_clock` (default `time.time`) supaya test bisa mengoverride — revise test terakhir untuk memakai `cache._clock = lambda: ...` bila nama atribut `clock` dipakai. **Keputusan nama atribut: `clock`**, dan test memakai `cache.clock = lambda: 10**12`.

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_health_probe.py -v`
Expected: FAIL — `ImportError: cannot import name 'probe_health'`

- [ ] **Step 3: Implementasi**

Tambahkan ke `backend/app/modules/users/health_service.py`:
```python
import asyncio
import time
from typing import Callable

import httpx

CACHE_TTL_SECONDS = 30


class HealthCache:
    """Cache hasil probe per app dengan TTL. `clock` bisa di-override untuk tes."""

    def __init__(self, ttl_seconds: int = CACHE_TTL_SECONDS) -> None:
        self.ttl_seconds = ttl_seconds
        self.clock: Callable[[], float] = time.time
        self._store: dict[str, tuple[HealthResult, float]] = {}

    def get(self, app_id: str) -> HealthResult | None:
        entry = self._store.get(app_id)
        if not entry:
            return None
        result, expires_at = entry
        if self.clock() >= expires_at:
            return None
        return result

    def put(self, app_id: str, result: HealthResult) -> None:
        self._store[app_id] = (result, self.clock() + self.ttl_seconds)

    def invalidate(self, app_id: str | None = None) -> None:
        if app_id is None:
            self._store.clear()
        else:
            self._store.pop(app_id, None)


health_cache = HealthCache()


async def probe_health(target: HealthTarget, health_path: str | None, timeout_ms: int) -> HealthResult:
    timeout = max(0.5, timeout_ms / 1000)
    started = time.monotonic()
    target_str = f"{target.scheme}://{target.host}:{target.port}{target.path}"

    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(target.host, target.port), timeout=timeout
        )
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass
    except Exception as exc:
        latency = int((time.monotonic() - started) * 1000)
        return HealthResult(
            status="down",
            latency_ms=latency,
            http_status=None,
            message=f"{type(exc).__name__}: {exc}",
            target=target_str,
            checked_at=int(time.time()),
        )

    path = health_path or target.path
    if not path.startswith("/"):
        path = f"/{path}"
    url = f"{target.scheme}://{target.host}:{target.port}{path}"
    try:
        async with httpx.AsyncClient(timeout=timeout, verify=False, follow_redirects=True) as client:
            response = await client.get(url)
        latency = int((time.monotonic() - started) * 1000)
        status = classify_http_status(response.status_code)
        message = "OK" if status == "up" else f"HTTP {response.status_code}"
        return HealthResult(
            status=status,
            latency_ms=latency,
            http_status=response.status_code,
            message=message,
            target=url,
            checked_at=int(time.time()),
        )
    except Exception as exc:
        latency = int((time.monotonic() - started) * 1000)
        return HealthResult(
            status="degraded",
            latency_ms=latency,
            http_status=None,
            message=f"{type(exc).__name__}: {exc}",
            target=url,
            checked_at=int(time.time()),
        )
```
Catatan: `reader` dari `open_connection` tidak dipakai — pakai `writer` saja (`_, writer = ...`).

- [ ] **Step 4: Jalankan test, pastikan lulus**

Run: `cd backend && ./venv/bin/pytest tests/test_health_probe.py -v`
Expected: 8 passed

- [ ] **Step 5: Jalankan seluruh test backend**

Run: `cd backend && ./venv/bin/pytest -v`
Expected: semua passed

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/users/health_service.py backend/tests/test_health_probe.py
git commit -m "feat(be): probe health async (TCP+HTTP) dengan cache TTL"
```

---

### Task 4: Model DB + migrasi Alembic

**Files:**
- Modify: `backend/app/modules/users/models.py`
- Create: `backend/alembic/versions/20261212-140000_add_health_and_preferences.py`

**Interfaces:**
- Consumes: Base & pola `Mapped[...]` yang sudah dipakai di `app/modules/users/models.py`; `UUID`, `JSONB`, `BigInteger`, `String`, `Text`, `Integer`, `Boolean` sudah di-import di file itu.
- Produces:
  - `ExternalApplication.health_enabled: bool` (default `True`), `.health_url: str | None`, `.health_path: str` (default `"/health"`), `.health_timeout_ms: int` (default `5000`).
  - `class UserAppPreference` (tabel `user_app_preferences`).
  - `class AppHealthState` (tabel `app_health_states`).

- [ ] **Step 1: Tambah model**

Di `backend/app/modules/users/models.py`, tambahkan kolom health di `ExternalApplication`:
```python
    health_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    health_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    health_path: Mapped[str] = mapped_column(String(255), default="/health", server_default="/health")
    health_timeout_ms: Mapped[int] = mapped_column(Integer, default=5000, server_default="5000")
```
( pastikan `text` sudah ter-import dari `sqlalchemy` di file itu; kalau belum, tambahkan `from sqlalchemy import text`.)

Tambahkan dua model baru di file yang sama:
```python
class UserAppPreference(Base):
    """Preferensi tampilan aplikasi milik satu user (kategori, bookmark, urutan)."""

    __tablename__ = "user_app_preferences"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)

    categories: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True, default=list)
    app_categories: Mapped[dict | None] = mapped_column(JSONB, nullable=True, default=dict)
    favorites: Mapped[list | None] = mapped_column(JSONB, nullable=True, default=list)

    sort_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="default")
    view_mode: Mapped[str] = mapped_column(String(10), nullable=False, default="grid")

    updated_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=lambda: int(time.time()))
```

```python
class AppHealthState(Base):
    """Status kesehatan terakhir per aplikasi — dasar deteksi transisi untuk alert."""

    __tablename__ = "app_health_states"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    app_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("external_applications.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)

    status: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target: Mapped[str | None] = mapped_column(String(255), nullable=True)

    last_checked_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_changed_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_notified_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    notified_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
```

- [ ] **Step 2: Buat migrasi**

Buat `backend/alembic/versions/20261212-140000_add_health_and_preferences.py` dengan `revision = "c1e2f3a4b5d6"`, `down_revision = "b2c4d6e8f0a1"`, dan `upgrade()` yang:
- `op.add_column("external_applications", sa.Column("health_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")))`
- `op.add_column("external_applications", sa.Column("health_url", sa.String(length=255), nullable=True))`
- `op.add_column("external_applications", sa.Column("health_path", sa.String(length=255), nullable=False, server_default="/health"))`
- `op.add_column("external_applications", sa.Column("health_timeout_ms", sa.Integer(), nullable=False, server_default="5000"))`
- `op.create_table("user_app_preferences", ...)` sesuai kolom model di atas (JSONB, unique index pada `user_id`)
- `op.create_table("app_health_states", ...)` sesuai kolom model di atas (unique index pada `app_id`)
`downgrade()` reversing semuanya (drop table app_health_states, user_app_preferences, drop 4 kolom).

- [ ] **Step 3: Verifikasi sintaks migrasi tanpa menyentuh DB**

Run: `cd backend && ./venv/bin/alembic upgrade b2c4d6e8f0a1:c1e2f3a4b5d6 --sql | head -40`
Expected: SQL PostgreSQL yang memuat `ALTER TABLE external_applications ADD COLUMN health_enabled`, `CREATE TABLE user_app_preferences`, `CREATE TABLE app_health_states`.
(Tidak menjalankan migrasi ke DB produksi di tahap ini — menjalankan ke DB adalah Task 14.)

- [ ] **Step 4: Commit**

```bash
git add backend/app/modules/users/models.py backend/alembic/versions/20261212-140000_add_health_and_preferences.py
git commit -m "feat(be): model health app dan preferensi user + migrasi alembic"
```

---

### Task 5: Endpoint `GET /api/portal/apps/health` + helper akses berbasis role

**Files:**
- Modify: `backend/app/modules/users/router.py`

**Interfaces:**
- Consumes: `probe_health`, `parse_health_target`, `health_cache` dari Task 3; model `ExternalApplication` (Task 4).
- Produces:
  - `async def _accessible_apps(db: AsyncSession, current_user: dict) -> list[ExternalApplication]` (helper di `router.py`, dipakai ulang oleh `/apps`).
  - `GET /api/portal/apps/health?refresh=false` → `{"checked_at": int, "results": [{"app_id","status","latency_ms","http_status","message","target","checked_at"}]}`.

- [ ] **Step 1: Extract helper role filter**

Di `backend/app/modules/users/router.py`, buat helper:
```python
def _user_role_codes(current_user: dict) -> set[str]:
    roles = set(current_user.get("realm_access", {}).get("roles", []))
    roles.update(current_user.get("groups", []))
    return {r.replace("/", "") for r in roles if isinstance(r, str)}


async def _accessible_apps(db: AsyncSession, current_user: dict) -> list[ExternalApplication]:
    """Aplikasi aktif yang boleh diakses user (default-deny)."""
    user_roles = _user_role_codes(current_user)
    query = (
        select(ExternalApplication)
        .where(ExternalApplication.is_active == True)
        .options(selectinload(ExternalApplication.allowed_roles).selectinload(ApplicationAllowedRole.role))
        .order_by(ExternalApplication.display_order.asc())
    )
    res = await db.execute(query)
    apps = res.scalars().all()
    allowed = []
    for app in apps:
        codes = [m.role.code for m in app.allowed_roles if m.role]
        if any(c in user_roles for c in codes):
            allowed.append(app)
    return allowed
```
Lalu refactor handler `/apps` dan `/apps-all` agar memakai helper ini (perilaku existing harus tetap sama: `/apps` default-deny, `/apps-all` default-allow bila `codes` kosong — pertahankan perbedaan itu: `/apps-all` memakai kondisi `if not codes or any(...)`).

- [ ] **Step 2: Tulis endpoint health**

Tambahkan di `portal_router`:
```python
@portal_router.get("/apps/health")
async def get_apps_health(
    refresh: bool = False,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    apps = await _accessible_apps(db, current_user)
    semaphore = asyncio.Semaphore(10)

    async def probe(app: ExternalApplication):
        if not app.health_enabled:
            return {
                "app_id": str(app.id),
                "status": "unknown",
                "latency_ms": None,
                "http_status": None,
                "message": "Pemeriksaan health dimatikan",
                "target": app.health_url or app.app_url,
                "checked_at": int(time.time()),
            }
        if not refresh:
            cached = health_cache.get(str(app.id))
            if cached:
                return {
                    "app_id": str(app.id),
                    "status": cached.status,
                    "latency_ms": cached.latency_ms,
                    "http_status": cached.http_status,
                    "message": cached.message,
                    "target": cached.target,
                    "checked_at": cached.checked_at,
                }
        async with semaphore:
            raw_url = app.health_url or app.app_url
            try:
                target = parse_health_target(raw_url)
            except ValueError as exc:
                result = HealthResult(status="unknown", latency_ms=0, http_status=None,
                                      message=f"URL health tidak valid: {exc}",
                                      target=raw_url, checked_at=int(time.time()))
            else:
                result = await probe_health(target, app.health_path, app.health_timeout_ms)
                health_cache.put(str(app.id), result)
            return {
                "app_id": str(app.id),
                "status": result.status,
                "latency_ms": result.latency_ms,
                "http_status": result.http_status,
                "message": result.message,
                "target": result.target,
                "checked_at": result.checked_at,
            }

    results = await asyncio.gather(*(probe(app) for app in apps))
    return {"checked_at": int(time.time()), "results": list(results)}
```
Pastikan `import asyncio`, `import time`, serta `HealthResult`, `health_cache`, `parse_health_target`, `probe_health` di-import.

- [ ] **Step 3: Verifikasi manual terhadap backend yang sedang berjalan**

Run (backend harus jalan lokal dengan DB):
```bash
cd backend && ./venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8099 &
sleep 3
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8099/health
```
Lalu dengan token:
```bash
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8099/api/portal/apps/health | head -c 600
```
Expected: JSON dengan `"results"` berisi `"status"` per app; tanpa token → 401.

- [ ] **Step 4: Commit**

```bash
git add backend/app/modules/users/router.py
git commit -m "feat(be): endpoint health aplikasi dengan filter role yang sama seperti /portal/apps"
```

---

### Task 6: API preferensi user (GET/PUT) + logika merge

**Files:**
- Create: `backend/app/modules/users/preferences.py`
- Create: `backend/tests/test_preferences.py`
- Modify: `backend/app/modules/users/schemas.py`
- Modify: `backend/app/modules/users/router.py`

**Interfaces:**
- Consumes: model `UserAppPreference` (Task 4); pola router users yang sudah ada (`get_current_user`, `get_db`).
- Produces:
  - `backend/app/modules/users/preferences.py`:
    - `SORT_MODES = {"default", "name-asc", "favorites"}`, `VIEW_MODES = {"grid", "list"}`
    - `class AppPreferencesOut(BaseModel)`: `categories: list[dict]`, `app_categories: dict[str, str]`, `favorites: list[str]`, `sort_mode: str`, `view_mode: str`
    - `class AppPreferencesUpdate(BaseModel)`: semua field opsional (`| None = None`)
    - `def merge_preferences(current: AppPreferencesOut, incoming: AppPreferencesUpdate) -> AppPreferencesOut` — section `None` tidak mengubah nilai lama.
  - Endpoint `GET /api/users/me/app-preferences` dan `PUT /api/users/me/app-preferences` → `AppPreferencesOut`.

- [ ] **Step 1: Tulis test yang gagal**

`backend/tests/test_preferences.py`:
```python
from app.modules.users.preferences import (
    AppPreferencesOut,
    AppPreferencesUpdate,
    merge_preferences,
)


def _current() -> AppPreferencesOut:
    return AppPreferencesOut(
        categories=[{"id": "c1", "label": "Keuangan", "color": "bg-blue-100"}],
        app_categories={"app1": "c1"},
        favorites=["app1"],
        sort_mode="default",
        view_mode="grid",
    )


def test_merge_keeps_sections_not_sent():
    merged = merge_preferences(_current(), AppPreferencesUpdate(sort_mode="name-asc"))
    assert merged.sort_mode == "name-asc"
    assert merged.categories == _current().categories
    assert merged.favorites == ["app1"]
    assert merged.view_mode == "grid"


def test_merge_replaces_favorites():
    merged = merge_preferences(_current(), AppPreferencesUpdate(favorites=["app2"]))
    assert merged.favorites == ["app2"]


def test_merge_replaces_app_categories():
    merged = merge_preferences(_current(), AppPreferencesUpdate(app_categories={"app2": "c2"}))
    assert merged.app_categories == {"app2": "c2"}


def test_update_rejects_invalid_sort_mode():
    import pydantic
    with pytest.raises(pydantic.ValidationError):
        AppPreferencesUpdate(sort_mode="ngawur")
```
(tambah `import pytest` di header file)

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_preferences.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.modules.users.preferences'`

- [ ] **Step 3: Implementasi**

`backend/app/modules/users/preferences.py`:
```python
"""Payload & merge preferensi tampilan aplikasi per user."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, field_validator

SORT_MODES = ("default", "name-asc", "favorites")
VIEW_MODES = ("grid", "list")


class AppPreferencesOut(BaseModel):
    categories: list[dict] = []
    app_categories: dict[str, str] = {}
    favorites: list[str] = []
    sort_mode: str = "default"
    view_mode: str = "grid"


class AppPreferencesUpdate(BaseModel):
    categories: list[dict] | None = None
    app_categories: dict[str, str] | None = None
    favorites: list[str] | None = None
    sort_mode: Literal["default", "name-asc", "favorites"] | None = None
    view_mode: Literal["grid", "list"] | None = None


def merge_preferences(current: AppPreferencesOut, incoming: AppPreferencesUpdate) -> AppPreferencesOut:
    return AppPreferencesOut(
        categories=incoming.categories if incoming.categories is not None else current.categories,
        app_categories=incoming.app_categories if incoming.app_categories is not None else current.app_categories,
        favorites=incoming.favorites if incoming.favorites is not None else current.favorites,
        sort_mode=incoming.sort_mode or current.sort_mode,
        view_mode=incoming.view_mode or current.view_mode,
    )
```
`AppPreferencesOut` & `AppPreferencesUpdate` **didefinisikan di `preferences.py`** (bukan `schemas.py`) agar mudah diimpor tanpa circular import; `schemas.py` tidak perlu diubah.

- [ ] **Step 4: Implementasi endpoint**

Di `backend/app/modules/users/router.py` tambahkan import dari `app.modules.users.preferences` dan dua handler di `router` (prefix `/api/users`):
```python
@router.get("/me/app-preferences", response_model=AppPreferencesOut)
async def get_my_app_preferences(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user = await db.execute(select(User).where(User.keycloak_id == current_user["sub"]))
    row = user.scalar_one()
    pref = await db.execute(select(UserAppPreference).where(UserAppPreference.user_id == row.id))
    existing = pref.scalar_one_or_none()
    if not existing:
        return AppPreferencesOut()
    return AppPreferencesOut(
        categories=existing.categories or [],
        app_categories=existing.app_categories or {},
        favorites=existing.favorites or [],
        sort_mode=existing.sort_mode,
        view_mode=existing.view_mode,
    )


@router.put("/me/app-preferences", response_model=AppPreferencesOut)
async def put_my_app_preferences(
    payload: AppPreferencesUpdate,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user = await db.execute(select(User).where(User.keycloak_id == current_user["sub"]))
    row = user.scalar_one()
    pref = await db.execute(select(UserAppPreference).where(UserAppPreference.user_id == row.id))
    existing = pref.scalar_one_or_none()
    current = AppPreferencesOut(
        categories=existing.categories or [] if existing else [],
        app_categories=existing.app_categories or {} if existing else {},
        favorites=existing.favorites or [] if existing else [],
        sort_mode=existing.sort_mode if existing else "default",
        view_mode=existing.view_mode if existing else "grid",
    )
    merged = merge_preferences(current, payload)
    if existing:
        existing.categories = merged.categories
        existing.app_categories = merged.app_categories
        existing.favorites = merged.favorites
        existing.sort_mode = merged.sort_mode
        existing.view_mode = merged.view_mode
        existing.updated_at = int(time.time())
    else:
        db.add(UserAppPreference(
            user_id=row.id,
            categories=merged.categories,
            app_categories=merged.app_categories,
            favorites=merged.favorites,
            sort_mode=merged.sort_mode,
            view_mode=merged.view_mode,
            updated_at=int(time.time()),
        ))
    await db.commit()
    return merged
```
Pastikan `UserAppPreference` ikut di-import di `router.py`.

- [ ] **Step 5: Jalankan test**

Run: `cd backend && ./venv/bin/pytest tests/test_preferences.py -v`
Expected: 4 passed

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/users/preferences.py backend/tests/test_preferences.py backend/app/modules/users/router.py
git commit -m "feat(be): API preferensi aplikasi per user (kategori, bookmark, urutan)"
```

---

### Task 7: Aturan transisi alert (pure) + pengirim email

**Files:**
- Create: `backend/app/modules/users/health_monitor.py`
- Create: `backend/tests/test_alert_rules.py`
- Modify: `backend/app/core/email.py`

**Interfaces:**
- Consumes: `get_alert_*` dari Task 1; pola `aiosmtplib.send` di `app/core/email.py`.
- Produces:
  - `health_monitor.py`: konstanta `ACTION_NONE="none"`, `ACTION_DOWN="notify_down"`, `ACTION_DEGRADED="notify_degraded"`, `ACTION_RECOVERY="notify_recovery"`, `ACTION_RENOTIFY="renotify_down"`; fungsi `decide_alert_action(previous_status, current_status, notified_status, last_notified_at, now, *, cooldown_seconds=300, renotify_seconds=21600, notify_recovery=True, notify_degraded=True) -> str`.
  - `app/core/email.py`: `async def send_health_alert_email(*, to_emails, portal_name, subject_name, status, previous_status, target, message, latency_ms, occurred_at, down_count, portal_url=None) -> None`.

- [ ] **Step 1: Tulis test aturan yang gagal**

`backend/tests/test_alert_rules.py`:
```python
from app.modules.users.health_monitor import (
    ACTION_DEGRADED,
    ACTION_DOWN,
    ACTION_NONE,
    ACTION_RECOVERY,
    ACTION_RENOTIFY,
    decide_alert_action,
)

NOW = 1_700_000_000


def test_first_observation_is_baseline_no_email():
    assert decide_alert_action(None, "down", None, None, NOW) == ACTION_NONE


def test_up_to_down_notifies():
    assert decide_alert_action("up", "down", "up", NOW - 1000, NOW) == ACTION_DOWN


def test_down_to_up_notifies_recovery():
    assert decide_alert_action("down", "up", "down", NOW - 1000, NOW) == ACTION_RECOVERY


def test_up_to_degraded_notifies():
    assert decide_alert_action("up", "degraded", "up", NOW - 1000, NOW) == ACTION_DEGRADED


def test_same_status_no_action():
    assert decide_alert_action("down", "down", "down", NOW - 1000, NOW) == ACTION_NONE


def test_cooldown_suppresses_new_alert():
    assert decide_alert_action("up", "down", "up", NOW - 60, NOW, cooldown_seconds=300) == ACTION_NONE


def test_renotify_after_interval_while_still_down():
    assert decide_alert_action("down", "down", "down", NOW - 21601, NOW, renotify_seconds=21600) == ACTION_RENOTIFY


def test_no_renotify_before_interval():
    assert decide_alert_action("down", "down", "down", NOW - 3600, NOW, renotify_seconds=21600) == ACTION_NONE


def test_recovery_can_be_disabled():
    assert decide_alert_action("down", "up", "down", NOW - 1000, NOW, notify_recovery=False) == ACTION_NONE


def test_degraded_can_be_disabled():
    assert decide_alert_action("up", "degraded", "up", NOW - 1000, NOW, notify_degraded=False) == ACTION_NONE
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_alert_rules.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.modules.users.health_monitor'`

- [ ] **Step 3: Implementasi aturan (file `health_monitor.py` — bagian ini)**

```python
"""Background monitor kesehatan aplikasi + aturan transisi alert.

Aturan transisi (`decide_alert_action`) adalah fungsi murni supaya bisa
diuji tanpa database dan tanpa SMTP.
"""
from __future__ import annotations

ACTION_NONE = "none"
ACTION_DOWN = "notify_down"
ACTION_DEGRADED = "notify_degraded"
ACTION_RECOVERY = "notify_recovery"
ACTION_RENOTIFY = "renotify_down"


def decide_alert_action(
    previous_status: str | None,
    current_status: str,
    notified_status: str | None,
    last_notified_at: int | None,
    now: int,
    *,
    cooldown_seconds: int = 300,
    renotify_seconds: int = 21_600,
    notify_recovery: bool = True,
    notify_degraded: bool = True,
) -> str:
    if previous_status is None:
        return ACTION_NONE  # baseline: jangan spam saat restart/deploy

    in_cooldown = (
        last_notified_at is not None and (now - last_notified_at) < cooldown_seconds
    )

    if current_status == previous_status:
        if current_status == "down" and last_notified_at is not None:
            if (now - last_notified_at) >= renotify_seconds:
                return ACTION_RENOTIFY
        return ACTION_NONE

    if current_status == "down":
        return ACTION_NONE if in_cooldown else ACTION_DOWN

    if current_status == "degraded":
        if not notify_degraded:
            return ACTION_NONE
        return ACTION_NONE if in_cooldown else ACTION_DEGRADED

    if current_status == "up" and previous_status in ("down", "degraded"):
        if not notify_recovery:
            return ACTION_NONE
        return ACTION_NONE if in_cooldown else ACTION_RECOVERY

    return ACTION_NONE
```

- [ ] **Step 4: Jalankan test, pastikan lulus**

Run: `cd backend && ./venv/bin/pytest tests/test_alert_rules.py -v`
Expected: 10 passed

- [ ] **Step 5: Implementasi pengirim email**

Tambahkan di `backend/app/core/email.py`:
```python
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
    """Kirim notifikasi email saat status kesehatan aplikasi berubah."""
    if not to_emails:
        return

    subject_map = {
        "down": "APLIKASI MATI",
        "degraded": "GANGUANGAN",
        "up": "APLIKASI PULIH",
        "renotify": "MASIH MATI",
    }
    label = subject_map.get(status, "PERUBAHAN STATUS")
    action = "renotify" if status == "renotify" else status
    timestamp = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(occurred_at))

    message_obj = EmailMessage()
    message_obj["From"] = f"{get_smtp_from_name()} <{get_smtp_from_email()}>"
    message_obj["To"] = ", ".join(to_emails)
    message_obj["Subject"] = f"[{portal_name}] {label} — {subject_name}"

    text_lines = [
        f"Status aplikasi {subject_name} berubah: {previous_status or 'tidak diketahui'} -> {status}.",
        "",
        f"Aplikasi    : {subject_name}",
        f"Target      : {target}",
        f"Pesan       : {message}",
        f"Latency     : {latency_ms if latency_ms is not None else '-'} ms",
        f"Waktu       : {timestamp}",
        f"Aplikasi lain yang sedang mati: {down_count}",
    ]
    if portal_url:
        text_lines.append(f"Detail      : {portal_url}")
    text_lines.append("")
    text_lines.append("Email ini dikirim otomatis oleh sistem monitoring. Balasan email ini tidak diproses.")
    message_obj.set_content("\n".join(text_lines))

    html_content = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
        <h2 style="color: #2b3a4a; margin: 0 0 12px;">{label}: {subject_name}</h2>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #444;">
            <tr><td style="padding: 6px 0; width: 140px; color: #888;">Status</td><td style="padding: 6px 0;"><b>{previous_status or '-'} &rarr; {status}</b></td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Target</td><td style="padding: 6px 0;">{target}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Pesan</td><td style="padding: 6px 0;">{message}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Latency</td><td style="padding: 6px 0;">{latency_ms if latency_ms is not None else '-'} ms</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">Waktu</td><td style="padding: 6px 0;">{timestamp}</td></tr>
            <tr><td style="padding: 6px 0; color: #888;">App lain mati</td><td style="padding: 6px 0;">{down_count}</td></tr>
        </table>
        {f'<p style="margin-top:16px;"><a href="{portal_url}">Lihat detail di portal</a></p>' if portal_url else ''}
        <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0 12px 0;" />
        <p style="color: #999; font-size: 11px;">Email otomatis dari sistem monitoring {portal_name}. Balasan email ini tidak diproses.</p>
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
```
Pastikan `import time` ada di `app/core/email.py`. Parameter `action` tidak dipakai — hapus bila tidak dipakai agar tidak ada variabel mati.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/users/health_monitor.py backend/tests/test_alert_rules.py backend/app/core/email.py
git commit -m "feat(be): aturan transisi alert dan pengirim email notifikasi health"
```

---

### Task 8: Monitor background (loop + persistensi state) + wiring lifespan + seed settings

**Files:**
- Modify: `backend/app/modules/users/health_monitor.py`
- Modify: `backend/app/main.py`
- Modify: `backend/app/modules/admin/seed_settings.py`
- Create: `backend/tests/test_health_monitor.py`

**Interfaces:**
- Consumes: `decide_alert_action` & konstanta aksi (Task 7), `send_health_alert_email` (Task 7), `probe_health`/`parse_health_target` (Task 3), `get_alert_*` (Task 1), model `AppHealthState` (Task 4).
- Produces:
  - `class HealthMonitor` dengan `__init__(self)`, `async def run_once(self) -> int` (mengembalikan jumlah email terkirim), `async def run_forever(self) -> None`, `def stop(self) -> None`.
  - `health_monitor = HealthMonitor()` (singleton modul).
  - `get_alert_recipients(db) -> list[str]` (fallback ke email SysAdmin aktif).

- [ ] **Step 1: Tulis test yang gagal**

`backend/tests/test_health_monitor.py` — uji helper murni (tanpa DB):
```python
from app.modules.users.health_monitor import (
    build_transition,
    recipients_from_setting,
)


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
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_health_monitor.py -v`
Expected: FAIL — `ImportError: cannot import name 'build_transition'`

- [ ] **Step 3: Implementasi helper + loop**

Tambahkan di `backend/app/modules/users/health_monitor.py`:
```python
import asyncio
import time
from dataclasses import dataclass

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.email import send_health_alert_email
from app.core.logging import get_logger
from app.core.runtime_config import (
    get_alert_emails,
    get_alert_enabled,
    get_alert_interval_minutes,
    get_alert_notify_degraded,
    get_alert_notify_recovery,
    get_alert_renotify_hours,
)
from app.modules.users.health_service import HealthResult, parse_health_target, probe_health
from app.modules.users.models import AppHealthState, ExternalApplication, User, UserRole

logger = get_logger(__name__)


@dataclass
class Transition:
    action: str
    should_notify: bool
    notified_status: str | None


def recipients_from_setting(raw: str) -> list[str]:
    return [e.strip() for e in (raw or "").split(",") if e.strip()]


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
    notified = current_status if action != ACTION_NONE else notified_status
    if action == ACTION_RENOTIFY:
        notified = current_status
    return Transition(action=action, should_notify=action != ACTION_NONE, notified_status=notified)
```
(`build_transition` memanggil `decide_alert_action` — jangan duplikasi logikanya.)

Loop monitor:
```python
class HealthMonitor:
    """Loop background: probe semua app aktif, deteksi transisi, kirim email."""

    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()

    def start(self) -> None:
        if self._task and not self._task.done():
            return
        self._stop_event = asyncio.Event()
        self._task = asyncio.create_task(self.run_forever())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None

    async def run_forever(self) -> None:
        while not self._stop_event.is_set():
            interval = max(1, get_alert_interval_minutes()) * 60
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=interval)
                return
            except asyncio.TimeoutError:
                pass
            try:
                await self.run_once()
            except Exception:
                logger.exception("health monitor: run_once gagal")

    async def run_once(self) -> int:
        if not get_alert_enabled():
            logger.debug("health monitor: alerting dimatikan (alert.enabled=false)")
            return 0
        async with AsyncSessionLocal() as db:
            apps = (
                await db.execute(
                    select(ExternalApplication).where(ExternalApplication.is_active == True)
                )
            ).scalars().all()
            targets = [a for a in apps if a.health_enabled]
            results = await asyncio.gather(*(self._probe(app) for app in targets))
            recipients = await self._recipients(db)
            now = int(time.time())
            cooldown = 300
            renotify = max(1, get_alert_renotify_hours()) * 3600
            sent = 0
            for app, result in zip(targets, results):
                state = (
                    await db.execute(
                        select(AppHealthState).where(AppHealthState.app_id == app.id)
                    )
                ).scalar_one_or_none()
                previous_status = state.status if state else None
                transition = build_transition(
                    previous_status=previous_status,
                    current_status=result.status,
                    notified_status=state.notified_status if state else None,
                    last_notified_at=state.last_notified_at if state else None,
                    now=now,
                    cooldown_seconds=cooldown,
                    renotify_seconds=renotify,
                    notify_recovery=get_alert_notify_recovery(),
                    notify_degraded=get_alert_notify_degraded(),
                )
                changed = previous_status != result.status
                if state is None:
                    db.add(AppHealthState(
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
                    ))
                    continue
                state.status = result.status
                state.message = result.message
                state.latency_ms = result.latency_ms
                state.http_status = result.http_status
                state.target = result.target
                state.last_checked_at = now
                if changed:
                    state.last_changed_at = now
                if transition.should_notify and recipients:
                    down_count = sum(1 for r in results if r.status == "down")
                    try:
                        await send_health_alert_email(
                            to_emails=recipients,
                            portal_name=get_app_name(),
                            subject_name=app.name,
                            status="renotify" if transition.action == ACTION_RENOTIFY else result.status,
                            previous_status=previous_status,
                            target=result.target,
                            message=result.message,
                            latency_ms=result.latency_ms,
                            occurred_at=now,
                            down_count=down_count,
                            portal_url=None,
                        )
                        sent += 1
                        state.last_notified_at = now
                        state.notified_status = transition.notified_status
                    except Exception:
                        logger.exception("health monitor: gagal kirim email untuk app %s", app.name)
                await db.commit()
            await db.commit()
            return sent

    async def _probe(self, app: ExternalApplication) -> HealthResult:
        raw = app.health_url or app.app_url
        try:
            target = parse_health_target(raw)
        except ValueError as exc:
            return HealthResult(status="unknown", latency_ms=0, http_status=None,
                                message=f"URL health tidak valid: {exc}",
                                target=raw, checked_at=int(time.time()))
        return await probe_health(target, app.health_path, app.health_timeout_ms)

    async def _recipients(self, db) -> list[str]:
        configured = get_alert_emails()
        if configured:
            return configured
        rows = (
            await db.execute(
                select(User.email)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(Role.code.in_(("SINF_Role_SysAdmin", "admin", "sinf-admin")))
                .where(UserRole.is_active == True)
                .where(User.deleted_at.is_(None))
                .where(User.is_email_verified == True)
                .distinct()
            )
        ).scalars().all()
        return list(rows)


health_monitor = HealthMonitor()
```
`get_app_name` di-import dari `app.core.runtime_config`. `Role` dan `UserRole` di-import dari `app.modules.users.models`.

- [ ] **Step 4: Jalankan test**

Run: `cd backend && ./venv/bin/pytest tests/test_health_monitor.py -v`
Expected: 4 passed

- [ ] **Step 5: Wiring lifespan**

Di `backend/app/main.py`, di dalam `lifespan`:
```python
    from app.modules.users.health_monitor import health_monitor
    health_monitor.start()
    try:
        yield
    finally:
        await health_monitor.stop()
```
(jika `lifespan` saat ini hanya `yield` tanpa try/finally, ubah strukturnya seperti di atas, tetap mempertahankan `hydrate_from_db` sebelum monitor start).

- [ ] **Step 6: Seed settings alerting**

Di `backend/app/modules/admin/seed_settings.py`, tambahkan 6 `SeedSpec` baru di `SEEDABLE_ENVS` dengan group `"monitoring"`:
```python
    SeedSpec(env_attr="ALERT_ENABLED", db_key="alert.enabled", group="monitoring",
             type_="boolean", description="Master switch notifikasi email saat status aplikasi berubah."),
    SeedSpec(env_attr="ALERT_EMAILS", db_key="alert.emails", group="monitoring",
             type_="string", description="Penerima notifikasi, dipisah koma. Kosong = pakai email SysAdmin aktif."),
    SeedSpec(env_attr="ALERT_INTERVAL_MINUTES", db_key="alert.interval_minutes", group="monitoring",
             type_="number", description="Jarak antar pemeriksaan health background (menit)."),
    SeedSpec(env_attr="ALERT_RENOTIFY_HOURS", db_key="alert.renotify_hours", group="monitoring",
             type_="number", description="Kapan mengulang email pengingat untuk aplikasi yang masih mati (jam)."),
    SeedSpec(env_attr="ALERT_NOTIFY_RECOVERY", db_key="alert.notify_recovery", group="monitoring",
             type_="boolean", description="Kirim email saat aplikasi kembali hidup."),
    SeedSpec(env_attr="ALERT_NOTIFY_DEGRADED", db_key="alert.notify_degraded", group="monitoring",
             type_="boolean", description="Kirim email saat status aplikasi menjadi gangguan (HTTP non-2xx)."),
```
Pastikan `SeedSpec` di file itu memang punya field `env_attr`, `db_key`, `group`, `type_`, `description` (cek signature-nya sebelum menyalin).

- [ ] **Step 7: Verifikasi import & seed dry-run**

Run: `cd backend && ./venv/bin/python -c "import app.main; print('import ok')"`
Expected: `import ok`
Run: `cd backend && ./venv/bin/python -m app.scripts.seed_settings --dry-run | grep alert`
Expected: 6 baris `alert.*` tercetak.

- [ ] **Step 8: Commit**

```bash
git add backend/app/modules/users/health_monitor.py backend/tests/test_health_monitor.py backend/app/main.py backend/app/modules/admin/seed_settings.py
git commit -m "feat(be): background monitor health dengan alert email dan persistensi state"
```

---

### Task 9: Field health di admin aplikasi

**Files:**
- Modify: `backend/app/modules/admin/schemas.py`
- Create: `backend/tests/test_admin_app_schema.py`

**Interfaces:**
- Consumes: pola `AppCreate`/`AppUpdate` di `app/modules/admin/schemas.py`.
- Produces: field health di `AppCreate` & `AppUpdate`: `health_enabled: bool = True`, `health_url: str | None = None`, `health_path: str = "/health"`, `health_timeout_ms: int = 5000`; `health_url` harus berefikasi `http://`/`https://` kalau diisi.

- [ ] **Step 1: Tulis test yang gagal**

`backend/tests/test_admin_app_schema.py`:
```python
import pydantic
import pytest

from app.modules.admin.schemas import AppCreate


def test_app_create_defaults():
    app = AppCreate(name="A", slug="a", app_url="http://a.local")
    assert app.health_enabled is True
    assert app.health_path == "/health"
    assert app.health_timeout_ms == 5000
    assert app.health_url is None


def test_app_create_accepts_health_url():
    app = AppCreate(name="A", slug="a", app_url="http://a.local",
                    health_url="http://10.0.0.5:8080/health")
    assert app.health_url == "http://10.0.0.5:8080/health"


def test_app_create_rejects_non_http_health_url():
    with pytest.raises(pydantic.ValidationError):
        AppCreate(name="A", slug="a", app_url="http://a.local", health_url="file:///etc/passwd")


def test_app_create_rejects_non_positive_timeout():
    with pytest.raises(pydantic.ValidationError):
        AppCreate(name="A", slug="a", app_url="http://a.local", health_timeout_ms=0)
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `cd backend && ./venv/bin/pytest tests/test_admin_app_schema.py -v`
Expected: FAIL — `TypeError: AppCreate.__init__() got an unexpected keyword argument 'health_enabled'` atau `ValidationError` untuk `health_url` non-http.

- [ ] **Step 3: Implementasi**

Di `backend/app/modules/admin/schemas.py`:
```python
class AppCreate(BaseModel):
    name: str
    slug: str
    app_url: str
    icon_url: str | None = None
    display_order: int = 0
    is_active: bool = True
    health_enabled: bool = True
    health_url: str | None = None
    health_path: str = "/health"
    health_timeout_ms: int = Field(default=5000, ge=500, le=60_000)

    @field_validator("health_url")
    @classmethod
    def _check_health_url(cls, v: str | None) -> str | None:
        if v is None or v.strip() == "":
            return None
        if not (v.startswith("http://") or v.startswith("https://")):
            raise ValueError("Health URL harus diawali http:// atau https://")
        return v.strip()


class AppUpdate(BaseModel):
    name: str | None = None
    slug: str | None = None
    app_url: str | None = None
    icon_url: str | None = None
    display_order: int | None = None
    is_active: bool | None = None
    health_enabled: bool | None = None
    health_url: str | None = None
    health_path: str | None = None
    health_timeout_ms: int | None = Field(default=None, ge=500, le=60_000)
```
Pastikan `Field` dan `field_validator` ter-import di file itu (`from pydantic import BaseModel, Field, field_validator`).

- [ ] **Step 4: Jalankan test**

Run: `cd backend && ./venv/bin/pytest tests/test_admin_app_schema.py -v`
Expected: 4 passed
Run: `cd backend && ./venv/bin/pytest -v`
Expected: semua passed

- [ ] **Step 5: Commit**

```bash
git add backend/app/modules/admin/schemas.py backend/tests/test_admin_app_schema.py
git commit -m "feat(be): konfigurasi target health per aplikasi di admin"
```

---

### Task 10: Lapisan API frontend + hook preferensi & health

**Files:**
- Modify: `frontend/src/api/config.ts`
- Modify: `frontend/src/api/endpoints/api.service.ts`
- Modify: `frontend/src/api/hooks.ts`
- Create: `frontend/src/lib/appPreferences.ts`

**Interfaces:**
- Consumes: `AppPreferences`, `SortMode`, `ViewMode` (dit definisikan di `appPreferences.ts` pada langkah yang sama); `usePortalApps` yang sudah ada.
- Produces:
  - `api/config.ts`: `BACKEND_CONFIG.paths.portal.health = "/portal/apps/health"`, `BACKEND_CONFIG.paths.users.appPreferences = "/users/me/app-preferences"`.
  - `api/endpoints/api.service.ts`: `export interface PortalAppHealth { app_id: string; status: "up"|"degraded"|"down"|"unknown"; latency_ms: number|null; http_status: number|null; message: string; target: string; checked_at: number }`; `export interface PortalHealthResponse { checked_at: number; results: PortalAppHealth[] }`; `getPortalAppsHealth(refresh?: boolean): Promise<PortalHealthResponse>`; `getAppPreferences(): Promise<AppPreferences>`; `saveAppPreferences(payload: Partial<AppPreferences>): Promise<AppPreferences>`.
  - `api/hooks.ts`: `qkPortal.health = ["portal", "apps", "health"]`, `qkUsers.appPreferences = ["users", "app-preferences"]`, `usePortalAppsHealth(options?)`, `useAppPreferences()`, `useSaveAppPreferences()`.
  - `src/lib/appPreferences.ts`: `SortMode`, `ViewMode`, `HealthStatus`, `CustomCategory`, `AppPreferences`, `DEFAULT_PREFERENCES`, `LEGACY_LS_KEYS`, `filterApps()`, `toggleFavorite()`, `setAppCategory()`, `addCategory()`, `updateCategory()`, `removeCategory()`, `healthStatusMeta()`, `readLegacyPreferences()`.

- [ ] **Step 1: Buat `frontend/src/lib/appPreferences.ts`**

Isi file: tipe + helper murni (tanpa React), sesuai daftar di Interfaces. Perilaku wajib:
- `filterApps(apps, { query, categoryId, sortMode, favorites, appCategories })`:
  - `query` (lowercase, trim) dicocokkan ke `name` atau `slug` (contains).
  - `categoryId === "all"` → semua; `"none"` → app yang tidak punya entri di `appCategories`; selain itu → app yang `appCategories[app.id] === categoryId`.
  - `sortMode === "default"` → urutan input dipertahankan; `"name-asc"` → `localeCompare(b.name, "id")`; `"favorites"` → yang ada di `favorites` didahulukan, tie-break `localeCompare(b.name, "id")`.
  - Tidak mutate array/objek input (return array baru).
- `toggleFavorite(prefs, appId)` → toggle `appId` di `favorites`, objek baru.
- `setAppCategory(prefs, appId, categoryId)` → set `appCategories[appId] = categoryId`; `categoryId === ""` menghapus entri.
- `addCategory(prefs, label, color)` → kategori baru `{ id: generateId(), label, color }` di akhir array; `generateId()` = `Math.random().toString(36).slice(2, 9)`.
- `updateCategory(prefs, id, label, color)` → update label+color kategori tersebut.
- `removeCategory(prefs, id)` → hapus kategori **dan** hapus seluruh entri `appCategories` yang menunjuk id itu.
- `healthStatusMeta(status)` → `{ label, dot, text }`:
  - `up` → `{ label: "Online", dot: "bg-emerald-500", text: "text-emerald-600" }`
  - `degraded` → `{ label: "Gangguan", dot: "bg-amber-500", text: "text-amber-600" }`
  - `down` → `{ label: "Mati", dot: "bg-red-500", text: "text-red-600" }`
  - `unknown` → `{ label: "Belum dicek", dot: "bg-zinc-400", text: "text-muted-foreground" }`
- `readLegacyPreferences()` → baca `LEGACY_LS_KEYS` dari localStorage; return `Partial<AppPreferences>` kalau ada isi, else `null`.

- [ ] **Step 2: Tambahkan path API**

Di `frontend/src/api/config.ts`:
```ts
    portal: {
      apps: "/portal/apps",
      health: "/portal/apps/health",
    },
```
dan di blok `users`:
```ts
      appPreferences: "/users/me/app-preferences",
```

- [ ] **Step 3: Tambahkan service methods**

Di `frontend/src/api/endpoints/api.service.ts`, perbaiki timeout:
```ts
  async getPortalApps(): Promise<...> {
    const { data } = await api.get(BACKEND_CONFIG.paths.portal.apps, {
      timeout: 10000
    })
    return data
  },
```
Tambahkan tipe + method:
```ts
export interface PortalAppHealth {
  app_id: string
  status: "up" | "degraded" | "down" | "unknown"
  latency_ms: number | null
  http_status: number | null
  message: string
  target: string
  checked_at: number
}

export interface PortalHealthResponse {
  checked_at: number
  results: PortalAppHealth[]
}
```
```ts
  async getPortalAppsHealth(refresh = false): Promise<PortalHealthResponse> {
    const { data } = await api.get(BACKEND_CONFIG.paths.portal.health, {
      params: refresh ? { refresh: true } : undefined,
      timeout: 20000,
    })
    return data
  },

  async getAppPreferences(): Promise<AppPreferences> {
    const { data } = await api.get(BACKEND_CONFIG.paths.users.appPreferences, { timeout: 10000 })
    return {
      categories: data.categories ?? [],
      appCategories: data.app_categories ?? {},
      favorites: data.favorites ?? [],
      sortMode: data.sort_mode ?? "default",
      viewMode: data.view_mode ?? "grid",
    }
  },

  async saveAppPreferences(payload: Partial<AppPreferences>): Promise<AppPreferences> {
    const body = {
      ...(payload.categories !== undefined ? { categories: payload.categories } : {}),
      ...(payload.appCategories !== undefined ? { app_categories: payload.appCategories } : {}),
      ...(payload.favorites !== undefined ? { favorites: payload.favorites } : {}),
      ...(payload.sortMode !== undefined ? { sort_mode: payload.sortMode } : {}),
      ...(payload.viewMode !== undefined ? { view_mode: payload.viewMode } : {}),
    }
    const { data } = await api.put(BACKEND_CONFIG.paths.users.appPreferences, body, { timeout: 10000 })
    return {
      categories: data.categories ?? [],
      appCategories: data.app_categories ?? {},
      favorites: data.favorites ?? [],
      sortMode: data.sort_mode ?? "default",
      viewMode: data.view_mode ?? "grid",
    }
  },
```
Mapping ini WAJIB: backend memakai snake_case, FE memakai camelCase.
Import `AppPreferences` dari `@/lib/appPreferences`.

- [ ] **Step 4: Tambahkan hooks**

Di `frontend/src/api/hooks.ts`:
```ts
export const qkPortal = {
  apps: ["portal", "apps"] as const,
  health: ["portal", "apps", "health"] as const,
}
```
dan di `qkUsers` tambahkan `appPreferences: ["users", "app-preferences"] as const,`.

Hook:
```ts
export function usePortalAppsHealth(options?: { enabled?: boolean }) {
  return useQuery<PortalHealthResponse>({
    queryKey: qkPortal.health,
    queryFn: () => apiService.getPortalAppsHealth(false),
    staleTime: 20_000,
    refetchInterval: 30_000,
    enabled: options?.enabled ?? true,
  })
}

export function useAppPreferences() {
  return useQuery<AppPreferences>({
    queryKey: qkUsers.appPreferences,
    queryFn: () => apiService.getAppPreferences(),
    staleTime: 300_000,
  })
}

export function useSaveAppPreferences() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<AppPreferences>) => apiService.saveAppPreferences(payload),
    onSuccess: (data) => {
      qc.setQueryData(qkUsers.appPreferences, data)
    },
  })
}
```

- [ ] **Step 5: Verifikasi typecheck & build**

Run: `cd frontend && npx tsc -b`
Expected: tidak ada error TypeScript.
Run: `cd frontend && npx vite build`
Expected: build sukses.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/appPreferences.ts frontend/src/api/config.ts frontend/src/api/endpoints/api.service.ts frontend/src/api/hooks.ts
git commit -m "feat(fe): layer API health aplikasi dan preferensi user"
```

---

### Task 11: Role reaktif + perbaikan bug "aplikasi hilang"

**Files:**
- Modify: `frontend/src/lib/permissions.ts`
- Create: `frontend/src/hooks/useAuthRoles.ts`
- Modify: `frontend/src/api/hooks.ts`

**Interfaces:**
- Consumes: `readCookie`, `AUTH_COOKIE` dari `@/lib/cookies`; `authBroadcaster` dari `@/stores/authBroadcaster`.
- Produces:
  - `permissions.ts`: `export function parseRolesFromToken(token: string): AuthRoles` — fungsi murni yang mendecode payload JWT; `readAuthRoles()` memakai `parseRolesFromToken`.
  - `useAuthRoles.ts`: `export function useAuthRoles(): string[]` — daftar role gabungan (`groups` + `realmRoles`) yang **mengikuti perubahan token**.
  - `api/hooks.ts`: `usePortalApps()` diperbaiki.

- [ ] **Step 1: Extract `parseRolesFromToken`**

Di `frontend/src/lib/permissions.ts`, ubah `readAuthRoles()` menjadi:
```ts
export function parseRolesFromToken(token: string): AuthRoles {
  if (!token) return { groups: [], realmRoles: [], all: [] }
  const payload = decodeJwtPayload(token)
  if (!payload) return { groups: [], realmRoles: [], all: [] }
  const groups = Array.isArray(payload.groups)
    ? (payload.groups as unknown[]).filter((s): s is string => typeof s === "string")
    : []
  const rawRealm = payload.realm_access
  const realmRoles = rawRealm && Array.isArray((rawRealm as { roles?: unknown[] }).roles)
    ? ((rawRealm as { roles: unknown[] }).roles).filter(
        (s): s is string => typeof s === "string" && !KEYCLOAK_DEFAULT_ROLES.has(s),
      )
    : []
  const set = new Set<string>([...groups, ...realmRoles])
  return { groups, realmRoles, all: Array.from(set) }
}

export function readAuthRoles(): AuthRoles {
  if (typeof document === "undefined") return { groups: [], realmRoles: [], all: [] }
  return parseRolesFromToken(readCookie(AUTH_COOKIE.accessToken))
}
```

- [ ] **Step 2: Buat `frontend/src/hooks/useAuthRoles.ts`**

```ts
/**
 * useAuthRoles — daftar role user yang SELALUsinkron dengan token terbaru.
 *
 * Versi lama (useMemo di halaman portal) hanya membaca role saat mount,
 * sehingga setelah access token di-refresh, role tidak terbaca ulang dan
 * daftar aplikasi bisa kosong sampai halaman di-refresh manual.
 * Hook ini membaca ulang cookie token secara berkala, saat window regain
 * focus, dan saat ada event login/switch account dari tab lain.
 */
import { useEffect, useState } from "react"
import { AUTH_COOKIE, readCookie } from "@/lib/cookies"
import { parseRolesFromToken } from "@/lib/permissions"
import { authBroadcaster } from "@/stores/authBroadcaster"

const POLL_INTERVAL_MS = 15_000

export function useAuthRoles(): string[] {
  const [roles, setRoles] = useState<string[]>(() =>
    parseRolesFromToken(readCookie(AUTH_COOKIE.accessToken)).all,
  )

  useEffect(() => {
    const sync = () => {
      const next = parseRolesFromToken(readCookie(AUTH_COOKIE.accessToken)).all
      setRoles((prev) => {
        if (prev.length === next.length && prev.every((r, i) => r === next[i])) return prev
        return next
      })
    }

    const timer = window.setInterval(sync, POLL_INTERVAL_MS)
    window.addEventListener("focus", sync)
    document.addEventListener("visibilitychange", sync)
    const unsubscribe = authBroadcaster.subscribe(sync)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", sync)
      document.removeEventListener("visibilitychange", sync)
      unsubscribe()
    }
  }, [])

  return roles
}
```
`authBroadcaster.subscribe` harus mengembalikan fungsi unsubscribe — periksa tanda tangannya di `src/stores/authBroadcaster.ts` dan sesuaikan (kalau tidak mengembalikan unsubscribe, panggil `authBroadcaster.subscribe` tanpa menyimpan hasilnya dan relye pada idempotensi broadcaster).

- [ ] **Step 3: Perbaiki `usePortalApps`**

Di `frontend/src/api/hooks.ts`:
```ts
export function usePortalApps(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: qkPortal.apps,
    queryFn: () => apiService.getPortalApps(),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
    retry: 2,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
    enabled: options?.enabled ?? true,
  })
}
```
`placeholderData` butuh import `keepPreviousData` dari `@tanstack/react-query` (atau pakai fungsi `(previous) => previous` seperti di atas agar tidak perlu import tambahan).

- [ ] **Step 4: Verifikasi typecheck & lint**

Run: `cd frontend && npx tsc -b && npx eslint src/hooks/useAuthRoles.ts src/lib/permissions.ts src/api/hooks.ts`
Expected: tanpa error.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/permissions.ts frontend/src/hooks/useAuthRoles.ts frontend/src/api/hooks.ts
git commit -m "fix(fe): role dibaca ulang saat token berubah agar daftar aplikasi tidak kosong"
```

---

### Task 12: Komponen bersama `AppsExplorer` + `HealthBadge` + dua halaman

**Files:**
- Create: `frontend/src/components/portal/HealthBadge.tsx`
- Create: `frontend/src/components/portal/AppsExplorer.tsx`
- Modify: `frontend/src/pages/AppsPage.tsx`
- Modify: `frontend/src/pages/PortalAppsPage.tsx`

**Interfaces:**
- Consumes: `usePortalApps`, `usePortalAppsHealth`, `useAppPreferences`, `useSaveAppPreferences` (Task 10); `useAuthRoles` (Task 11); `filterApps`, `toggleFavorite`, `setAppCategory`, `addCategory`, `updateCategory`, `removeCategory`, `healthStatusMeta`, `DEFAULT_PREFERENCES`, `LEGACY_LS_KEYS`, `readLegacyPreferences` (Task 10); `sortAppsByDisplayOrder`, `filterAppsByUserAccess` dari `@/lib/apps`.
- Produces: `export default function AppsExplorer()` — komponen mandiri tanpa props yang merender seluruh seksi "Aplikasi Tersedia".

- [ ] **Step 1: Buat `frontend/src/components/portal/HealthBadge.tsx`**

Props: `{ status: HealthStatus; latencyMs?: number | null; message?: string; className?: string }`.
Render: `<span title={tooltip}>` berisi titik (`h-2 w-2 rounded-full ${meta.dot}`) + teks `meta.label` (kelas `meta.text`, ukuran `text-[10px]`), tooltip = `${meta.label}${latencyMs != null ? ` · ${latencyMs} ms` : ""}${message ? ` — ${message}` : ""}`. Gunakan `title` native (tanpa dependency tooltip baru).

- [ ] **Step 2: Buat `frontend/src/components/portal/AppsExplorer.tsx`**

Isi komponen (pola UI mengikuti `AppsPage.tsx` yang ada, tapi dengan state dari server):

State & data:
```tsx
const appsQ = usePortalApps()
const healthQ = usePortalAppsHealth()
const prefsQ = useAppPreferences()
const savePrefs = useSaveAppPreferences()
const userRoles = useAuthRoles()
const [categoryFilter, setCategoryFilter] = useState<string>("all")
const [query, setQuery] = useState("")
```

Preferensi:
```tsx
const prefs = prefsQ.data ?? DEFAULT_PREFERENCES
```
Migrasi legacy (sekali): `useEffect` yang, ketika `prefsQ.isSuccess` dan server masih default (`categories.length === 0 && favorites.length === 0`) dan `readLegacyPreferences()` mengembalikan data → panggil `savePrefs.mutate(legacyData)` lalu hapus key legacy dari localStorage. Tambahkan penanda migrasi `localStorage.setItem("portal_prefs_migrated", "1")` agar tidak berulang.

Mutasi preferensi: setiap aksi kategori/favorit/sort/view memanggil `savePrefs.mutate(next)` dengan hasil dari helper pure (optimistic: `setQueryData` lewat `onSuccess` mutation sudah menimpa cache).

Health:
```tsx
const healthByApp = useMemo(() => {
  const map = new Map<string, PortalAppHealth>()
  for (const r of healthQ.data?.results ?? []) map.set(r.app_id, r)
  return map
}, [healthQ.data])
```

Daftar aplikasi:
```tsx
const allApps = useMemo(
  () => sortAppsByDisplayOrder(filterAppsByUserAccess(appsQ.data ?? [], userRoles)),
  [appsQ.data, userRoles],
)
const visibleApps = useMemo(
  () => filterApps(allApps, {
    query,
    categoryId: categoryFilter,
    sortMode: prefs.sortMode,
    favorites: prefs.favorites,
    appCategories: prefs.appCategories,
  }),
  [allApps, query, categoryFilter, prefs],
)
```

Tiga state terpisah (WAJIB — ini inti fix bug):
```tsx
const isLoading = appsQ.isLoading
const isError = appsQ.isError
const hasNoAppsAtAll = !isLoading && !isError && allApps.length === 0
const isEmpty = !isLoading && !isError && allApps.length > 0 && visibleApps.length === 0
```
Render:
- `isError` → banner merah (border-red-300 bg-red-50 dark:bg-red-950/30) berisi judul "Gagal memuat daftar aplikasi", teks "Daftar aplikasi tidak bisa dimuat dari server. Ini bukan berarti Anda kehilangan akses. <pesan error>", dan tombol **Coba Lagi** → `appsQ.refetch()`. Banner ini menggantikan tampilan empty state lama.
- `isLoading` → skeleton 10 kartu (sama seperti sekarang).
- `hasNoAppsAtAll` → empty state "Belum ada aplikasi yang dapat Anda akses" + tombol "Buka Profile" (`navigate("/profile")`).
- `isEmpty` → empty state "Tidak ada aplikasi yang cocok" + tombol "Bersihkan Pencarian" (reset query + categoryFilter ke "all").
- Selain itu → grid (5 kolom) atau list (baris) sesuai `prefs.viewMode`.

Header card:
- Judul "Aplikasi Tersedia" + deskripsi: `{visibleApps.length} dari {allApps.length} aplikasi ditemukan` + `· {favoritesCount} favorit`.
- Ringkasan health: hitung `upCount`, `degradedCount`, `downCount` dari `healthByApp` **hanya untuk app yang tampil**; tampilkan sebagai teks "3 online · 1 gangguan · 1 mati" + tombol **Cek Ulang** → `healthQ.refetch()`; tombol pemicu `apiService.getPortalAppsHealth(true)` (panggil `queryClient.invalidateQueries({ queryKey: qkPortal.health })` setelah fetch refresh agar data segar masuk).
- Badge jumlah di tombol: "Cek Ulang".

Toolbar: input search (dengan `id="portalSearchInput"`), tombol "Kategori" (membuka modal), dropdown "Urutkan" (default / Nama A–Z / Favorit Dulu), toggle grid/list.
Chip filter kategori: deretan chip — "Semua", setiap `prefs.categories` (warna `cat.color`), dan "Tanpa kategori". Chip aktif = `variant="default"`.

Badge status pada kartu aplikasi: ganti titik hijau statis dengan `<HealthBadge status={health?.status ?? "unknown"} ... />`.

Modal kategori: pertahankan modal yang sudah ada (pindah ke file komponen ini), dengan aksi create/edit/delete yang memanggil helper pure lalu `savePrefs.mutate(next)`.

- [ ] **Step 3: Pakai komponen di `AppsPage.tsx`**

Di `frontend/src/pages/AppsPage.tsx`: hapus seluruh implementasi daftar aplikasi (state lokal, `EmptyState`, `CategoryBadge`, `AppCard`, `AppRow`, `CategoryManagerModal`, import `usePortalApps`/`filterAppsByUserAccess`/dsb. yang jadi tidak terpakai) dan ganti dengan:
```tsx
import AppsExplorer from "@/components/portal/AppsExplorer"
...
      <AppsExplorer />
```
Pertahankan `PageHeader` yang ada. Hapus juga `useMemo`/helper yang tidak lagi dipakai agar `eslint` tidak complain.

- [ ] **Step 4: Pakai komponen di `PortalAppsPage.tsx`**

Di `frontend/src/pages/PortalAppsPage.tsx`: ganti seluruh blok `<Card>` "Aplikasi Tersedia" (dan sub-komponen `PortalAppCard`, `PortalAppRow`, `CategoryBadge`, `EmptyState` yang ikut dipakai) dengan `<AppsExplorer />`. Pertahankan: navbar, seksi "Modul Sistem" (mock `AVAILABLE_MODULES`), dialog logout/ganti akun, jam realtime, dan state `activeAccountId`.

- [ ] **Step 5: Verifikasi typecheck, lint, build**

Run: `cd frontend && npx tsc -b && npx eslint src/components/portal src/pages/AppsPage.tsx src/pages/PortalAppsPage.tsx && npx vite build`
Expected: tidak ada error; build sukses.

- [ ] **Step 6: Smoke test manual di browser**

Run: `cd frontend && npx vite dev --host 127.0.0.1 --port 5173` (atau `npm run dev`), lalu buka `http://127.0.0.1:5173/apps` dengan sesi login valid.
Periksa:
1. Daftar aplikasi muncul (bukan "Belum ada aplikasi").
2. Badge status health tampil per app (hijau/amber/merah) dan ringkasan "N online · ..." muncul.
3. Klik "Cek Ulang" → spinner lalu data baru.
4. Matikan backend (`docker compose stop backend`), klik "Coba Lagi" → **banner merah "Gagal memuat daftar aplikasi"** muncul, bukan empty state. Nyalakan lagi backend → banner hilang, daftar kembali.
5. Buat kategori baru → label muncul pada badge app, chip filter kategori muncul, reload halaman → kategori masih ada (tersimpan di server).
6. Ubah "Urutkan" ke "Nama A–Z" → reload → urutannya tetap.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/portal/HealthBadge.tsx frontend/src/components/portal/AppsExplorer.tsx frontend/src/pages/AppsPage.tsx frontend/src/pages/PortalAppsPage.tsx
git commit -m "feat(fe): komponen bersama AppsExplorer dengan badge health dan preferensi server"
```

---

### Task 13: Field health di form admin aplikasi

**Files:**
- Modify: `frontend/src/pages/admin/components/AppFormDialog.tsx`
- Modify: `frontend/src/pages/admin/AdminAppPage.tsx`

**Interfaces:**
- Consumes: tipe app admin yang ada (cari deklarasi tipe di `AdminAppPage.tsx`).
- Produces: empat field baru di form admin — checkbox "Aktifkan pemeriksaan health", input "Health URL (opsional)", input "Health Path", input "Timeout (ms)".

- [ ] **Step 1: Tambah field ke tipe & form**

Di `AdminAppPage.tsx`, tambahkan ke tipe app: `health_enabled: boolean`, `health_url: string | null`, `health_path: string`, `health_timeout_ms: number`.
Di `AppFormDialog.tsx`, tambahkan seksi "Pemeriksaan Health" di bawah field URL aplikasi:
- Checkbox `health_enabled` (label "Aktifkan pemeriksaan health").
- Input `health_url` (placeholder `http://10.0.0.5:8080/health`, helper text "Kosongkan untuk memakai host dari URL aplikasi").
- Input `health_path` (default `/health`).
- Input `health_timeout_ms` (number, default `5000`).
Setiap perubahan `health_enabled` false akan disables input health URL/path/timeout.

- [ ] **Step 2: Verifikasi**

Run: `cd frontend && npx tsc -b && npx eslint src/pages/admin && npx vite build`
Expected: sukses.
Manual: buka `/admin/apps`, edit satu aplikasi, isi Health URL, simpan → data tersimpan (cek via `curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8099/api/admin/apps`).

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/admin/components/AppFormDialog.tsx frontend/src/pages/admin/AdminAppPage.tsx
git commit -m "feat(fe): form admin aplikasi untuk konfigurasi target health"
```

---

### Task 14: Dokumentasi + deploy + verifikasi end-to-end alerting

**Files:**
- Modify: `sinf-auth/DEPLOY.md` (tambah bagian migrasi + seeding alert)
- Modify: `sinf-auth/docs/superpowers/specs/2026-12-12-portal-apps-health-preferences-design.md` (centang status implementasi bila perlu — opsional)

**Interfaces:**
- Consumes: seluruh task sebelumnya.
- Produces: migrasi DB terpasang di server, setting alert ter-seed, dan email alert terverifikasi.

- [ ] **Step 1: Update DEPLOY.md**

Tambahkan bagian di DEPLOY.md setelah langkah migrasi DB:
```markdown
### Health check & alerting aplikasi

Setelah deploy versi baru:

```bash
# 1. Migrasi kolom health + tabel preferensi & state
docker compose exec backend alembic upgrade head

# 2. Seed setting alerting (group "monitoring")
docker compose exec backend python -m app.scripts.seed_settings

# 3. Isi penerima email di Admin → Settings → group "monitoring":
#    alert.emails = ops@uinsa.ac.id,ti@uinsa.ac.id
#    (kosongkan = otomatis pakai email SysAdmin aktif)

# 4. Restart backend supaya background monitor aktif
docker compose restart backend
```

Monitoring berjalan tiap `alert.interval_minutes` (default 5 menit). Email pertama
dikirim saat transisi status terjadi — restart/deploy tidak memicu email.
```

- [ ] **Step 2: Terapkan migrasi ke DB (butuh konfirmasi user)**

Sebelum menjalankan: jelaskan ke user bahwa ini mengubah skema DB produksi dan minta persetujuan.
```bash
cd sinf-auth && docker compose exec backend alembic current
cd sinf-auth && docker compose exec backend alembic upgrade head
cd sinf-auth && docker compose exec backend alembic current
```
Expected: `current` menunjukkan `c1e2f3a4b5d6` (head baru).

- [ ] **Step 3: Seed setting alerting**

```bash
cd sinf-auth && docker compose exec backend python -m app.scripts.seed_settings
```
Expected: ringkasan seed memuat 6 key `alert.*`.

- [ ] **Step 4: Restart backend & verifikasi health endpoint**

```bash
cd sinf-auth && docker compose restart backend && sleep 5
curl -s http://127.0.0.1:8001/health
```
Lalu dengan token:
```bash
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8001/api/portal/apps/health
```
Expected: JSON `results` berisi status per app.

- [ ] **Step 5: Uji email alert end-to-end**

Cara tercepat: set `alert.interval_minutes` = 1 di Admin → Settings, lalu paksa satu app jadi "mati" (ubah `health_url` app uji ke `http://127.0.0.1:9/health` — port tertutup), tunggu ≤ 2 menit, periksa inbox. Setelah uji, kembalikan `health_url` dan `alert.interval_minutes` ke `5`.

- [ ] **Step 6: Verifikasi preferensi lintas akun**

Login di browser sebagai user A, buat kategori "Uji A", logout; login sebagai user B → daftar kategori harus kosong (tidak ada "Uji A"), dan `GET /api/users/me/app-preferences` untuk B mengembalikan default.

- [ ] **Step 7: Commit**

```bash
git add DEPLOY.md
git commit -m "docs: prosedur deploy health check dan alerting aplikasi"
```

---

## Self-Review

**1. Spec coverage:**
- Status health per app (up/degraded/down/unknown) → Task 2, 3, 5, 12.
- Probe TCP + HTTP, host/port/IP lokal, health path → Task 2, 3.
- Konfigurasi target health per app oleh admin → Task 4, 9, 13.
- Preferensi server (kategori/label, bookmark, urutan, view) → Task 4, 6, 10, 12.
- Filter per kategori → Task 10 (`filterApps`), Task 12 (chip).
- Fix "aplikasi hilang" (timeout, keepPreviousData, role reaktif, state error jujur) → Task 10 (timeout), Task 11 (role + query), Task 12 (state terpisah).
- Alerting email (matikan/gangguan/pulih/renotify, penerima, cooldown, baseline) → Task 1, 7, 8, 14.
- Setting group "monitoring" → Task 1, 8.
- Migration & deploy → Task 4, 14.
- Tidak ada grafik uptime / integrasi eksternal → memang tidak ada task; sesuai Non-goals.

**2. Step scan:** Setiap step menyebut file, nama fungsi, dan nilai konkret. Task 12 adalah satu-satunya step besar (komponen FE) — dipecah di dalam lewat sub-step per bagian (state, header, toolbar, grid/list, modal) agar tidak ada satu file > 400 baris.

**3. Type consistency:**
- `HealthTarget`/`HealthResult` dipakai konsisten di Task 2 → 3 → 5 → 8.
- `decide_alert_action` (Task 7) dipakai `build_transition` (Task 8) dengan nama argumen yang sama.
- `AppPreferencesOut`/`AppPreferencesUpdate`/`merge_preferences` (Task 6) tidak dipakai di FE; FE memakai tipe TS `AppPreferences` (Task 10). **Nama field berbeda dan harus dipetakan**: backend memakai snake_case (`app_categories`), FE memakai camelCase (`appCategories`). Mapping WAJIB ada di `api.service.ts` — response backend dinormalisasi sebelum sampai ke komponen. Tanpa mapping ini, `appCategories` selalu `{}` dan filter kategori tidak pernah aktif.
- `healthStatusMeta` (Task 10) dipakai `HealthBadge` (Task 12).

**4. Review Focus:** 5 kelas kegagalan dipetakan ke test: (1) target malformed → `test_parse_*` + `test_probe_*` (Task 2, 3); (2) app mati terdeteksi → `test_probe_down_when_port_closed` (Task 3) + `test_up_to_down_notifies` (Task 7); (3) email bomb → `test_cooldown_suppresses_new_alert`, `test_no_renotify_before_interval`, `test_first_observation_is_baseline_no_email` (Task 7, 8); (4) role basi → `useAuthRoles` + `test_merge_*` tidak relevan; verifikasi manual Task 12 langkah 6 poin 4; (5) preferensi bocor antar akun → verifikasi manual Task 14 langkah 6.

**5. Proportion:** Plan ini 14 task dengan ~120 langkah; spec-nya 3 subsistem (health, alert, preferensi) + 1 fix bug. Rasio masuk akal — bagian terbesar (Task 12) adalah komponen FE yang memang butuh deskripsi struktural, bukan transkripsi kode.
