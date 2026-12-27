"""Deploy aplikasi ke VM target via SSH.

Dipakai kalau admin memilih target deployment = `vm` di Admin UI. Alurnya:

1. Hubung ke VM dengan kredensial yang disimpan di konfigurasi runtime
   (password atau private key).
2. Tulis file Docker secret (mode 0600) di direktori secret pada VM.
3. Tulis `docker-compose.yml` dan `.env` (mode 0600) di direktori deploy.
4. Jalankan `docker compose up -d`.

Nilai rahasia tidak pernah masuk ke file compose maupun isi `.env` — hanya
berada di file secret yang hanya bisa dibaca user deploy di VM tersebut.
"""
from __future__ import annotations

import base64
import shlex

import asyncssh

from app.core.logging import get_logger
from app.modules.deployments.config import AUTH_SSH_KEY, DeployConfig

logger = get_logger(__name__)


class VmDeployError(Exception):
    """Kegagalan deploy ke VM."""


def _b64(value: str) -> str:
    return base64.b64encode(value.encode("utf-8")).decode("ascii")


async def _connect(config: DeployConfig):
    kwargs: dict = {
        "host": config.vm_host,
        "port": config.vm_port,
        "username": config.vm_username,
        "known_hosts": None,  # host key tidak diverifikasi (lab internal)
    }
    if config.vm_auth_type == AUTH_SSH_KEY:
        if not config.vm_private_key:
            raise VmDeployError("Private key VM belum diisi di konfigurasi")
        kwargs["client_keys"] = [asyncssh.import_private_key(config.vm_private_key)]
    else:
        if not config.vm_password:
            raise VmDeployError("Password VM belum diisi di konfigurasi")
        kwargs["password"] = config.vm_password
    try:
        return await asyncssh.connect(**kwargs)
    except Exception as exc:  # noqa: BLE001 - pesan error diteruskan ke caller
        raise VmDeployError(f"Gagal konek ke VM {config.vm_host}:{config.vm_port} — {exc}") from exc


async def _write_file(conn, path: str, content: str, mode: int) -> None:
    """Tulis file di VM lewat shell (base64 supaya aman dari quoting)."""
    quoted = shlex.quote(path)
    cmd = (
        f"mkdir -p $(dirname {quoted}) && "
        f"chmod 700 $(dirname {quoted}) && "
        f"printf %s {_b64(content)} | base64 -d > {quoted} && "
        f"chmod {mode:o} {quoted}"
    )
    result = await conn.run(cmd, check=False)
    if result.exit_status != 0:
        raise VmDeployError(
            f"Gagal menulis {path} di VM — {result.stderr.strip()[:300]}"
        )


async def deploy_to_vm(
    *,
    config: DeployConfig,
    stack_name: str,
    compose_content: str,
    env: dict[str, str],
    secrets: dict[str, str],
) -> dict:
    """Deploy stack ke VM. Return dict berisi status & pesan log."""
    if not config.vm_configured:
        raise VmDeployError(
            "Kredensial VM belum lengkap — isi di Admin UI (App Deployment → Konfigurasi)"
        )
    conn = await _connect(config)
    try:
        secret_dir = config.docker_secret_dir.rstrip("/")
        for key, value in secrets.items():
            await _write_file(
                conn, f"{secret_dir}/{stack_name}/{key}", value, 0o600
            )
        deploy_dir = f"/opt/sinf-apps/{stack_name}"
        await _write_file(conn, f"{deploy_dir}/docker-compose.yml", compose_content, 0o600)
        env_body = "".join(f"{k}={v}\n" for k, v in env.items())
        await _write_file(conn, f"{deploy_dir}/.env", env_body, 0o600)

        command = (
            f"cd {shlex.quote(deploy_dir)} && "
            "(docker compose version >/dev/null 2>&1 && docker compose up -d "
            "|| docker-compose up -d)"
        )
        result = await conn.run(command, check=False)
        if result.exit_status != 0:
            raise VmDeployError(
                f"docker compose gagal di VM — {result.stderr.strip()[:300] or result.stdout.strip()[:300]}"
            )
        log = (result.stdout or "").strip() or "stack di-up"
        return {
            "ok": True,
            "simulated": False,
            "external_id": stack_name,
            "message": f"Deploy ke VM {config.vm_host} berhasil — {log[:200]}",
        }
    finally:
        conn.close()
