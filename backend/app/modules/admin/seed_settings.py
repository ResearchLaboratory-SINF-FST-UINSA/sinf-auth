"""Seed konfigurasi runtime dari env ke tabel `settings`.

Dipakai saat pertama kali setup, atau saat env baru ditambahkan.
Idempotent — kalau entry sudah ada, nilainya di-update dari env
(kecuali field yang sengaja dikunci).

Cara pakai (dari direktori backend):
    # Seed dari .env aktif (Settings instance)
    python -m app.scripts.seed_settings

    # Seed dengan key tertentu saja (test/dev)
    python -m app.scripts.seed_settings --only app.name smtp.host

    # Mode preview — print apa yang akan di-seed tanpa nulis ke DB
    python -m app.scripts.seed_settings --dry-run

Daftar env yang di-seed didefinisikan di `SEEDABLE_ENVS` di bawah.
Field dengan `is_secret=True` akan di-mask di UI (lihat SettingOut)
dan tidak di-print ke log.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from app.core.config import settings


@dataclass(frozen=True)
class SeedSpec:
    """Satu konfigurasi yang siap di-seed ke DB."""

    env_attr: str               # nama atribut di Settings instance
    db_key: str                 # key unik di tabel settings
    group: str                  # group untuk pengelompokan UI
    type_: str                  # 'string' | 'number' | 'boolean' | 'json'
    description: str            # helper text di UI
    is_secret: bool = False     # mask di response
    # Kalau True, nilai existing di DB TIDAK ditimpa saat re-seed.
    # Pakai untuk field yang sengaja disimpan ke DB tanpa mau ke-overwrite
    # nilai manual admin.
    preserve_existing: bool = False


# Mapping ENV → DB.
# Urutan = urutan tampil di UI dalam satu group. Field dikelompokkan
# berdasarkan kegunaan supaya mudah ditemukan admin.
SEEDABLE_ENVS: tuple[SeedSpec, ...] = (
    # ---- general ----
    SeedSpec(
        env_attr="APP_NAME",
        db_key="app.name",
        group="general",
        type_="string",
        description="Nama aplikasi yang ditampilkan di UI, header email, dan log startup.",
    ),
    SeedSpec(
        env_attr="APP_VERSION",
        db_key="app.version",
        group="general",
        type_="string",
        description="Versi aplikasi. Ditampilkan di /health dan Swagger UI.",
    ),
    SeedSpec(
        env_attr="DEBUG",
        db_key="app.debug",
        group="general",
        type_="boolean",
        description="Mode debug FastAPI. Mengaktifkan detail error trace. Butuh restart.",
    ),

    # ---- brand ----
    # `VITE_*` adalah FE env (build-time). Di-seed ke DB agar admin bisa
    # override tanpa rebuild. Beberapa field (logo, favicon, og:image)
    # adalah URL sehingga bisa live-update via runtime hooks.
    SeedSpec(
        env_attr="VITE_APP_DESCRIPTION",
        db_key="app.description",
        group="brand",
        type_="string",
        description="Deskripsi singkat aplikasi untuk halaman login/register, meta SEO, dan share preview.",
    ),
    SeedSpec(
        env_attr="VITE_APP_URL",
        db_key="app.url",
        group="brand",
        type_="string",
        description="URL publik aplikasi (canonical link, og:url, twitter:url).",
    ),
    SeedSpec(
        env_attr="VITE_FAVICON_URL",
        db_key="app.favicon_url",
        group="brand",
        type_="string",
        description="URL favicon (format SVG/PNG/ICO). Ditampilkan di tab browser dan sidebar.",
    ),
    SeedSpec(
        env_attr="VITE_LOGO_URL",
        db_key="app.logo_url",
        group="brand",
        type_="string",
        description="URL logo aplikasi (format SVG/PNG dengan background transparan). Tampil di sidebar & header.",
    ),
    SeedSpec(
        env_attr="VITE_OG_IMAGE",
        db_key="app.og_image",
        group="brand",
        type_="string",
        description="URL gambar Open Graph untuk preview saat share di social media. Catatan: crawler tidak run JS, jadi perubahan butuh rebuild FE agar terbawa share.",
    ),
    SeedSpec(
        env_attr="VITE_PRIMARY_COLOR",
        db_key="app.primary_color",
        group="brand",
        type_="string",
        description="Warna aksen primer (hex, mis. #2563eb). Live-update via runtime CSS variable.",
    ),

    # ---- logging ----
    SeedSpec(
        env_attr="LOG_LEVEL",
        db_key="app.log_level",
        group="logging",
        type_="string",
        description="Level log (DEBUG/INFO/WARNING/ERROR/CRITICAL). Butuh restart agar dictConfig dipakai ulang.",
    ),
    SeedSpec(
        env_attr="LOG_FORMAT",
        db_key="app.log_format",
        group="logging",
        type_="string",
        description="Format log: 'plain' (manusia) atau 'json' (aggregator). Butuh restart.",
    ),

    # ---- smtp ----
    SeedSpec(
        env_attr="SMTP_HOST",
        db_key="smtp.host",
        group="smtp",
        type_="string",
        description="Hostname server SMTP untuk kirim email (OTP, notifikasi).",
    ),
    SeedSpec(
        env_attr="SMTP_PORT",
        db_key="smtp.port",
        group="smtp",
        type_="number",
        description="Port SMTP. Gunakan 587 (STARTTLS) atau 465 (SSL).",
    ),
    SeedSpec(
        env_attr="SMTP_USER",
        db_key="smtp.user",
        group="smtp",
        type_="string",
        description="Username SMTP (biasanya email akun pengirim).",
    ),
    SeedSpec(
        env_attr="SMTP_PASS",
        db_key="smtp.pass",
        group="smtp",
        type_="string",
        description="Password SMTP. Nilai di-mask pada response API publik.",
        is_secret=True,
    ),
    SeedSpec(
        env_attr="SMTP_SECURE",
        db_key="smtp.secure",
        group="smtp",
        type_="boolean",
        description="true untuk SSL (port 465), false untuk STARTTLS (port 587).",
    ),
    SeedSpec(
        env_attr="SMTP_FROM_NAME",
        db_key="smtp.from_name",
        group="smtp",
        type_="string",
        description="Nama pengirim email (mis. 'One App API').",
    ),
    SeedSpec(
        env_attr="SMTP_FROM_EMAIL",
        db_key="smtp.from_email",
        group="smtp",
        type_="string",
        description="Alamat email pengirim.",
    ),
    SeedSpec(
        env_attr="SMTP_REPLY_TO_NAME",
        db_key="smtp.reply_to_name",
        group="smtp",
        type_="string",
        description="Nama pada header Reply-To.",
    ),

    # ---- monitoring / alerting aplikasi ----
    # Dibaca per-iteration oleh background monitor health, jadi nilainya
    # live-update dari Admin UI tanpa restart service.
    SeedSpec(
        env_attr="ALERT_ENABLED",
        db_key="alert.enabled",
        group="monitoring",
        type_="boolean",
        description="Master switch notifikasi email saat status aplikasi berubah.",
    ),
    SeedSpec(
        env_attr="ALERT_EMAILS",
        db_key="alert.emails",
        group="monitoring",
        type_="string",
        description="Penerima notifikasi, dipisah koma. Kosong = pakai email SysAdmin aktif.",
    ),
    SeedSpec(
        env_attr="ALERT_INTERVAL_MINUTES",
        db_key="alert.interval_minutes",
        group="monitoring",
        type_="number",
        description="Jarak antar pemeriksaan health background (menit).",
    ),
    SeedSpec(
        env_attr="ALERT_RENOTIFY_HOURS",
        db_key="alert.renotify_hours",
        group="monitoring",
        type_="number",
        description="Kapan mengulang email pengingat untuk aplikasi yang masih mati (jam).",
    ),
    SeedSpec(
        env_attr="ALERT_NOTIFY_RECOVERY",
        db_key="alert.notify_recovery",
        group="monitoring",
        type_="boolean",
        description="Kirim email saat aplikasi kembali hidup.",
    ),
    SeedSpec(
        env_attr="ALERT_NOTIFY_DEGRADED",
        db_key="alert.notify_degraded",
        group="monitoring",
        type_="boolean",
        description="Kirim email saat status aplikasi menjadi gangguan (HTTP non-2xx).",
    ),

    # ---- security / CORS ----
    SeedSpec(
        env_attr="CORS_ORIGINS",
        db_key="cors.origins",
        group="security",
        type_="string",
        description="Origin FE yang diizinkan hit API (pisahkan dengan koma). Butuh restart.",
    ),

    # ---- keycloak (display only; beberapa butuh restart) ----
    SeedSpec(
        env_attr="KEYCLOAK_CLIENT_ID",
        db_key="keycloak.client_id",
        group="keycloak",
        type_="string",
        description="Client ID yang dipakai untuk login user. Butuh restart agar module-level client init ulang.",
    ),
    SeedSpec(
        env_attr="KEYCLOAK_REALM",
        db_key="keycloak.realm",
        group="keycloak",
        type_="string",
        description="Realm Keycloak. Butuh restart agar URL endpoint Keycloak re-evaluasi.",
    ),
)


def iter_specs(only: Iterable[str] | None = None) -> Iterable[SeedSpec]:
    """Yield SeedSpec. Filter `only` cocok dengan `db_key` atau `env_attr`."""
    if only is None:
        return tuple(SEEDABLE_ENVS)
    wanted = {s.strip() for s in only if s.strip()}
    return tuple(s for s in SEEDABLE_ENVS if s.db_key in wanted or s.env_attr in wanted)


def _coerce_for_seed(value, type_: str) -> str:
    """Konversi nilai Python ke string sesuai `type_` agar bisa disimpan
    di kolom TEXT. Boolean dirender 'true'/'false' (case insensitive)."""
    if value is None:
        return ""
    if type_ == "boolean":
        if isinstance(value, bool):
            return "true" if value else "false"
        # Best effort parse dari string
        return str(value).strip().lower()
    if type_ == "number":
        return str(value)
    return str(value)


async def seed_settings(db, *, only: Iterable[str] | None = None) -> dict:
    """Insert/update setting rows dari `Settings` instance saat ini.

    Return dict `{db_key: {action: "created"|"updated"|"skipped", spec: ...}}`
    supaya caller bisa log/return ringkasan.
    """
    from app.modules.admin.service import SettingsService

    service = SettingsService(db)
    summary: dict[str, dict] = {}

    for spec in iter_specs(only):
        env_value = getattr(settings, spec.env_attr, None)
        # Skip kalau env kosong dan preserve_existing True (jangan overwrite admin).
        if spec.preserve_existing and not env_value:
            summary[spec.db_key] = {"action": "skipped", "spec": spec}
            continue

        value_str = _coerce_for_seed(env_value, spec.type_)

        existing = await service.get_by_key(spec.db_key)
        if existing is None:
            await service.create(
                key=spec.db_key,
                value=value_str,
                is_secret=spec.is_secret,
                type_=spec.type_,
                group=spec.group,
                description=spec.description,
            )
            summary[spec.db_key] = {"action": "created", "spec": spec}
        else:
            # Update nilai + metadata (group/type/description/is_secret)
            # kalau berubah dari seed spec — biar konsisten dengan env.
            # Tapi JANGAN overwrite nilai kalau `preserve_existing=True`
            # DAN env_value kosong.
            new_value = (
                existing.value
                if spec.preserve_existing and not env_value
                else value_str
            )
            await service.update(
                existing,
                value=new_value,
                type_=spec.type_,
                group=spec.group,
                description=spec.description,
                is_secret=spec.is_secret,
            )
            summary[spec.db_key] = {"action": "updated", "spec": spec}

    return summary
