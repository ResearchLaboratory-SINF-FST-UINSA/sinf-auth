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

import asyncio
import os
import re
import shutil
import tempfile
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
#: Sampai kapan lookup login dianggap gagal (detik epoch).
_github_login_failed_until: float = 0.0


async def github_login() -> str | None:
    """Login akun pemilik token GitHub (di-cache 10 menit).

    Dipakai untuk membedakan "owner adalah organisasi" vs "owner adalah
    akun user": endpoint pembuatan repo berbeda (`/orgs/{org}/repos` vs
    `/user/repos`).

    Kalau lookup gagal (jaringan putus, rate limit), login terakhir yang
    diketahui tetap dipakai — bukan dianggap "bukan user". Salah classify
    membuat POST ke `/orgs/<akun-user>/repos` yang dibalas 404.
    """
    global _github_login_cache, _github_login_failed_until
    token = github_token()
    if not token:
        return None
    now = time.time()
    last_known = _github_login_cache[1] if _github_login_cache else None
    if _github_login_cache and now - _github_login_cache[0] < 600:
        return last_known
    if now < _github_login_failed_until:
        return last_known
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
        _github_login_failed_until = now + 60
        return last_known
    if res.status_code != 200:
        _github_login_failed_until = now + 60
        return last_known
    login = res.json().get("login")
    if login:
        _github_login_cache = (now, str(login))
        _github_login_failed_until = 0.0
        return str(login)
    _github_login_failed_until = now + 60
    return last_known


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
    user_path = "https://api.github.com/user/repos"
    org_path = f"https://api.github.com/orgs/{owner}/repos"
    # Kandidat endpoint diurutkan sesuai hasil pemeriksaan owner. Kalau
    # pemeriksaan itu gagal (jaringan/rate limit), owner dikira organisasi
    # dulu — endpoint org akan membalas 404, lalu dicoba endpoint user.
    if await github_owner_is_user():
        paths = [user_path, org_path]
    else:
        paths = [org_path, user_path]

    res = None
    async with httpx.AsyncClient(timeout=15.0) as client:
        for path in paths:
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
            if res.status_code != 404:
                break
    if res is not None and res.status_code in (404, 422):
        # Nama repo sudah dipakai (422) atau endpoint yang dipakai tidak
        # bisa melihat repo tersebut (404) — cek apakah repo sebenarnya
        # sudah ada sebelum menyebutnya gagal.
        async with httpx.AsyncClient(timeout=15.0) as client:
            for lookup in (
                f"https://api.github.com/repos/{owner}/{name}",
                f"https://api.github.com/user/repos/{name}",
            ):
                res = await client.get(
                    lookup, headers={"Authorization": f"Bearer {token}"}
                )
                if res.status_code == 200:
                    return IntegrationResult(
                        True, False, res.json().get("html_url")
                    )
                if res.status_code != 404:
                    break
    return _failed(f"GitHub: HTTP {res.status_code if res else 0} — {res.text[:200] if res else ''}")


def _normalize_repo_ref(ref: str) -> str:
    """Samakan berbagai bentuk input repo menjadi `owner/repo`.

    Formulir dikirimkan bebas (user bisa paste `https://github.com/owner/repo`
    atau `owner/repo`), sedangkan endpoint GitHub hanya menerima `owner/repo`.
    Tanpa normalisasi, request menjadi `/repos/https://github.com/...` dan
    GitHub membalas 404 padahal repo-nya ada.
    """
    value = (ref or "").strip()
    value = re.sub(r"^https?://(www\.)?github\.com/", "", value, flags=re.I)
    value = re.sub(r"^git@github\.com:", "", value, flags=re.I)
    value = re.sub(r"^github\.com/", "", value, flags=re.I)
    value = value.removesuffix(".git").strip("/")
    return value


async def github_fork_repo(*, repo_url: str, name: str) -> IntegrationResult:
    """Fork repo sumber ke owner target (organisasi atau akun user)."""
    token = github_token()
    if not token:
        return _simulated("github", f"Repo '{name}' akan di-fork (simulasi)")
    source_ref = _normalize_repo_ref(repo_url)
    if source_ref.count("/") != 1:
        return _failed(
            f"URL repo sumber tidak valid: '{repo_url}' "
            "(harus 'owner/repo' atau URL GitHub)"
        )
    owner = await github_owner()
    if source_ref.split("/")[0].lower() == owner.lower():
        # GitHub tidak bisa melakukan fork ke akun yang sudah menjadi
        # pemilik repo sumber. Untuk kasus ini repo tujuan dibuat baru
        # dan isinya disalin dari repo sumber (setara fork).
        return await _copy_repo_content(
            source_ref=source_ref, dest_name=name, owner=owner, token=token
        )
    payload: dict = {"name": name}
    # Fork ke organisasi hanya valid kalau owner-nya memang organisasi;
    # kalau owner adalah akun user, fork mengikuti akun pemilik token.
    if not await github_owner_is_user():
        payload["organization"] = github_org()
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.post(
            f"https://api.github.com/repos/{source_ref}/forks",
            json=payload,
            headers=headers,
        )
        if res.status_code in (200, 201):
            return IntegrationResult(True, False, res.json().get("html_url"))
        if res.status_code == 202:
            # Fork diproses antrean di sisi GitHub — repo baru belum tentu
            # ada. Tunggu sebentar lalu ambil URL-nya.
            found = await _wait_for_fork(client, source_ref, name, headers)
            if found:
                return IntegrationResult(True, False, found)
            return _failed(
                f"Fork '{source_ref}' diproses antrean tapi repo '{name}' "
                "belum muncul — coba provisioning ulang beberapa saat lagi"
            )
        if res.status_code == 422:
            # Repo dengan nama itu sudah ada — ambil URL-nya saja.
            existing = await client.get(
                f"https://api.github.com/repos/{await github_owner()}/{name}",
                headers=headers,
            )
            if existing.status_code == 200:
                return IntegrationResult(True, False, existing.json().get("html_url"))
        if res.status_code == 404:
            return _failed(
                f"Repo sumber '{source_ref}' tidak ditemukan atau tidak bisa "
                "diakses oleh akun ini"
            )
    return _failed(f"GitHub: HTTP {res.status_code} — {res.text[:200]}")


async def _wait_for_fork(
    client: httpx.AsyncClient, name: str, headers: dict
) -> str | None:
    """Tunggu repo fork muncul, lalu kembalikan URL-nya.

    GitHub membuat fork secara asinkron: status 202 dijawab sebelum repo
    benar-benar ada, jadi kita poll sebentar.
    """
    owner = await github_owner()
    for _ in range(6):
        res = await client.get(
            f"https://api.github.com/repos/{owner}/{name}", headers=headers
        )
        if res.status_code == 200:
            return res.json().get("html_url")
        await asyncio.sleep(1.5)
    return None


async def _copy_repo_content(
    *, source_ref: str, dest_name: str, owner: str, token: str
) -> IntegrationResult:
    """Buat repo baru berisi salinan isi repo sumber.

    Dipakai saat repo sumber dan repo tujuan sama-sama milik akun yang
    sama — GitHub menolak fork ke akun pemilik repo.
    """
    created = await github_create_repo(name=dest_name, description="")
    if not created.ok:
        return created
    if not await _git_mirror_push(
        source_ref=source_ref, dest_ref=f"{owner}/{dest_name}", token=token
    ):
        return _failed(
            f"Repo '{dest_name}' dibuat tapi isi repo sumber '{source_ref}' "
            "gagal disalin — repo masih kosong"
        )
    return IntegrationResult(
        True, False, created.external_id, f"Disalin dari repo '{source_ref}'"
    )


async def _git_mirror_push(*, source_ref: str, dest_ref: str, token: str) -> bool:
    """Salin seluruh ref repo sumber ke repo tujuan lewat `git push --mirror`."""
    workdir = Path(tempfile.mkdtemp(prefix="gh-mirror-"))
    try:
        askpass = workdir / "askpass.sh"
        askpass.write_text(
            "#!/bin/sh\n"
            'case "$1" in\n'
            '*Username*) echo "x-access-token";;\n'
            '*) echo "$GH_MIRROR_TOKEN";;\n'
            "esac\n"
        )
        askpass.chmod(0o700)
        env = {
            **os.environ,
            "GIT_ASKPASS": str(askpass),
            "GH_MIRROR_TOKEN": token,
            "GIT_TERMINAL_PROMPT": "0",
        }
        clone = await asyncio.create_subprocess_exec(
            "git",
            "clone",
            "--mirror",
            f"https://github.com/{source_ref}.git",
            str(workdir / "src.git"),
            env=env,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, clone_err = await clone.communicate()
        if clone.returncode != 0:
            logger.warning(
                "git clone repo sumber '%s' gagal: %s",
                source_ref,
                clone_err.decode(errors="ignore")[-200:],
            )
            return False
        push = await asyncio.create_subprocess_exec(
            "git",
            "-C",
            str(workdir / "src.git"),
            "push",
            "--mirror",
            f"https://github.com/{dest_ref}.git",
            env=env,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, push_err = await push.communicate()
        if push.returncode != 0:
            logger.warning(
                "git push mirror ke '%s' gagal: %s",
                dest_ref,
                push_err.decode(errors="ignore")[-200:],
            )
            return False
        return True
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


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


def portainer_verify_tls() -> bool:
    """Verifikasi sertifikat TLS Portainer.

    Portainer di 75.75.75.52:9444 memakai sertifikat self-signed, jadi
    verifikasi standar gagal. Nilai ini bisa dimatikan lewat setting
    `deploy.portainer.verify_tls`.
    """
    raw = get_runtime_value(
        "deploy.portainer.verify_tls", settings.DEPLOY_PORTAINER_VERIFY_TLS
    )
    if isinstance(raw, bool):
        return raw
    return str(raw).strip().lower() not in ("0", "false", "no", "off", "")


def portainer_configured() -> bool:
    return bool(portainer_url() and portainer_token())


async def portainer_list_endpoints() -> list[dict]:
    """Daftar environment (endpoint) yang terdaftar di Portainer.

    Dipakai admin UI untuk memilih target deployment — tiap environment
    punya tipe (standalone/swarm) dan status konektivitas.
    """
    if not portainer_configured():
        return []
    try:
        async with httpx.AsyncClient(
            timeout=15.0, verify=portainer_verify_tls()
        ) as client:
            res = await client.get(
                f"{portainer_url().rstrip('/')}/api/endpoints",
                headers={"X-API-Key": portainer_token()},
            )
    except httpx.HTTPError as exc:
        logger.warning("Gagal membaca daftar endpoint Portainer: %s", exc)
        return []
    if res.status_code != 200:
        logger.warning(
            "Portainer /api/endpoints membalas HTTP %s — %s",
            res.status_code,
            res.text[:200],
        )
        return []
    out: list[dict] = []
    for item in res.json() or []:
        snapshots = item.get("Snapshots") or []
        swarm = bool(snapshots and snapshots[0].get("Swarm"))
        out.append(
            {
                "id": item.get("Id"),
                "name": item.get("Name") or "",
                "type": "swarm" if swarm else "standalone",
                "status": item.get("Status"),
                "url": item.get("URL") or "",
            }
        )
    out.sort(key=lambda item: item["id"] or 0)
    return out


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
    # Portainer 2.33 memakai endpoint `POST /api/stacks/create/standalone/string`
    # dengan field payload lowercase. Endpoint lama `POST /api/stacks` sudah
    # dibalas 405.
    try:
        async with httpx.AsyncClient(
            timeout=30.0, verify=portainer_verify_tls()
        ) as client:
            res = await client.post(
                f"{portainer_url().rstrip('/')}/api/stacks/create/standalone/string",
                params={"endpointId": endpoint_id},
                json={
                    "name": stack_name,
                    "stackFileContent": compose_content,
                    "env": [{"name": k, "value": v} for k, v in env.items()],
                },
                headers={"X-API-Key": portainer_token()},
            )
    except httpx.HTTPError as exc:
        return _failed(f"Portainer tidak bisa dihubungi: {exc}")
    if res.status_code in (200, 201):
        return IntegrationResult(True, False, str(res.json().get("Id", "")))
    return _failed(f"Portainer: HTTP {res.status_code} — {res.text[:300]}")


async def portainer_stop_stack(*, stack_id: str) -> IntegrationResult:
    if not portainer_configured():
        return _simulated("portainer", f"Stack '{stack_id}' akan dihentikan (simulasi)")
    async with httpx.AsyncClient(
        timeout=30.0, verify=portainer_verify_tls()
    ) as client:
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
