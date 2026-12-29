"""Konfigurasi runtime modul App Deployment.

Semua nilai disimpan di tabel `settings` (group `deployment`) supaya admin
bisa mengubahnya dari UI Admin tanpa rebuild container. Secret — password
VM, private key, dan connection string database — disimpan sebagai
ciphertext Fernet (`app.core.crypto`), bukan plaintext di DB.

Value non-secret (host, port, username, endpoint Portainer, direktori
secret) dibaca apa adanya; value secret didekripsi saat dibaca dan
dienkripsi saat ditulis.

Konvensi: `None` = "jangan diubah", `""` = "kosongkan".
"""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import crypto
from app.modules.admin.service import SettingsService, get_cached_setting

SETTING_GROUP = "deployment"

KEY_VM_HOST = "deploy.vm.host"
KEY_VM_PORT = "deploy.vm.port"
KEY_VM_USERNAME = "deploy.vm.username"
KEY_VM_AUTH_TYPE = "deploy.vm.auth_type"
KEY_VM_PASSWORD = "deploy.vm.password"
KEY_VM_PRIVATE_KEY = "deploy.vm.private_key"
KEY_DB_URL = "deploy.db.url"
KEY_DB_ADMIN_URL = "deploy.db.admin_url"
KEY_PORTAINER_ENDPOINT = "deploy.portainer.endpoint_id"
KEY_PORTAINER_URL = "deploy.portainer.url"
KEY_PORTAINER_VERIFY_TLS = "deploy.portainer.verify_tls"
KEY_SECRET_DIR = "deploy.docker_secret.dir"
KEY_TARGET = "deploy.target"
KEY_SECRET_DELIVERY = "deploy.secret_delivery"

SECRET_KEYS: tuple[str, ...] = (
    KEY_VM_PASSWORD,
    KEY_VM_PRIVATE_KEY,
    KEY_DB_URL,
    KEY_DB_ADMIN_URL,
)

AUTH_PASSWORD = "password"
AUTH_SSH_KEY = "ssh_key"

TARGET_PORTAINER = "portainer"
TARGET_VM = "vm"

# Cara secret dikirim ke stack yang dideploy.
#   "env"        → nilai diambil dari DB (terenkripsi) lalu dikirim sebagai
#                   environment variable stack (praktik yang sudah dipakai
#                   stack mahasiswa).
#   "docker_file" → nilai ditulis sebagai file Docker secret (mode 0600) di
#                   host target dan di-mount ke /run/secrets/<KEY>.
DELIVERY_ENV = "env"
DELIVERY_DOCKER_FILE = "docker_file"

# key → (type, is_secret, label, default)
SPEC: dict[str, tuple[str, bool, str, object]] = {
    KEY_VM_HOST: ("string", False, "Host VM tujuan deployment", ""),
    KEY_VM_PORT: ("number", False, "Port SSH VM tujuan", 22),
    KEY_VM_USERNAME: ("string", False, "User SSH VM tujuan", ""),
    KEY_VM_AUTH_TYPE: ("string", False, "Metode autentikasi VM", AUTH_PASSWORD),
    KEY_VM_PASSWORD: ("string", True, "Password VM tujuan", ""),
    KEY_VM_PRIVATE_KEY: ("string", True, "Private key VM tujuan (PEM)", ""),
    KEY_DB_URL: (
        "string",
        True,
        "Connection string database aplikasi (kosong = dari database per proyek)",
        "",
    ),
    KEY_DB_ADMIN_URL: (
        "string",
        True,
        "Connection string admin server database (untuk provisioning)",
        "",
    ),
    KEY_PORTAINER_ENDPOINT: ("number", False, "Endpoint Portainer target", 0),
    KEY_PORTAINER_URL: (
        "string",
        False,
        "URL API Portainer",
        "https://75.75.75.52:9444",
    ),
    KEY_PORTAINER_VERIFY_TLS: (
        "string",
        False,
        "Verifikasi sertifikat TLS Portainer (true | false)",
        "false",
    ),
    KEY_SECRET_DIR: ("string", False, "Direktori file Docker secret", "/opt/sinf-secrets"),
    KEY_TARGET: ("string", False, "Target deployment (portainer | vm)", TARGET_PORTAINER),
    KEY_SECRET_DELIVERY: (
        "string",
        False,
        "Pengiriman secret (env | docker_file)",
        DELIVERY_ENV,
    ),
}


@dataclass
class DeployConfig:
    """Snapshot konfigurasi deployment."""

    vm_host: str = ""
    vm_port: int = 22
    vm_username: str = ""
    vm_auth_type: str = AUTH_PASSWORD
    vm_password: str | None = None
    vm_private_key: str | None = None
    db_url: str | None = None
    db_admin_url: str | None = None
    portainer_endpoint_id: int | None = None
    portainer_url: str = ""
    portainer_verify_tls: bool = False
    docker_secret_dir: str = "/opt/sinf-secrets"
    target: str = TARGET_PORTAINER
    secret_delivery: str = DELIVERY_ENV

    @property
    def vm_configured(self) -> bool:
        """Kredensial VM sudah lengkap (host + user + auth)."""
        if not self.vm_host or not self.vm_username:
            return False
        if self.vm_auth_type == AUTH_SSH_KEY:
            return bool(self.vm_private_key)
        return bool(self.vm_password)

    @property
    def db_configured(self) -> bool:
        return bool(self.db_url)


async def _read(db: AsyncSession, key: str) -> object | None:
    return await get_cached_setting(key, db)


async def load_config(db: AsyncSession) -> DeployConfig:
    """Baca konfigurasi deployment dari tabel `settings`."""
    host = str(await _read(db, KEY_VM_HOST) or "")
    port_raw = await _read(db, KEY_VM_PORT)
    try:
        port = int(port_raw) if port_raw not in (None, "") else 22
    except (TypeError, ValueError):
        port = 22
    username = str(await _read(db, KEY_VM_USERNAME) or "")
    auth_type = str(await _read(db, KEY_VM_AUTH_TYPE) or AUTH_PASSWORD)
    if auth_type not in (AUTH_PASSWORD, AUTH_SSH_KEY):
        auth_type = AUTH_PASSWORD

    password = crypto.decrypt_secret(await _read(db, KEY_VM_PASSWORD))
    private_key = crypto.decrypt_secret(await _read(db, KEY_VM_PRIVATE_KEY))
    db_url = crypto.decrypt_secret(await _read(db, KEY_DB_URL))
    db_admin_url = crypto.decrypt_secret(await _read(db, KEY_DB_ADMIN_URL))

    endpoint_raw = await _read(db, KEY_PORTAINER_ENDPOINT)
    try:
        endpoint_id = int(endpoint_raw) if endpoint_raw not in (None, "") else None
    except (TypeError, ValueError):
        endpoint_id = None

    portainer_url = str(await _read(db, KEY_PORTAINER_URL) or "")
    verify_raw = await _read(db, KEY_PORTAINER_VERIFY_TLS)
    verify_tls = str(verify_raw).strip().lower() not in (
        "0",
        "false",
        "no",
        "off",
        "",
    )

    secret_dir = str(await _read(db, KEY_SECRET_DIR) or SPEC[KEY_SECRET_DIR][3])

    target = str(await _read(db, KEY_TARGET) or TARGET_PORTAINER)
    if target not in (TARGET_PORTAINER, TARGET_VM):
        target = TARGET_PORTAINER

    delivery = str(await _read(db, KEY_SECRET_DELIVERY) or DELIVERY_ENV)
    if delivery not in (DELIVERY_ENV, DELIVERY_DOCKER_FILE):
        delivery = DELIVERY_ENV

    return DeployConfig(
        vm_host=host,
        vm_port=port,
        vm_username=username,
        vm_auth_type=auth_type,
        vm_password=password,
        vm_private_key=private_key,
        db_url=db_url,
        db_admin_url=db_admin_url,
        portainer_endpoint_id=endpoint_id,
        portainer_url=portainer_url,
        portainer_verify_tls=verify_tls,
        docker_secret_dir=secret_dir,
        target=target,
        secret_delivery=delivery,
    )


async def save_config(db: AsyncSession, payload: dict) -> DeployConfig:
    """Simpan konfigurasi deployment.

    Field secret: `None` berarti tidak diubah, `""` berarti dikosongkan.
    Field non-secret: `None` berarti tidak diubah.
    """
    service = SettingsService(db)
    for key, (type_, is_secret, label, _default) in SPEC.items():
        if key not in payload:
            continue
        value = payload.get(key)
        if value is None:
            continue
        value = str(value).strip() if type_ == "string" else value
        if is_secret:
            stored = crypto.encrypt_secret(value) or ""
        else:
            stored = str(value)
        await service.upsert_by_key(
            key=key,
            value=stored,
            type_=type_,
            group=SETTING_GROUP,
            is_secret=is_secret,
            description=label,
        )
    return await load_config(db)


def to_public(config: DeployConfig) -> dict:
    """Serialisasi config untuk UI — nilai secret tidak pernah ikut."""
    return {
        "vm": {
            "host": config.vm_host,
            "port": config.vm_port,
            "username": config.vm_username,
            "auth_type": config.vm_auth_type,
            "password_configured": bool(config.vm_password),
            "private_key_configured": bool(config.vm_private_key),
            "configured": config.vm_configured,
        },
        "db": {
            "url_configured": bool(config.db_url),
            "admin_url_configured": bool(config.db_admin_url),
        },
        "portainer": {
            "endpoint_id": config.portainer_endpoint_id,
            "url": config.portainer_url,
            "verify_tls": config.portainer_verify_tls,
        },
        "docker_secret": {"dir": config.docker_secret_dir},
        "target": config.target,
        "secret_delivery": config.secret_delivery,
        "keys": list(SPEC.keys()),
    }
