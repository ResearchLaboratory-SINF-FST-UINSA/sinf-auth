"""Klien API console Silo (object storage lab).

Silo **bukan** MinIO: API admin MinIO (`/minio/admin/v3/...`) ditolak
server dengan `XMinioAdminVersionMismatch` saat mode single. Yang tersedia
adalah API console Silo sendiri di `/api/v1/...` — login pakai accessKey &
secretKey user console, lalu session disimpan sebagai cookie `token`.

API ini dipakai untuk membuat **user IAM per proyek** beserta policy yang
hanya mengizinkan akses ke bucket milik proyek tersebut, sehingga kredensial
yang dipakai aplikasi tidak bisa menyentuh bucket proyek lain.
"""
from __future__ import annotations

import json
from dataclasses import dataclass

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class SiloError(Exception):
    """Panggilan API console Silo gagal."""


@dataclass
class SiloConfig:
    base_url: str
    access_key: str
    secret_key: str
    timeout: float = 20.0

    @property
    def configured(self) -> bool:
        return bool(self.base_url and self.access_key and self.secret_key)


def silo_config() -> SiloConfig:
    return SiloConfig(
        base_url=str(settings.SILO_CONSOLE_URL or "").rstrip("/"),
        access_key=str(settings.SILO_CONSOLE_ACCESS_KEY or ""),
        secret_key=str(settings.SILO_CONSOLE_SECRET_KEY or ""),
    )


class SiloClient:
    """Client API console Silo dengan session login."""

    def __init__(self, config: SiloConfig | None = None):
        self.config = config or silo_config()
        self._client = httpx.Client(
            base_url=self.config.base_url,
            timeout=self.config.timeout,
            follow_redirects=True,
        )
        self._logged_in = False

    # -- internals ----------------------------------------------------
    def _login(self) -> None:
        if self._logged_in:
            return
        if not self.config.configured:
            raise SiloError(
                "Console Silo belum dikonfigurasi (SILO_CONSOLE_URL, "
                "SILO_CONSOLE_ACCESS_KEY, SILO_CONSOLE_SECRET_KEY)"
            )
        resp = self._client.post(
            "/api/v1/login",
            json={
                "accessKey": self.config.access_key,
                "secretKey": self.config.secret_key,
            },
        )
        if resp.status_code not in (200, 204):
            raise SiloError(f"Silo: login gagal (HTTP {resp.status_code})")
        self._logged_in = True

    def _request(self, method: str, path: str, *, json_body: dict | None = None) -> httpx.Response:
        self._login()
        resp = self._client.request(method, path, json=json_body)
        if resp.status_code == 401:
            self._logged_in = False
            self._login()
            resp = self._client.request(method, path, json=json_body)
        return resp

    # -- users --------------------------------------------------------
    def list_users(self) -> list[dict]:
        resp = self._request("GET", "/api/v1/users")
        if resp.status_code != 200:
            raise SiloError(f"Silo: gagal membaca daftar user (HTTP {resp.status_code})")
        return list(resp.json().get("users") or [])

    def user_exists(self, access_key: str) -> bool:
        try:
            return any(u.get("accessKey") == access_key for u in self.list_users())
        except SiloError:
            return False

    def create_user(
        self, *, access_key: str, secret_key: str, policies: list[str]
    ) -> None:
        resp = self._request(
            "POST",
            "/api/v1/users",
            json_body={
                "accessKey": access_key,
                "secretKey": secret_key,
                "groups": [],
                "policies": policies,
            },
        )
        if resp.status_code not in (200, 201, 204):
            raise SiloError(
                f"Silo: gagal membuat user '{access_key}' (HTTP {resp.status_code})"
            )

    def set_user_secret(self, *, access_key: str, secret_key: str) -> None:
        """Ganti secret key user (rotasi kredensial)."""
        resp = self._request(
            "POST",
            "/api/v1/account/change-user-password",
            json_body={"selectedUser": access_key, "newSecretKey": secret_key},
        )
        if resp.status_code not in (200, 201, 204):
            raise SiloError(
                f"Silo: gagal mengganti secret user '{access_key}' (HTTP {resp.status_code})"
            )

    def delete_user(self, access_key: str) -> None:
        resp = self._request("DELETE", f"/api/v1/user/{access_key}")
        if resp.status_code not in (200, 204, 404):
            raise SiloError(
                f"Silo: gagal menghapus user '{access_key}' (HTTP {resp.status_code})"
            )

    # -- policies -----------------------------------------------------
    def list_policies(self) -> list[dict]:
        resp = self._request("GET", "/api/v1/policies")
        if resp.status_code != 200:
            raise SiloError(f"Silo: gagal membaca daftar policy (HTTP {resp.status_code})")
        return list(resp.json().get("policies") or [])

    def policy_exists(self, name: str) -> bool:
        try:
            return any(p.get("name") == name for p in self.list_policies())
        except SiloError:
            return False

    def create_policy(self, *, name: str, policy: dict) -> None:
        resp = self._request(
            "POST",
            "/api/v1/policies",
            json_body={"name": name, "policy": json.dumps(policy)},
        )
        if resp.status_code not in (200, 201, 204):
            raise SiloError(
                f"Silo: gagal membuat policy '{name}' (HTTP {resp.status_code})"
            )

    def delete_policy(self, name: str) -> None:
        resp = self._request("DELETE", f"/api/v1/policy/{name}")
        if resp.status_code not in (200, 204, 404):
            raise SiloError(
                f"Silo: gagal menghapus policy '{name}' (HTTP {resp.status_code})"
            )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "SiloClient":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


def bucket_policy(bucket_name: str) -> dict:
    """Policy S3 yang hanya mengizinkan akses ke satu bucket."""
    return {
        "Version": "2012-10-17",
        "Statement": [
            {
                "Effect": "Allow",
                "Action": ["s3:*"],
                "Resource": [
                    f"arn:aws:s3:::{bucket_name}",
                    f"arn:aws:s3:::{bucket_name}/*",
                ],
            }
        ],
    }
