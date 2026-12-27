"""Provisioning resource per proyek: database PostgreSQL & bucket S3.

PRD bagian 7.4 & 17:
- Satu server database untuk semua proyek; tiap proyek mendapat **user
  baru** dengan hak hanya pada database miliknya sendiri.
- Satu bucket per proyek.

Koneksi admin (server database & kredensial object storage) diambil dari
konfigurasi runtime — `deploy.db.url` (tabel `settings`, diisi dari Admin
UI) dan `S3_*` dari environment. Tanpa konfigurasi, operasi dicatat sebagai
simulasi supaya alur tetap bisa diuji.
"""
from __future__ import annotations

import secrets
import string
from dataclasses import dataclass
from urllib.parse import urlparse

from app.core.config import settings
from app.core.logging import get_logger
from app.modules.deployments.integrations import IntegrationResult, _simulated

logger = get_logger(__name__)

_PASSWORD_ALPHABET = string.ascii_letters + string.digits


@dataclass
class DatabaseTarget:
    """Server database tujuan, hasil parse dari connection string admin."""

    host: str
    port: int
    admin_user: str
    admin_password: str
    database: str


def parse_db_url(url: str) -> DatabaseTarget | None:
    """Pecah connection string PostgreSQL menjadi target admin.

    Menerima format SQLAlchemy (`postgresql+asyncpg://...`) maupun URL
    PostgreSQL biasa (`postgresql://...`).
    """
    if not url:
        return None
    cleaned = url.strip()
    for prefix in ("postgresql+asyncpg://", "postgresql+psycopg2://", "postgres://"):
        if cleaned.startswith(prefix):
            cleaned = "postgresql://" + cleaned[len(prefix):]
            break
    parsed = urlparse(cleaned)
    if not parsed.hostname:
        return None
    return DatabaseTarget(
        host=parsed.hostname,
        port=parsed.port or 5432,
        admin_user=parsed.username or "postgres",
        admin_password=parsed.password or "",
        database=(parsed.path or "/postgres").lstrip("/") or "postgres",
    )


def _async_url(url: str) -> str:
    """Normalisasi connection string ke driver async (asyncpg)."""
    cleaned = url.strip()
    if cleaned.startswith("postgresql://") or cleaned.startswith("postgres://"):
        cleaned = "postgresql+asyncpg://" + cleaned.split("://", 1)[1]
    return cleaned


def generate_password(length: int = 16) -> str:
    r"""Password acak untuk user database per proyek.

    Menghindari karakter yang perlu di-escape saat dipakai di connection
    string atau env var (`'`, `"`, `\`, `$`, spasi).
    """
    return "".join(secrets.choice(_PASSWORD_ALPHABET) for _ in range(length))


def build_app_db_url(
    *, host: str, port: int, db_name: str, db_user: str, password: str
) -> str:
    """Rakit connection string PostgreSQL untuk aplikasi proyek."""
    return f"postgresql://{db_user}:{password}@{host}:{port}/{db_name}"


def s3_endpoint() -> str:
    return str(settings.S3_ENDPOINT_URL or "")


def s3_access_key() -> str:
    return str(settings.S3_ACCESS_KEY or "")


def s3_secret_key() -> str:
    return str(settings.S3_SECRET_KEY or "")


def s3_region() -> str:
    return str(settings.S3_REGION or "us-east-1")


def s3_configured() -> bool:
    return bool(s3_endpoint() and s3_access_key() and s3_secret_key())


async def _isolate_database(
    admin_url: str, *, db_name: str, db_user: str
) -> None:
    """Pastikan hanya role proyek ini yang bisa menyentuh database-nya.

    Dua lapis isolasi:
    1. **Level cluster** — hak `CONNECT` dicabut dari `PUBLIC` untuk semua
       database, lalu diberikan kembali ke role pemilik masing-masing. Tanpa
       ini user proyek A tetap bisa connect ke database proyek B.
    2. **Level database** — di dalam database proyek, hak pada schema
       `public` juga diambil dari `PUBLIC` dan diberikan ke role proyek.
    """
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    admin_engine = create_async_engine(
        _async_url(admin_url),
        isolation_level="AUTOCOMMIT",
        pool_pre_ping=True,
        connect_args={"timeout": 20},
    )
    try:
        async with admin_engine.connect() as conn:
            rows = (
                await conn.execute(
                    text(
                        "select datname, pg_get_userbyid(datdba) from pg_database "
                        "where datistemplate = false"
                    )
                )
            ).all()
            for other_db, owner in rows:
                if other_db == db_name:
                    await conn.execute(
                        text(f'revoke all on database "{other_db}" from public')
                    )
                    await conn.execute(
                        text(
                            f'grant connect, temporary on database "{other_db}" '
                            f'to "{db_user}"'
                        )
                    )
                else:
                    # Milik proyek lain / database lab: role kepemiliknya
                    # tetap punya hak (owner & superuser tidak bergantung
                    # pada PUBLIC), role proyek ini lose connect.
                    await conn.execute(
                        text(f'revoke connect, temporary on database "{other_db}" from public')
                    )
                    if owner and owner != db_user:
                        await conn.execute(
                            text(f'grant connect on database "{other_db}" to "{owner}"')
                        )
    finally:
        await admin_engine.dispose()

    target = _async_url(_replace_db_name(admin_url, db_name))
    engine = create_async_engine(
        target,
        isolation_level="AUTOCOMMIT",
        pool_pre_ping=True,
        connect_args={"timeout": 20},
    )
    try:
        async with engine.connect() as conn:
            await conn.execute(text("revoke all on schema public from public"))
            await conn.execute(
                text(f'grant usage, create on schema public to "{db_user}"')
            )
            await conn.execute(
                text(
                    f'grant all privileges on all tables in schema public to "{db_user}"'
                )
            )
            await conn.execute(
                text(
                    f'grant all privileges on all sequences in schema public to "{db_user}"'
                )
            )
            await conn.execute(
                text(
                    "alter default privileges in schema public "
                    f'grant all on tables to "{db_user}"'
                )
            )
    finally:
        await engine.dispose()


def _replace_db_name(url: str, db_name: str) -> str:
    """Ganti nama database pada connection string, sisanya tetap."""
    cleaned = url.strip()
    for prefix in ("postgresql+asyncpg://", "postgresql+psycopg2://", "postgres://"):
        if cleaned.startswith(prefix):
            cleaned = "postgresql://" + cleaned[len(prefix):]
            break
    parsed = urlparse(cleaned)
    netloc = parsed.hostname or ""
    if parsed.port:
        netloc = f"{netloc}:{parsed.port}"
    if parsed.username:
        cred = parsed.username
        if parsed.password:
            cred += f":{parsed.password}"
        netloc = f"{cred}@{netloc}"
    return f"postgresql://{netloc}/{db_name}"


async def provision_database(
    *,
    admin_url: str,
    db_name: str,
    db_user: str,
    password: str,
) -> IntegrationResult:
    """Buat role + database baru untuk satu proyek.

    Idempoten: kalau role atau database sudah ada, keduanya dipakai apa
    adanya (password dirotasi agar tetap sinkron dengan yang tersimpan).
    """
    target = parse_db_url(admin_url)
    if target is None:
        return _simulated("database", f"Database '{db_name}' akan dibuat (simulasi)")
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    engine = create_async_engine(
        _async_url(admin_url),
        isolation_level="AUTOCOMMIT",
        pool_pre_ping=True,
        connect_args={"timeout": 20},
    )
    # Password di-inline (PostgreSQL tidak menerima parameter bind pada
    # statement utilitas); tanda kutip tunggal di-escape dengan cara
    # menggandakan-nya.
    quoted_password = password.replace("'", "''")
    try:
        async with engine.connect() as conn:
            exists = (
                await conn.execute(
                    text("select 1 from pg_roles where rolname = :name"), {"name": db_user}
                )
            ).scalar()
            if exists:
                await conn.execute(
                    text(f'alter role "{db_user}" with login password \'{quoted_password}\'')
                )
            else:
                await conn.execute(
                    text(f'create role "{db_user}" with login password \'{quoted_password}\'')
                )
            db_exists = (
                await conn.execute(
                    text("select 1 from pg_database where datname = :name"), {"name": db_name}
                )
            ).scalar()
            if not db_exists:
                await conn.execute(text(f'create database "{db_name}" owner "{db_user}"'))
            await conn.execute(
                text(f'grant all privileges on database "{db_name}" to "{db_user}"')
            )
            await _isolate_database(
                admin_url, db_name=db_name, db_user=db_user
            )
    except Exception as exc:  # noqa: BLE001 - pesan diteruskan ke pemanggil
        return IntegrationResult(False, False, message=f"Database: gagal membuat '{db_name}' — {exc}")
    finally:
        await engine.dispose()
    return IntegrationResult(
        True,
        False,
        external_id=db_name,
        message=f"Database '{db_name}' siap (user '{db_user}')",
    )


def storage_access_key_for(repo_name: str) -> str:
    """Access key user object storage khusus satu proyek."""
    slug = "".join(c if c.isalnum() else "-" for c in repo_name.lower())
    slug = "-".join(part for part in slug.split("-") if part)
    return f"s3-{slug}"[:60]


def storage_policy_name_for(repo_name: str) -> str:
    slug = "".join(c if c.isalnum() else "-" for c in repo_name.lower())
    slug = "-".join(part for part in slug.split("-") if part)
    return f"policy-{slug}"[:60]


async def rotate_database_password(
    *, admin_url: str, db_user: str, password: str
) -> IntegrationResult:
    """Ganti password user database proyek (rotasi kredensial)."""
    target = parse_db_url(admin_url)
    if target is None:
        return _simulated("database", "Rotasi password database (simulasi)")
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    quoted_password = password.replace("'", "''")
    engine = create_async_engine(
        _async_url(admin_url),
        isolation_level="AUTOCOMMIT",
        pool_pre_ping=True,
        connect_args={"timeout": 20},
    )
    try:
        async with engine.connect() as conn:
            await conn.execute(
                text(f'alter role "{db_user}" with login password \'{quoted_password}\'')
            )
    except Exception as exc:  # noqa: BLE001
        return IntegrationResult(
            False, False, message=f"Database: rotasi password gagal — {exc}"
        )
    finally:
        await engine.dispose()
    return IntegrationResult(
        True, False, external_id=db_user, message=f"Password '{db_user}' diperbarui"
    )


def s3_credentials_valid(*, access_key: str, secret_key: str, bucket_name: str) -> bool:
    """Cek apakah sepasang kredensial object storage benar-benar bisa dipakai."""
    if not (access_key and secret_key and bucket_name):
        return False
    try:
        import boto3
        from botocore.config import Config
    except ImportError:  # pragma: no cover
        return False
    client = boto3.client(
        "s3",
        endpoint_url=s3_endpoint(),
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name=s3_region(),
        config=Config(signature_version="s3v4"),
    )
    try:
        client.list_objects_v2(Bucket=bucket_name, MaxKeys=1)
    except Exception:  # noqa: BLE001 - kredensial dianggap tidak valid
        return False
    return True


async def provision_storage(
    *, bucket_name: str, access_key: str, secret_key: str, policy_name: str
) -> IntegrationResult:
    """Siapkan bucket + user IAM khusus proyek.

    User IAM dibuat dengan policy yang hanya mengizinkan akses ke bucket
    milik proyek tersebut, jadi kredensial yang dipakai aplikasi tidak
    bisa membaca bucket proyek lain.
    """
    from app.modules.deployments import silo

    if not s3_configured():
        return _simulated("storage", f"Bucket '{bucket_name}' akan dibuat (simulasi)")

    bucket_result = await provision_bucket(bucket_name=bucket_name)
    if not bucket_result.ok:
        return bucket_result

    config = silo.silo_config()
    if not config.configured:
        return IntegrationResult(
            False,
            False,
            message=(
                "Object storage: console Silo belum dikonfigurasi "
                "(SILO_CONSOLE_URL, SILO_CONSOLE_ACCESS_KEY, SILO_CONSOLE_SECRET_KEY)"
            ),
        )
    try:
        with silo.SiloClient(config) as client:
            if not client.policy_exists(policy_name):
                client.create_policy(
                    name=policy_name, policy=silo.bucket_policy(bucket_name)
                )
            if client.user_exists(access_key):
                # Secret lama dipakai lagi supaya aplikasi yang sudah jalan
                # tidak terputus; hanya diganti kalau tidak valid lagi.
                if not s3_credentials_valid(
                    access_key=access_key,
                    secret_key=secret_key,
                    bucket_name=bucket_name,
                ):
                    client.set_user_secret(
                        access_key=access_key, secret_key=secret_key
                    )
                    if not s3_credentials_valid(
                        access_key=access_key,
                        secret_key=secret_key,
                        bucket_name=bucket_name,
                    ):
                        client.delete_user(access_key)
                        client.create_user(
                            access_key=access_key,
                            secret_key=secret_key,
                            policies=[policy_name],
                        )
            else:
                client.create_user(
                    access_key=access_key,
                    secret_key=secret_key,
                    policies=[policy_name],
                )
    except silo.SiloError as exc:
        return IntegrationResult(
            False, False, message=f"Object storage: gagal menyiapkan user '{access_key}' — {exc}"
        )
    return IntegrationResult(
        True,
        False,
        external_id=access_key,
        message=f"Bucket '{bucket_name}' siap untuk user '{access_key}'",
    )


async def rotate_storage_secret(*, access_key: str, secret_key: str) -> IntegrationResult:
    """Ganti secret key user object storage (rotasi kredensial proyek)."""
    from app.modules.deployments import silo

    config = silo.silo_config()
    if not config.configured:
        return _simulated("storage", "Rotasi secret object storage (simulasi)")
    try:
        with silo.SiloClient(config) as client:
            client.set_user_secret(access_key=access_key, secret_key=secret_key)
    except silo.SiloError as exc:
        return IntegrationResult(
            False, False, message=f"Object storage: rotasi secret gagal — {exc}"
        )
    return IntegrationResult(
        True, False, external_id=access_key, message=f"Secret '{access_key}' diperbarui"
    )


async def provision_bucket(*, bucket_name: str) -> IntegrationResult:
    """Buat bucket object storage untuk satu proyek.

    Bucket dibuat memakai kredensial admin lab; akses per proyek dibatasi
    lewat user IAM + policy (lihat `provision_storage`).
    """
    if not s3_configured():
        return _simulated("storage", f"Bucket '{bucket_name}' akan dibuat (simulasi)")
    try:
        import boto3
        from botocore.config import Config
        from botocore.exceptions import ClientError
    except ImportError:  # pragma: no cover
        return _simulated("storage", f"Bucket '{bucket_name}' akan dibuat (simulasi)")

    client = boto3.client(
        "s3",
        endpoint_url=s3_endpoint(),
        aws_access_key_id=s3_access_key(),
        aws_secret_access_key=s3_secret_key(),
        region_name=s3_region(),
        config=Config(signature_version="s3v4"),
    )
    try:
        client.create_bucket(Bucket=bucket_name)
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        if code in ("BucketAlreadyOwnedByYou", "BucketAlreadyExists"):
            return IntegrationResult(
                True, False, external_id=bucket_name, message=f"Bucket '{bucket_name}' sudah ada"
            )
        return IntegrationResult(
            False, False, message=f"Object storage: gagal membuat bucket '{bucket_name}' — {exc}"
        )
    except Exception as exc:  # noqa: BLE001
        return IntegrationResult(
            False, False, message=f"Object storage: gagal membuat bucket '{bucket_name}' — {exc}"
        )
    return IntegrationResult(
        True, False, external_id=bucket_name, message=f"Bucket '{bucket_name}' siap"
    )
