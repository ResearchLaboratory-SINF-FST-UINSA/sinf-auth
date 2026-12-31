import os
from pathlib import Path
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


# Env yang dikenali. Urutan dicek dari paling spesifik (env-<APP_ENV>.local)
# ke paling generik (.env). Tidak semua kombinasi dipakai; konvensi yang
# dipakai repo ini:
#   .env                       — override lokal (gitignored)
#   .env.development           — default untuk `APP_ENV=development`
#   .env.staging               — default untuk `APP_ENV=staging`
#   .env.production            — default untuk `APP_ENV=production`
#   .env.example               — template/placeholder, TIDAK diload
AppEnv = Literal["development", "staging", "production"]


def _resolve_env_files() -> list[str]:
    """Tentukan urutan file env yang akan dibaca pydantic-settings.

    Urutan prioritas rendah → tinggi (file terakhir menimpa sebelumnya):
        .env.<APP_ENV>             (default per environment, committed)
        .env                       (override lokal, gitignored — berisi
                                    secret/values yang tidak boleh commit)
    File yang tidak ada diabaikan otomatis oleh pydantic-settings.

    Catatan: `.env` SELALU menang supaya nilai di mesin lokal (file
    gitignored) bisa override placeholder dari file `.env.<APP_ENV>`
    yang di-commit. Pola ini konsisten dengan dokumentasi di `.env.example`.
    """
    backend_dir = Path(__file__).resolve().parents[2]
    app_env = os.getenv("APP_ENV", "development").lower()

    candidates = [
        backend_dir / f".env.{app_env}",
        backend_dir / ".env",
    ]
    return [str(p) for p in candidates if p.exists()]


class Settings(BaseSettings):
    # ------------------------------------------------------------------
    # Environment
    # ------------------------------------------------------------------
    APP_ENV: AppEnv = "development"
    APP_NAME: str = "SINF One Gate Auth Node"
    APP_VERSION: str = "0.1.0"

    # ------------------------------------------------------------------
    # Runtime
    # ------------------------------------------------------------------
    DEBUG: bool = True
    LOG_LEVEL: str = "DEBUG"          # DEBUG | INFO | WARNING | ERROR | CRITICAL
    LOG_FORMAT: str = "plain"         # plain | json
    HOST: str = "0.0.0.0"
    PORT: int = 8001

    # ------------------------------------------------------------------
    # Prefix route API
    # ------------------------------------------------------------------
    # Base path semua endpoint backend, mis. "/api" atau "/api/v1".
    # WAJIB diisi dari env — tidak ada default, supaya tidak diam-diam
    # memakai prefix yang berbeda dari yang FE/ingress_expect.
    API_PREFIX: str

    # ------------------------------------------------------------------
    # Integrasi eksternal
    # ------------------------------------------------------------------
    DATABASE_URL: str
    DATABASE_URL_SYNC: str

    KEYCLOAK_URL: str
    KEYCLOAK_REALM: str
    KEYCLOAK_CLIENT_ID: str
    KEYCLOAK_AUTHZ_CLIENT_ID: str = ""
    KEYCLOAK_CLIENT_SECRET: str = ""
    KEYCLOAK_ADMIN_CLIENT_ID: str = "admin-cli"
    KEYCLOAK_ADMIN_CLIENT_SECRET: str = ""

    # SSO (OIDC Authorization Code flow via Keycloak hosted login page).
    # `SSO_REDIRECT_URI` = URL callback BE yang harus didaftarkan di
    # Keycloak client. `FRONTEND_BASE_URL` = origin FE yang menerima token
    # lewat URL fragment setelah callback berhasil. Override per environment.
    SSO_REDIRECT_URI: str = ""
    FRONTEND_BASE_URL: str = ""

    # CORS
    CORS_ORIGINS: str = "*"

    # SMTP
    SMTP_HOST: str
    SMTP_PORT: int = 587
    SMTP_USER: str
    SMTP_PASS: str
    SMTP_SECURE: bool = False
    SMTP_FROM_NAME: str = "One App API"
    SMTP_FROM_EMAIL: str
    SMTP_REPLY_TO_NAME: str = "One App API"
    SMTP_MAIL_TEST_TO: str = ""

    # Monitoring / alerting aplikasi
    ALERT_ENABLED: bool = True
    ALERT_EMAILS: str = ""
    ALERT_INTERVAL_MINUTES: int = 5
    ALERT_RENOTIFY_HOURS: int = 6
    ALERT_NOTIFY_RECOVERY: bool = True
    ALERT_NOTIFY_DEGRADED: bool = True

    # ------------------------------------------------------------------
    # Modul Service Form — App Deployment
    # ------------------------------------------------------------------
    # Rentang host port yang boleh dialokasikan ke aplikasi.
    DEPLOY_PORT_RANGE_START: int = 20000
    DEPLOY_PORT_RANGE_END: int = 49151
    # Domain dasar untuk subdomain aplikasi.
    DEPLOY_SUBDOMAIN_DOMAIN: str = "sinflab.my.id"
    # Batas total perpanjangan masa aktif (hari) per proyek.
    DEPLOY_EXTENSION_MAX_DAYS: int = 14
    # Organization GitHub tempat repo dibuat.
    DEPLOY_GITHUB_ORG: str = "labsifst"
    DEPLOY_GITHUB_TOKEN: str = ""
    DEPLOY_PORTAINER_URL: str = ""
    DEPLOY_PORTAINER_TOKEN: str = ""
    # Portainer 75.75.75.52:9444 memakai sertifikat self-signed, jadi
    # verifikasi TLS harus dimatikan secara eksplisit.
    DEPLOY_PORTAINER_VERIFY_TLS: bool = False
    DEPLOY_CLOUDFLARE_ZONE_ID: str = ""
    DEPLOY_CLOUDFLARE_TOKEN: str = ""
    # Direktori tempat secret aplikasi ditulis sebagai file Docker secret.
    # Path ini harus berada di host yang menjalankan docker daemon, karena
    # compose mereferensikannya lewat `secrets: file:`.
    DEPLOY_DOCKER_SECRET_DIR: str = "/opt/sinf-secrets"

    # ------------------------------------------------------------------
    # Object storage (Silo / MinIO)
    # ------------------------------------------------------------------
    # Dipakai modul App Deployment untuk membuat bucket per proyek.
    S3_ENDPOINT_URL: str = ""
    S3_PUBLIC_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    S3_BUCKET_NAME: str = ""
    S3_REGION: str = "us-east-1"
    SILO_CONSOLE_URL: str = ""
    SILO_CONSOLE_ACCESS_KEY: str = ""
    SILO_CONSOLE_SECRET_KEY: str = ""

    # ------------------------------------------------------------------
    # Remote Gateway
    # ------------------------------------------------------------------
    # Master key enkripsi secret kredensial gateway (Fernet key,
    # base64url 32 byte). WAJIB di production — key hilang berarti semua
    # secret gateway tidak bisa didekripsi.
    GATEWAY_SECRET_KEY: str = ""
    # Shared secret untuk endpoint tukar-token internal yang dipakai
    # service proxy SINF Gate mengambil kredensial gateway.
    GATEWAY_SERVICE_TOKEN: str = ""
    # Masa berlaku token sesi broker (menit) — batas idle. Digeser
    # setiap kali sesi disegarkan.
    GATEWAY_SESSION_TTL_MINUTES: int = 15
    # Batas mutlak umur token sesi (menit). Tidak pernah digeser saat
    # sesi disegarkan, jadi token bocor punya umur maksimum yang pasti.
    GATEWAY_SESSION_HARD_TTL_MINUTES: int = 480
    # Base URL service proxy SINF Gate — dipakai menyusun URL sesi yang
    # dibuka user di browser.
    GATEWAY_PROXY_BASE_URL: str = "https://gw.sinflab.my.id"

    # ------------------------------------------------------------------
    # WOL (Wake-on-LAN)
    # ------------------------------------------------------------------
    # URL service WOL agent — container terpisah yang satu-satunya
    # pemegang akses broadcast LAN. Dijangkau lewat host.docker.internal
    # karena agent jalan dengan network_mode: host.
    WOL_AGENT_URL: str = "http://host.docker.internal:9100"
    # Shared secret between backend dan agent (header X-WOL-Token).
    # Kosong = agent akan menolak semua permintaan (fail-closed).
    WOL_AGENT_TOKEN: str = ""
    # Timeout (detik) saat memanggil agent.
    WOL_AGENT_TIMEOUT: float = 5.0
    # Timeout (detik) untuk perintah shutdown remote — DCOM/WMI butuh waktu
    # jauh lebih lama daripada cek status biasa.
    WOL_SHUTDOWN_TIMEOUT: float = 60.0
    # Kunci enkripsi kredensial remote shutdown (password). Boleh berupa
    # Fernet key atau passphrase bebas. Kosong = password tidak bisa disimpan.
    WOL_CREDENTIALS_KEY: str = ""

    # Brand & FE-build env (VITE_*). Tidak dipakai BE runtime — di-seed
    # ke tabel settings agar admin UI bisa override tanpa rebuild FE.
    VITE_APP_NAME: str = ""
    VITE_APP_DESCRIPTION: str = ""
    VITE_APP_URL: str = ""
    VITE_FAVICON_URL: str = ""
    VITE_LOGO_URL: str = ""
    VITE_OG_IMAGE: str = ""
    VITE_PRIMARY_COLOR: str = ""

    # ------------------------------------------------------------------
    # Validators
    # ------------------------------------------------------------------
    @field_validator("APP_ENV", mode="before")
    @classmethod
    def _normalize_app_env(cls, v: str) -> str:
        v = (v or "development").strip().lower()
        if v not in ("development", "staging", "production"):
            raise ValueError(
                f"APP_ENV harus salah satu dari development/staging/production, dapat: {v!r}"
            )
        return v

    @field_validator("LOG_LEVEL", mode="before")
    @classmethod
    def _normalize_log_level(cls, v: str) -> str:
        v = (v or "").strip().upper()
        if v not in ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"):
            raise ValueError(f"LOG_LEVEL tidak valid: {v!r}")
        return v

    @field_validator("API_PREFIX", mode="before")
    @classmethod
    def _normalize_api_prefix(cls, v: str | None) -> str:
        v = (v or "").strip()
        if not v:
            raise ValueError(
                "API_PREFIX wajib diisi, mis. /api atau /api/v1"
            )
        if not v.startswith("/"):
            v = "/" + v
        # Buang slash di ujung supaya "/api/" dan "/api" sama.
        while v.endswith("/") and len(v) > 1:
            v = v[:-1]
        return v

    @field_validator("GATEWAY_SESSION_TTL_MINUTES", mode="before")
    @classmethod
    def _normalize_gateway_ttl(cls, v: int | str | None) -> int:
        try:
            ttl = int(v) if v is not None else 15
        except (TypeError, ValueError):
            raise ValueError(
                f"GATEWAY_SESSION_TTL_MINUTES harus angka bulat, dapat {v!r}"
            )
        if ttl <= 0:
            raise ValueError(
                f"GATEWAY_SESSION_TTL_MINUTES harus > 0, dapat {ttl}"
            )
        return ttl

    @field_validator("GATEWAY_SESSION_HARD_TTL_MINUTES", mode="before")
    @classmethod
    def _normalize_gateway_hard_ttl(cls, v: int | str | None) -> int:
        try:
            ttl = int(v) if v is not None else 480
        except (TypeError, ValueError):
            raise ValueError(
                f"GATEWAY_SESSION_HARD_TTL_MINUTES harus angka bulat, dapat {v!r}"
            )
        if ttl <= 0:
            raise ValueError(
                f"GATEWAY_SESSION_HARD_TTL_MINUTES harus > 0, dapat {ttl}"
            )
        return ttl

    @model_validator(mode="after")
    def _require_gateway_key_in_production(self) -> "Settings":
        """Production tanpa master key gateway = semua secret gateway tidak
        bisa didekripsi. Gagalkan saat startup, bukan saat user butuh."""
        if self.APP_ENV == "production" and not (self.GATEWAY_SECRET_KEY or "").strip():
            raise ValueError(
                "GATEWAY_SECRET_KEY wajib diisi pada APP_ENV=production. "
                "Generate dengan: python -c \"from cryptography.fernet import Fernet;"
                " print(Fernet.generate_key().decode())\""
            )
        return self

    # ------------------------------------------------------------------
    # Derived properties
    # ------------------------------------------------------------------
    @property
    def is_development(self) -> bool:
        return self.APP_ENV == "development"

    @property
    def is_staging(self) -> bool:
        return self.APP_ENV == "staging"

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        if not self.CORS_ORIGINS or self.CORS_ORIGINS == "*":
            return ["*"]
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def token_endpoint(self) -> str:
        return f"{self.KEYCLOAK_URL.rstrip('/')}/realms/{self.KEYCLOAK_REALM}/protocol/openid-connect/token"

    @property
    def jwks_uri(self) -> str:
        return f"{self.KEYCLOAK_URL.rstrip('/')}/realms/{self.KEYCLOAK_REALM}/protocol/openid-connect/certs"

    @property
    def admin_realm_endpoint(self) -> str:
        return f"{self.KEYCLOAK_URL.rstrip('/')}/admin/realms/{self.KEYCLOAK_REALM}"

    @property
    def keycloak_auth_endpoint(self) -> str:
        """URL Keycloak hosted login page (OIDC authorization endpoint)."""
        return (
            f"{self.KEYCLOAK_URL.rstrip('/')}/realms/"
            f"{self.KEYCLOAK_REALM}/protocol/openid-connect/auth"
        )

    @property
    def keycloak_logout_endpoint(self) -> str:
        """URL Keycloak end-session (OIDC RP-Initiated Logout).

        Dipakai untuk front-channel logout — terminate Keycloak SSO session
        sehingga user tidak auto-login lagi di app lain.
        """
        return (
            f"{self.KEYCLOAK_URL.rstrip('/')}/realms/"
            f"{self.KEYCLOAK_REALM}/protocol/openid-connect/logout"
        )

    @property
    def docs_url(self) -> str | None:
        # Swagger / ReDoc hanya untuk non-production. Di production dimatikan
        # supaya endpoint `/docs` & `/redoc` tidak bocor informasi surface.
        return "/docs" if not self.is_production else None

    @property
    def redoc_url(self) -> str | None:
        return "/redoc" if not self.is_production else None

    @property
    def openapi_url(self) -> str | None:
        return "/openapi.json" if not self.is_production else None

    model_config = SettingsConfigDict(
        env_file=_resolve_env_files(),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )


# Singleton instance yang dipakai di seluruh app. Side-effect: membaca env
# files di import-time. Jika ingin reset (mis. testing), instantiate ulang
# dengan `Settings()`.
settings = Settings()
