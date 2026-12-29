"""Tes integrasi GitHub — pemilihan endpoint pembuatan repo.

`labsifst` adalah akun user, bukan organisasi. Kalau pemeriksaan owner
gagal (jaringan putus / rate limit), kode tidak boleh mengira owner
adalah organisasi lalu POST ke `/orgs/labsifst/repos` (dibalas 404).
"""
from __future__ import annotations

import httpx
import pytest

from app.modules.deployments import integrations


class _FakeResponse:
    def __init__(self, status_code: int, payload: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = text or str(self._payload)

    def json(self) -> dict:
        return self._payload


class _FakeClient:
    """Catat path yang dipanggil dan balas sesuai skenario."""

    calls: list[tuple[str, str]] = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def get(self, url: str, headers=None):
        _FakeClient.calls.append(("GET", url))
        if url.endswith("/user"):
            raise httpx.ConnectError("jaringan putus")
        return _FakeResponse(200, {"login": "labsifst", "html_url": "https://github.com/labsifst/x"})

    async def post(self, url: str, json=None, headers=None):
        _FakeClient.calls.append(("POST", url))
        if "/orgs/" in url:
            return _FakeResponse(404, {"message": "Not Found"})
        return _FakeResponse(201, {"html_url": f"https://github.com/labsifst/{json['name']}"})


@pytest.fixture
def fake_github(monkeypatch):
    _FakeClient.calls = []
    monkeypatch.setattr(integrations, "github_token", lambda: "token-uji")
    monkeypatch.setattr(integrations, "github_org", lambda: "labsifst")
    monkeypatch.setattr(integrations.httpx, "AsyncClient", _FakeClient)
    # Paksa lookup login gagal dan tidak ada cache login sebelumnya.
    monkeypatch.setattr(integrations, "_github_login_cache", None)
    monkeypatch.setattr(integrations, "_github_login_failed_until", float("inf"))
    return _FakeClient


async def test_create_repo_fallback_ke_user_endpoint(fake_github):
    """Lookup login gagal → endpoint user tetap dipakai (bukan org)."""
    result = await integrations.github_create_repo(name="App-Uji-2026")
    assert result.ok is True
    assert result.external_id == "https://github.com/labsifst/App-Uji-2026"
    posted = [url for method, url in fake_github.calls if method == "POST"]
    assert posted[0] == "https://api.github.com/orgs/labsifst/repos"
    assert posted[1] == "https://api.github.com/user/repos"


class _FakeClientExistingRepo(_FakeClient):
    """Repo sudah ada: POST dibalas 404, GET mengembalikan repo."""

    async def post(self, url: str, json=None, headers=None):
        _FakeClient.calls.append(("POST", url))
        return _FakeResponse(404, {"message": "Not Found"})

    async def get(self, url: str, headers=None):
        _FakeClient.calls.append(("GET", url))
        if url.endswith("/user"):
            raise httpx.ConnectError("jaringan putus")
        return _FakeResponse(
            200, {"html_url": f"https://github.com/labsifst/{url.rsplit('/', 1)[-1]}"}
        )


async def test_create_repo_yang_sudah_ada_dianggap_berhasil(fake_github, monkeypatch):
    """GitHub membalas 404/422 kalau nama repo sudah dipakai → cek repo."""
    monkeypatch.setattr(integrations.httpx, "AsyncClient", _FakeClientExistingRepo)
    result = await integrations.github_create_repo(name="App-Uji-2026")
    assert result.ok is True
    assert result.external_id == "https://github.com/labsifst/App-Uji-2026"


async def test_login_gagal_tetap_pakai_login_terakhir(monkeypatch):
    """Kalau lookup gagal, login terakhir yang diketahui tetap dipakai."""
    monkeypatch.setattr(integrations, "github_token", lambda: "token-uji")
    monkeypatch.setattr(integrations, "_github_login_cache", (0.0, "labsifst"))
    monkeypatch.setattr(integrations, "_github_login_failed_until", float("inf"))
    assert await integrations.github_login() == "labsifst"
