"""Adapter integrasi eksternal untuk modul App Deployment.

Modul ini memanggil GitHub, Portainer, Cloudflare, dan menulis Docker secret.
Semua adapter
memakai pola yang sama:

- **Terkonfigurasi** → perform request HTTP sungguhan.
- **Belum terkonfigurasi** → operasi dicatat sebagai *simulasi*: alur tetap
  jalan (status naik, ID_external dibuat), tapi tidak ada resource sungguhan
  yang disentuh. Ini membuat seluruh siklus hidup proyek bisa diuji di
  lingkungan development tanpa kredensial.

Nilai konfigurasi diambil dari env (lihat `app.core.config.Settings`) dan
bisa dioverride live dari Admin UI lewat tabel `settings` — dengan begitu
admin tidak perlu rebuild container saat kredensial berubah.
"""
from __future__ import annotations

import os
import re
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

import httpx

from app.core.config import settings
from app.core.logging import get_logger
from app.core.runtime_config import get_runtime_value

logger = get_logger(__name__)


@dataclass
class IntegrationResult:
    """Hasil satu operasi integrasi."""

    ok: bool
    simulated: bool
    external_id: str | None = None
    message: str = ""

    def to_dict(self) -> dict:
        return {
            "ok": self.ok,
            "simulated": self.simulated,
            "external_id": self.external_id,
            "message": self.message,
        }


def _simulated(prefix: str, message: str) -> IntegrationResult:
    """Hasil simulasi: operasi dianggap berhasil, ID palsu dibuat."""
    return IntegrationResult(
        ok=True,
        simulated=True,
        external_id=f"sim-{prefix}-{uuid.uuid4().hex[:10]}",
        message=message,
    )


def _failed(message: str) -> IntegrationResult:
    return IntegrationResult(ok=False, simulated=False, message=message)


# ======================================================================
# GitHub
# ======================================================================

def github_token() -> str:
    return str(get_runtime_value("deploy.github.token", settings.DEPLOY_GITHUB_TOKEN) or "")


def github_org() -> str:
    return str(
        get_runtime_value("deploy.github.org", settings.DEPLOY_GITHUB_ORG) or "labsifst"
    )


def github_configured() -> bool:
    return bool(github_token())


_github_login_cache: tuple[float, str] | None = None


async def github_login() -> str | None:
    """Login akun pemilik token GitHub (di-cache 10 menit).

    Dipakai untuk membedakan "owner adalah organisasi" vs "owner adalah
    akun user": endpoint pembuatan repo berbeda (`/orgs/{org}/repos` vs
    `/user/repos`).
    """
    global _github_login_cache
    token = github_token()
    if not token:
        return None
    now = time.time()
    if _github_login_cache and now - _github_login_cache[0] < 600:
        return _github_login_cache[1]
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(
                "https://api.github.com/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github+json",
                },
            )
    except httpx.HTTPError:
        return None
    if res.status_code != 200:
        return None
    login = res.json().get("login")
    if login:
        _github_login_cache = (now, str(login))
    return str(login) if login else None


async def github_owner() -> str:
    """Owner repo yang efektif: akun user pemilik token atau organisasi."""
    owner = github_org()
    if await github_owner_is_user():
        login = await github_login()
        if login:
            return str(login)
    return owner


async def github_owner_is_user() -> bool:
    """True kalau owner yang dikonfigurasi adalah akun user, bukan org.

    labsifst di GitHub adalah akun *user* — memakai endpoint org akan
    membalas 404 dan repo tidak pernah dibuat.
    """
    owner = github_org()
    login = await github_login()
    if not login:
        return False
    return owner.lower() == login.lower()


async def github_create_repo(
    *,
    name: str,
    private: bool = True,
    description: str = "",
) -> IntegrationResult:
    """Buat repo baru di owner target (organisasi atau akun user)."""
    token = github_token()
    if not token:
        return _simulated("github", f"Repo '{name}' akan dibuat (simulasi)")
    owner = github_org()
    path = (
        "https://api.github.com/user/repos"
        if await github_owner_is_user()
        else f"https://api.github.com/orgs/{owner}/repos"
    )
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.post(
            path,
            json={"name": name, "private": private, "description": description},
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
    if res.status_code in (200, 201):
        return IntegrationResult(True, False, res.json().get("html_url"))
    if res.status_code == 422:
        # Repo sudah ada — bukan kegagalan fatal, ambil URL-nya saja.
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(
                f"https://api.github.com/repos/{owner}/{name}",
                headers={"Authorization": f"Bearer {token}"},
            )
        if res.status_code == 200:
            return IntegrationResult(True, False, res.json().get("html_url"))
    return _failed(f"GitHub: HTTP {res.status_code} — {res.text[:200]}")


async def github_fork_repo(*, repo_url: str, name: str) -> IntegrationResult:
    """Fork repo pribadi ke organisasi target."""
    token = github_token()
    if not token:
        return _simulated("github", f"Repo '{name}' akan di-fork (simulasi)")
    payload: dict = {"name": name}
    # Fork ke organisasi hanya valid kalau owner-nya memang organisasi;
    # kalau owner adalah akun user, fork mengikuti akun pemilik token.
    if not await github_owner_is_user():
        payload["organization"] = github_org()
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.post(
            f"https://api.github.com/repos/{repo_url}/forks",
            json=payload,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
            },
        )
    if res.status_code in (200, 201):
        return IntegrationResult(True, False, res.json().get("html_url"))
    return _failed(f"GitHub: HTTP {res.status_code} — {res.text[:200]}")


async def github_add_collaborator(
    *, repo: str, username: str, permission: str = "push"
) -> IntegrationResult:
    """Undang user sebagai collaborator repo (default hak push)."""
    token = github_token()
    if not token:
        return _simulated("github", f"{username} akan jadi collaborator (simulasi)")
    owner = await github_owner()
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.put(
            f"https://api.github.com/repos/{owner}/{repo}/collaborators/{username}",
            json={"permission": permission},
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
    if res.status_code in (201, 204):
        return IntegrationResult(
            True,
            False,
            message=f"{username} diundang sebagai collaborator (perlu diterima di GitHub)",
        )
    return _failed(f"GitHub: HTTP {res.status_code} — {res.text[:200]}")


async def github_remove_collaborator(*, repo: str, username: str) -> IntegrationResult:
    token = github_token()
    if not token:
        return _simulated("github", f"{username} akan dicabut dari repo (simulasi)")
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.delete(
            f"https://api.github.com/repos/{await github_owner()}/{repo}/collaborators/{username}",
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
            },
        )
    if res.status_code in (204, 404):
        return IntegrationResult(True, False)
    return _failed(f"GitHub: HTTP {res.status_code} — {res.text[:200]}")


# ======================================================================
# Portainer
# ======================================================================

def portainer_url() -> str:
    return str(get_runtime_value("deploy.portainer.url", settings.DEPLOY_PORTAINER_URL) or "")


def portainer_token() -> str:
    return str(
        get_runtime_value("deploy.portainer.token", settings.DEPLOY_PORTAINER_TOKEN) or ""
    )


def portainer_configured() -> bool:
    return bool(portainer_url() and portainer_token())


async def portainer_deploy_stack(
    *,
    stack_name: str,
    compose_content: str,
    env: dict[str, str],
    endpoint_id: int | None = None,
) -> IntegrationResult:
    """Kirim stack docker-compose ke Portainer.

    `endpoint_id` menentukan host target (lihat daftar endpoint di
    Portainer). Nilai 0/tidak diisi → deploy ditolak, karena endpoint 0
    bukan host yang valid.
    """
    if not portainer_configured():
        return _simulated("portainer", f"Stack '{stack_name}' akan dideploy (simulasi)")
    if not endpoint_id:
        return _failed(
            "Portainer: endpoint target belum dikonfigurasi "
            "(isi di Admin UI → App Deployment → Konfigurasi)"
        )
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.post(
            f"{portainer_url().rstrip('/')}/api/stacks",
            params={"type": 2, "method": "string", "endpointId": endpoint_id},
            json={
                "Name": stack_name,
                "StackFileContent": compose_content,
                "Env": [{"name": k, "value": v} for k, v in env.items()],
            },
            headers={"X-API-Key": portainer_token()},
        )
    if res.status_code in (200, 201):
        return IntegrationResult(True, False, str(res.json().get("Id", "")))
    return _failed(f"Portainer: HTTP {res.status_code} — {res.text[:200]}")


async def portainer_stop_stack(*, stack_id: str) -> IntegrationResult:
    if not portainer_configured():
        return _simulated("portainer", f"Stack '{stack_id}' akan dihentikan (simulasi)")
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.post(
            f"{portainer_url().rstrip('/')}/api/stacks/{stack_id}/stop",
            headers={"X-API-Key": portainer_token()},
        )
    if res.status_code < 400:
        return IntegrationResult(True, False, stack_id)
    return _failed(f"Portainer: HTTP {res.status_code} — {res.text[:200]}")


# ======================================================================
# Cloudflare Tunnel
# ======================================================================

def cloudflare_zone_id() -> str:
    return str(
        get_runtime_value("deploy.cloudflare.zone_id", settings.DEPLOY_CLOUDFLARE_ZONE_ID) or ""
    )


def cloudflare_token() -> str:
    return str(
        get_runtime_value("deploy.cloudflare.token", settings.DEPLOY_CLOUDFLARE_TOKEN) or ""
    )


def cloudflare_configured() -> bool:
    return bool(cloudflare_zone_id() and cloudflare_token())


async def cloudflare_create_record(
    *, hostname: str, target: str
) -> IntegrationResult:
    """Buat record CNAME ke tunnel."""
    if not cloudflare_configured():
        return _simulated("cloudflare", f"Record '{hostname}' akan dibuat (simulasi)")
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.post(
            f"https://api.cloudflare.com/client/v4/zones/{cloudflare_zone_id()}/dns_records",
            json={"type": "CNAME", "name": hostname, "content": target, "ttl": 1},
            headers={
                "Authorization": f"Bearer {cloudflare_token()}",
                "Content-Type": "application/json",
            },
        )
    if res.status_code in (200, 201):
        return IntegrationResult(True, False, res.json().get("result", {}).get("id"))
    return _failed(f"Cloudflare: HTTP {res.status_code} — {res.text[:200]}")


async def cloudflare_delete_record(*, record_id: str) -> IntegrationResult:
    if not cloudflare_configured():
        return _simulated("cloudflare", f"Record '{record_id}' akan dihapus (simulasi)")
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.delete(
            f"https://api.cloudflare.com/client/v4/zones/{cloudflare_zone_id()}/dns_records/{record_id}",
            headers={"Authorization": f"Bearer {cloudflare_token()}"},
        )
    if res.status_code < 400:
        return IntegrationResult(True, False, record_id)
    return _failed(f"Cloudflare: HTTP {res.status_code} — {res.text[:200]}")


# ======================================================================
# Docker Secrets
# ======================================================================

def docker_secret_dir() -> str:
    return str(
        get_runtime_value("deploy.docker_secret.dir", settings.DEPLOY_DOCKER_SECRET_DIR)
        or "/opt/sinf-secrets"
    )


def docker_secret_configured(base_dir: str | None = None) -> bool:
    """Secret bisa ditulis kalau direktori target bisa dibuat/diisi.

    Tidak seperti integrasi lain, "konfigurasi" di sini adalah kondisi
    filesystem, bukan token: Docker secret memang file di host. Kalau
    direktori belum ada, yang dicek adalah induknya — supaya deploy
    pertama di host baru tetap bisa membuat direktorinya sendiri.
    """
    directory = Path(base_dir or docker_secret_dir())
    probe = directory
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent
    return probe.is_dir() and os.access(probe, os.W_OK)


def docker_secret_path(*, stack_name: str, key: str, base_dir: str | None = None) -> str:
    """Path file secret. Nama file disanitasi supaya aman di filesystem."""
    safe_stack = re.sub(r"[^A-Za-z0-9_.-]", "_", stack_name)
    safe_key = re.sub(r"[^A-Za-z0-9_.-]", "_", key)
    return str(Path(base_dir or docker_secret_dir()) / safe_stack / safe_key)


async def docker_secret_write(
    *, stack_name: str, key: str, value: str, base_dir: str | None = None
) -> IntegrationResult:
    """Tulis nilai secret sebagai file yang bisa di-mount ke container.

    File disimpan dengan mode 0600 di dalam direktori ber-mode 0700, jadi
    hanya user docker daemon yang bisa membacanya.
    """
    if not docker_secret_configured(base_dir):
        return _simulated(
            "docker-secret", f"Secret '{key}' akan ditulis (simulasi)"
        )
    path = Path(docker_secret_path(stack_name=stack_name, key=key, base_dir=base_dir))
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        os.chmod(path.parent, 0o700)
        # Tulis lewat file sementara lalu rename supaya container tidak
        # pernah membaca file setengah tertulis.
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(value, encoding="utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(path)
    except OSError as exc:
        return _failed(f"Docker Secret: gagal menulis '{key}' — {exc}")
    return IntegrationResult(True, False, str(path))


async def docker_secret_delete(
    *, stack_name: str, key: str, base_dir: str | None = None
) -> IntegrationResult:
    """Hapus file secret. Tidak ada file → dianggap sudah bersih."""
    if not docker_secret_configured(base_dir):
        return _simulated("docker-secret", f"Secret '{key}' akan dihapus (simulasi)")
    path = Path(docker_secret_path(stack_name=stack_name, key=key, base_dir=base_dir))
    try:
        path.unlink(missing_ok=True)
    except OSError as exc:
        return _failed(f"Docker Secret: gagal menghapus '{key}' — {exc}")
    return IntegrationResult(True, False, str(path))


# ======================================================================
# Ringkasan status integrasi (untuk UI admin)
# ======================================================================

def integration_status() -> dict[str, bool]:
    return {
        "github": github_configured(),
        "portainer": portainer_configured(),
        "cloudflare": cloudflare_configured(),
        "docker_secrets": docker_secret_configured(),
    }
