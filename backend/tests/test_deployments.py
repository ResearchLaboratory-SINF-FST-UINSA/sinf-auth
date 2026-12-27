"""Tes untuk modul Service Form — App Deployment.

Fokus pada aturan murni yang tidak butuh database: penamaan resource,
validasi tanggal, agregasi status kesehatan, dan alokasi port.
"""
from __future__ import annotations

import time
from types import SimpleNamespace

import pytest

from app.modules.deployments.naming import (
    bucket_name_for,
    build_repo_name,
    db_name_for,
    s3_user_for,
    slugify_app_name,
    unique_repo_name,
)
from app.modules.deployments.service import (
    DeploymentError,
    ServiceHealth,
    aggregate_health,
    validate_end_date,
    validate_start_date,
    validate_subdomain,
)



# ======================================================================
# Penamaan repo (PRD bagian 6)
# ======================================================================

def test_repo_name_task_team():
    """Format: [kategori]-[kodemk]-[nama]-[team|individual]-[tahun]."""
    name = build_repo_name(
        category="tugas",
        scheme="kelompok",
        app_name="Inventaris Lab",
        year=2026,
        course_short_code="IF2301",
    )
    assert name == "Tugas-IF2301-Inventaris-Lab-Team-2026"


def test_repo_name_individual_and_category_prefix():
    assert build_repo_name(
        category="penelitian",
        scheme="individual",
        app_name="EduTrack",
        year=2026,
        course_short_code="IF2301",
    ) == "Penelitian-IF2301-EduTrack-Individual-2026"


def test_repo_name_mandiri_has_no_course_code():
    """Proyek Mandiri tidak memakai bagian kode MK (PRD bagian 6)."""
    assert build_repo_name(
        category="mandiri",
        scheme="individual",
        app_name="EduTrack",
        year=2026,
        course_short_code="IF2301",
    ) == "Mandiri-EduTrack-Individual-2026"


def test_titlecase_app_name_kapital_di_awal_kata():
    from app.modules.deployments.naming import titlecase_app_name

    assert titlecase_app_name("  Inventaris   Lab!!  ") == "Inventaris-Lab"
    assert titlecase_app_name("edu track") == "Edu-Track"
    assert len(titlecase_app_name("a" * 50)) == 30


def test_resource_slug_dan_nama_turunan_lowercase():
    """Resource turunan (stack, db, bucket) tetap huruf kecil."""
    from app.modules.deployments.naming import resource_slug, stack_name_for

    repo = "tugas-IF2301-Inventaris-Lab-team-2026"
    assert resource_slug(repo) == "tugas-if2301-inventaris-lab-team-2026"
    assert stack_name_for(repo) == "tugas-if2301-inventaris-lab-team-2026"
    assert db_name_for(repo) == "db-tugas-if2301-inventaris-lab-team-2026"
    assert bucket_name_for(repo) == "bucket-tugas-if2301-inventaris-lab-team-2026"


def test_unique_repo_name_abaikan_huruf_besar_kecil():
    """Nama repo GitHub case-insensitive — bentrok hanya beda huruf besar."""
    assert unique_repo_name(
        "tugas-IF2301-App-team-2026", {"tugas-if2301-app-team-2026"}
    ) == "tugas-IF2301-App-team-2026-2"


def test_slugify_app_name_limits_and_cleans():
    assert slugify_app_name("  Inventaris   Lab!!  ") == "inventaris-lab"
    long_name = "a" * 50
    assert len(slugify_app_name(long_name)) == 30
    assert not slugify_app_name(long_name).endswith("-")


def test_repo_name_kategori_dan_skema_kapital():
    """Kategori dan skema juga kapital di awal kata."""
    assert build_repo_name(
        category="praktikum",
        scheme="kelompok",
        app_name="Lab Komputer",
        year=2026,
        course_short_code="IF2301",
    ) == "Praktikum-IF2301-Lab-Komputer-Team-2026"


def test_unique_repo_name_appends_suffix():
    assert unique_repo_name("tugas-x-app-team-2026", set()) == "tugas-x-app-team-2026"
    assert (
        unique_repo_name("tugas-x-app-team-2026", {"tugas-x-app-team-2026"})
        == "tugas-x-app-team-2026-2"
    )
    assert (
        unique_repo_name(
            "tugas-x-app-team-2026",
            {"tugas-x-app-team-2026", "tugas-x-app-team-2026-2"},
        )
        == "tugas-x-app-team-2026-3"
    )


def test_derived_resource_names():
    assert db_name_for("tugas-x-app-team-2026") == "db-tugas-x-app-team-2026"
    assert bucket_name_for("tugas-x-app-team-2026") == "bucket-tugas-x-app-team-2026"
    assert s3_user_for("tugas-x-app-team-2026") == "s3-tugas-x-app-team-2026"


# ======================================================================
# Agregasi status kesehatan (PRD bagian 11)
# ======================================================================

def _svc(name: str, status: str) -> ServiceHealth:
    return ServiceHealth(
        service_id=name, name=name, status=status, latency_ms=1,
        http_status=200, message="", target="",
    )


def test_aggregate_health_backend_down_wins():
    result = aggregate_health([_svc("backend", "down"), _svc("frontend", "up")])
    assert result == "down"


def test_aggregate_health_frontend_degraded_with_backend_up():
    result = aggregate_health([_svc("backend", "up"), _svc("frontend", "degraded")])
    assert result == "degraded"


def test_aggregate_health_all_up():
    result = aggregate_health([_svc("backend", "up"), _svc("frontend", "up")])
    assert result == "up"


def test_aggregate_health_unknown_when_nothing_checked():
    assert aggregate_health([_svc("backend", "unknown")]) == "unknown"
    assert aggregate_health([]) == "unknown"


# ======================================================================
# Validasi tanggal (PRD bagian 7.2)
# ======================================================================

def test_start_date_cannot_be_more_than_three_months_ahead():
    now = int(time.time())
    with pytest.raises(DeploymentError):
        validate_start_date(now + 4 * 30 * 86400, is_admin=False)


def test_start_date_past_limit_for_requester_is_one_month():
    now = int(time.time())
    with pytest.raises(DeploymentError):
        validate_start_date(now - 2 * 30 * 86400, is_admin=False)
    # Admin boleh mundur 2 tahun.
    validate_start_date(now - 2 * 30 * 86400, is_admin=True)


def test_end_date_must_be_after_start():
    now = int(time.time())
    with pytest.raises(DeploymentError):
        validate_end_date(now, now, always_active=False)


def test_end_date_max_twelve_months_unless_always_active():
    now = int(time.time())
    with pytest.raises(DeploymentError):
        validate_end_date(now, now + 400 * 86400, always_active=False)
    validate_end_date(now, now + 400 * 86400, always_active=True)


# ======================================================================
# Validasi subdomain
# ======================================================================

def test_subdomain_rules():
    assert validate_subdomain("  Lab-Inventaris ", set()) == "lab-inventaris"
    with pytest.raises(DeploymentError):
        validate_subdomain("lab_inventaris", set())
    with pytest.raises(DeploymentError):
        validate_subdomain("lab", {"lab"})
    with pytest.raises(DeploymentError):
        validate_subdomain("-lab", set())


# ======================================================================
# Normalisasi username (untuk resolusi anggota & dosen pembimbing)
# ======================================================================

def test_normalize_usernames_trims_and_drops_empty():
    from app.modules.deployments.naming import normalize_usernames

    assert normalize_usernames([" ali ", "", "  ", "siti"]) == ["ali", "siti"]


def test_normalize_usernames_dedup_keeps_order():
    from app.modules.deployments.naming import normalize_usernames

    assert normalize_usernames(["budi", "ani", "budi"]) == ["budi", "ani"]


def test_normalize_usernames_kasus_kosong():
    from app.modules.deployments.naming import normalize_usernames

    assert normalize_usernames([]) == []


# ======================================================================
# Docker secret (pengganti Vault)
# ======================================================================

def test_docker_secret_path_sanitasi_nama():
    """Nama file secret harus aman untuk filesystem."""
    from app.modules.deployments.integrations import docker_secret_path

    path = docker_secret_path(stack_name="tugas-if2301-app-team-2026", key="DB/Password")
    assert path.endswith("/tugas-if2301-app-team-2026/DB_Password")
    assert "/" not in path.rsplit("/", 1)[1]


def test_docker_secret_write_membuat_file_0600(tmp_path, monkeypatch):
    """Nilai secret ditulis ke file dengan mode ketat, tanpa sisa file tmp."""
    from app.modules.deployments import integrations

    monkeypatch.setattr(integrations, "docker_secret_dir", lambda: str(tmp_path))
    result = __import__("asyncio").run(
        integrations.docker_secret_write(
            stack_name="stack-a", key="API_KEY", value="rahasia"
        )
    )
    assert result.ok and not result.simulated
    target = tmp_path / "stack-a" / "API_KEY"
    assert target.read_text() == "rahasia"
    assert oct(target.stat().st_mode)[-3:] == "600"
    assert list(target.parent.iterdir()) == [target]


def test_compose_content_mount_secret_secrets():
    """Env private harus jadi blok `secrets:`, bukan `environment:`."""
    from types import SimpleNamespace

    from app.modules.deployments.integrations import docker_secret_path
    from app.modules.deployments.service import DeploymentService

    project = SimpleNamespace(
        repo_name="tugas-if2301-app-team-2026",
        host_port=20123,
        services=[
            SimpleNamespace(
                name="backend",
                build_file="./Dockerfile",
                internal_port=8000,
                persistent_volume=False,
                volume_path=None,
            )
        ],
    )
    service = DeploymentService(db=None)
    content = __import__("asyncio").run(
        service.compose_content(project, ["API_KEY"])
    )
    assert "secrets:" in content
    assert "- API_KEY" in content
    assert "file: " + docker_secret_path(
        stack_name="tugas-if2301-app-team-2026", key="API_KEY"
    ) in content
    # Nilai secret tidak boleh bocor ke compose sebagai environment.
    assert "environment:" not in content


def test_docker_secret_configured_otomatis_bikin_direktori(tmp_path, monkeypatch):
    """Direktori secret belum ada → tetap terkonfigurasi (dibuat saat tulis)."""
    from app.modules.deployments import integrations

    target = tmp_path / "belum" / "ada"
    monkeypatch.setattr(integrations, "docker_secret_dir", lambda: str(target))
    assert integrations.docker_secret_configured() is True


# ======================================================================
# Konfigurasi deployment (kredensial VM, DB URL, target)
# ======================================================================

def test_to_public_tidak_bocorkan_nilai_secret():
    """Nilai secret tidak boleh ikut ke respons API."""
    from app.modules.deployments.config import DeployConfig, to_public

    config = DeployConfig(
        vm_host="10.0.0.9",
        vm_username="ubuntu",
        vm_password="rahasia",
        vm_private_key="-----BEGIN KEY-----",
        db_url="postgresql://u:p@h/db",
    )
    public = to_public(config)
    blob = repr(public)
    assert "rahasia" not in blob
    assert "BEGIN KEY" not in blob
    assert "postgresql://u:p@h/db" not in blob
    assert public["vm"]["password_configured"] is True
    assert public["db"]["url_configured"] is True
    assert public["vm"]["configured"] is True


def test_vm_configured_cek_metode_autentikasi():
    from app.modules.deployments.config import DeployConfig

    base = dict(vm_host="h", vm_username="u")
    assert DeployConfig(**base, vm_password="p").vm_configured is True
    assert DeployConfig(**base, vm_auth_type="ssh_key", vm_private_key="k").vm_configured is True
    # Tanpa kredensial → belum terkonfigurasi.
    assert DeployConfig(**base).vm_configured is False
    assert DeployConfig(vm_host="h", vm_username="u", vm_auth_type="ssh_key").vm_configured is False


def test_save_config_mengenkripsi_secret(monkeypatch):
    """Password VM harus disimpan sebagai ciphertext, bukan plaintext."""
    from app.modules.deployments import config as config_module

    stored: dict[str, str] = {}

    class FakeService:
        def __init__(self, db):
            pass

        async def upsert_by_key(self, *, key, value, type_=None, group=None,
                                 description=None, is_secret=None):
            stored[key] = value
            return SimpleNamespace(key=key, value=value)

    async def fake_read(key, db):
        return stored.get(key)

    monkeypatch.setattr(config_module, "SettingsService", FakeService)
    monkeypatch.setattr(config_module, "get_cached_setting", fake_read)

    cfg = __import__("asyncio").run(
        config_module.save_config(
            None,
            {
                "deploy.vm.host": "10.0.0.9",
                "deploy.vm.username": "ubuntu",
                "deploy.vm.password": "rahasia",
                "deploy.db.url": "postgresql://u:p@h/db",
                "deploy.target": "vm",
            },
        )
    )
    assert stored["deploy.vm.host"] == "10.0.0.9"
    assert "rahasia" not in stored["deploy.vm.password"]
    assert "postgresql://u:p@h/db" not in stored["deploy.db.url"]
    # Nilai konfigurasi balik harus berupa plaintext (sudah didekripsi).
    assert cfg.vm_password == "rahasia"
    assert cfg.db_url == "postgresql://u:p@h/db"
    assert cfg.target == "vm"
    assert cfg.vm_configured is True


def test_save_config_kosongkan_secret_jika_kosong(monkeypatch):
    """Secret yang dikosongkan di UI harus dihapus, bukan diabaikan."""
    from app.modules.deployments import config as config_module

    stored: dict[str, str] = {}

    class FakeService:
        def __init__(self, db):
            pass

        async def upsert_by_key(self, *, key, value, type_=None, group=None,
                                 description=None, is_secret=None):
            stored[key] = value
            return SimpleNamespace(key=key, value=value)

    async def fake_read(key, db):
        return stored.get(key)

    monkeypatch.setattr(config_module, "SettingsService", FakeService)
    monkeypatch.setattr(config_module, "get_cached_setting", fake_read)

    __import__("asyncio").run(
        config_module.save_config(None, {"deploy.vm.password": ""})
    )
    assert stored["deploy.vm.password"] == ""


def test_portainer_deploy_stack_tolak_endpoint_kosong():
    """Endpoint 0 bukan host valid — deploy harus ditolak, bukan diam-diam."""
    from app.modules.deployments import integrations

    integrations.portainer_configured = lambda: True  # type: ignore[assignment]
    result = __import__("asyncio").run(
        integrations.portainer_deploy_stack(
            stack_name="demo", compose_content="services: {}\n", env={}, endpoint_id=None
        )
    )
    assert result.ok is False
    assert "endpoint" in result.message.lower()


def test_vm_deploy_tolak_kredensial_kosong():
    """Deploy ke VM tanpa kredensial harus gagal dengan pesan jelas."""
    from app.modules.deployments.config import DeployConfig
    from app.modules.deployments.vm import VmDeployError, deploy_to_vm

    with pytest.raises(VmDeployError):
        __import__("asyncio").run(
            deploy_to_vm(
                config=DeployConfig(),
                stack_name="demo",
                compose_content="services: {}\n",
                env={},
                secrets={},
            )
        )


# ======================================================================
# Provisioning resource (database + bucket + repo)
# ======================================================================

def test_parse_db_url_menerima_driver_sqlalchemy_dan_biasa():
    from app.modules.deployments.provisioning import parse_db_url

    target = parse_db_url("postgresql+asyncpg://admin:rahasia@75.75.75.53:3001/postgres")
    assert target is not None
    assert target.host == "75.75.75.53"
    assert target.port == 3001
    assert target.admin_user == "admin"
    assert target.admin_password == "rahasia"
    assert target.database == "postgres"

    target2 = parse_db_url("postgresql://u:p@db.local/app")
    assert target2 is not None
    assert target2.port == 5432
    assert target2.database == "app"

    assert parse_db_url("") is None
    assert parse_db_url("bukan-url") is None


def test_generate_password_aman_dari_karakter_url():
    """Password tidak boleh memuat karakter yang merusak connection string."""
    from app.modules.deployments.provisioning import generate_password

    for _ in range(20):
        pw = generate_password()
        assert len(pw) == 16
        assert all(c.isalnum() for c in pw)


def test_build_app_db_url():
    from app.modules.deployments.provisioning import build_app_db_url

    url = build_app_db_url(
        host="10.0.0.5", port=5432, db_name="db-x", db_user="db-x", password="pw123"
    )
    assert url == "postgresql://db-x:pw123@10.0.0.5:5432/db-x"


def test_github_owner_adalah_user_bukan_organisasi(monkeypatch):
    """labsifst adalah akun user — endpoint org akan membalas 404."""
    from app.modules.deployments import integrations

    async def fake_login():
        return "labsifst"

    monkeypatch.setattr(integrations, "github_login", fake_login)
    monkeypatch.setattr(integrations, "github_org", lambda: "labsifst")
    result = __import__("asyncio").run(integrations.github_owner_is_user())
    assert result is True

    monkeypatch.setattr(integrations, "github_org", lambda: "organisasi-lain")
    result2 = __import__("asyncio").run(integrations.github_owner_is_user())
    assert result2 is False


def test_provision_database_simulasi_tanpa_admin_url():
    from app.modules.deployments.provisioning import provision_database

    result = __import__("asyncio").run(
        provision_database(
            admin_url="",
            db_name="db-x",
            db_user="db-x",
            password="secret",
        )
    )
    assert result.ok is True
    assert result.simulated is True


def test_provision_bucket_simulasi_tanpa_kredensial(monkeypatch):
    from app.modules.deployments import provisioning

    monkeypatch.setattr(provisioning, "s3_configured", lambda: False)
    result = __import__("asyncio").run(
        provisioning.provision_bucket(bucket_name="bucket-x")
    )
    assert result.ok is True
    assert result.simulated is True


def test_resource_env_menyuntik_kredensial_database():
    """Database per proyek harus jadi env DB_* untuk aplikasi."""
    from app.core.crypto import encrypt_secret
    from app.modules.deployments.service import DeploymentService

    project = SimpleNamespace(
        env_vars=[],
        db_name="db-x",
        db_user="db-x",
        db_host="10.0.0.5",
        db_port=5432,
        db_password=encrypt_secret("rahasia"),
        bucket_name="bucket-x",
        s3_access_key="s3-x",
        s3_secret_key=encrypt_secret("secretstorage"),
    )
    public, private = DeploymentService(db=None)._resource_env(project)
    assert public["DB_HOST"] == "10.0.0.5"
    assert public["DB_PORT"] == "5432"
    assert public["DB_NAME"] == "db-x"
    assert public["DB_USER"] == "db-x"
    assert public["S3_BUCKET"] == "bucket-x"
    assert private["DB_PASSWORD"] == "rahasia"
    # Kredensial object storage harus milik proyek, bukan kredensial admin lab.
    assert public["S3_ACCESS_KEY"] == "s3-x"
    assert private["S3_SECRET_KEY"] == "secretstorage"


def test_kredensial_proyek_dikembalikan_dalam_bentuk_plaintext():
    """Anggota proyek harus bisa melihat password & secret key miliknya."""
    from app.core.crypto import encrypt_secret
    from app.modules.deployments.service import DeploymentService

    project = SimpleNamespace(
        db_name="db-x",
        db_user="db-x",
        db_host="10.0.0.5",
        db_port=5432,
        db_password=encrypt_secret("rahasia"),
        bucket_name="bucket-x",
        s3_access_key="s3-x",
        s3_secret_key=encrypt_secret("secretstorage"),
    )
    creds = DeploymentService(db=None).project_credentials(project)
    assert creds["database"]["password"] == "rahasia"
    assert creds["database"]["url"] == (
        "postgresql://db-x:rahasia@10.0.0.5:5432/db-x"
    )
    assert creds["storage"]["access_key"] == "s3-x"
    assert creds["storage"]["secret_key"] == "secretstorage"


def test_policy_silo_hanya_mengizinkan_satu_bucket():
    from app.modules.deployments.silo import bucket_policy

    policy = bucket_policy("bucket-x")
    resources = policy["Statement"][0]["Resource"]
    assert "arn:aws:s3:::bucket-x" in resources
    assert "arn:aws:s3:::bucket-x/*" in resources
    assert not any("bucket-y" in r for r in resources)


def test_nama_access_key_dan_policy_storage():
    from app.modules.deployments.provisioning import (
        storage_access_key_for,
        storage_policy_name_for,
    )

    assert storage_access_key_for("Arsip Pintar 2026") == "s3-arsip-pintar-2026"
    assert storage_policy_name_for("arsip-pintar") == "policy-arsip-pintar"


def test_replace_db_name_menjaga_kredensial():
    from app.modules.deployments.provisioning import _replace_db_name

    url = _replace_db_name(
        "postgresql+asyncpg://admin:rahasia@75.75.75.53:3001/postgres", "db-x"
    )
    assert url == "postgresql://admin:rahasia@75.75.75.53:3001/db-x"


def test_bucket_policy_menolak_bucket_lain():
    """Policy Silo harus eksklusif untuk satu bucket proyek."""
    from app.modules.deployments.silo import bucket_policy

    statement = bucket_policy("bucket-a")["Statement"][0]
    assert statement["Effect"] == "Allow"
    assert statement["Action"] == ["s3:*"]
    assert set(statement["Resource"]) == {
        "arn:aws:s3:::bucket-a",
        "arn:aws:s3:::bucket-a/*",
    }


def test_replace_db_name_menjaga_host_port_kredensial():
    from app.modules.deployments.provisioning import _replace_db_name

    url = _replace_db_name(
        "postgresql+asyncpg://admin:rahasia@75.75.75.53:3001/postgres", "db-x"
    )
    assert url == "postgresql://admin:rahasia@75.75.75.53:3001/db-x"
