"""Test untuk modul WOL (Wake-on-LAN).

Cakupannya:
  - normalisasi & validasi MAC address (schemas)
  - agent: fail-closed tanpa token, dan magic packet yang benar
  - service: guard perangkat non-aktif & duplikat MAC
"""
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.modules.wol import agent, service
from app.modules.wol.schemas import (
    DeviceCreate,
    DeviceUpdate,
    normalize_mac,
)


# ======================================================================
# Schemas
# ======================================================================

@pytest.mark.parametrize(
    "raw,expected",
    [
        ("F4:6B:8C:05:0D:D1", "F46B8C050DD1"),
        ("f4-6b-8c-05-0d-d1", "F46B8C050DD1"),
        ("  f4.6b.8c.05.0d.d1 ", "F46B8C050DD1"),
        ("F46B8C050DD1", "F46B8C050DD1"),
    ],
)
def test_normalize_mac_accepts_common_formats(raw, expected):
    assert normalize_mac(raw) == expected


@pytest.mark.parametrize("raw", ["", "zz:zz", "F46B8C050DD", "F46B8C050DD11"])
def test_normalize_mac_rejects_invalid(raw):
    with pytest.raises(ValueError):
        normalize_mac(raw)


def test_device_create_normalizes_mac():
    device = DeviceCreate(name="Lab PC 1", mac_address="f4-6b-8c-05-0d-d1")
    assert device.mac_address == "F46B8C050DD1"


def test_device_update_allows_clearing_description():
    update = DeviceUpdate(description=None)
    # `description` sengaja dikirim eksplisit null → boleh dikosongkan.
    assert "description" in update.model_dump(exclude_unset=True)


# ======================================================================
# Agent
# ======================================================================

def test_agent_health_is_public():
    client = TestClient(agent.app)
    assert client.get("/health").status_code == 200


def test_agent_rejects_request_without_valid_token(monkeypatch):
    monkeypatch.setattr(agent, "WOL_AGENT_TOKEN", "rahasia-token")
    client = TestClient(agent.app)
    res = client.post("/wake", json={"mac": "F46B8C050DD1"})
    assert res.status_code == 401


def test_agent_fails_closed_when_token_not_configured(monkeypatch):
    monkeypatch.setattr(agent, "WOL_AGENT_TOKEN", "")
    client = TestClient(agent.app)
    res = client.post("/wake", json={"mac": "F46B8C050DD1"})
    assert res.status_code == 401


def test_agent_rejects_malformed_mac(monkeypatch):
    monkeypatch.setattr(agent, "WOL_AGENT_TOKEN", "rahasia-token")
    client = TestClient(agent.app)
    res = client.post(
        "/wake",
        json={"mac": "bukan-mac"},
        headers={"X-WOL-Token": "rahasia-token"},
    )
    assert res.status_code == 422


def test_agent_sends_magic_packet(monkeypatch):
    """Magic packet = 6 byte FF + 16x MAC; dikirim ke broadcast & 255.255.255.255
    pada port 9 dan 7."""
    sent: list[tuple[bytes, tuple[str, int]]] = []

    class FakeSocket:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def sendto(self, payload, target):
            sent.append((payload, target))

    monkeypatch.setattr(agent, "WOL_AGENT_TOKEN", "rahasia-token")
    monkeypatch.setattr(
        agent,
        "_active_broadcasts",
        lambda: [("eth0", "192.168.10.5", "192.168.10.255")],
    )
    monkeypatch.setattr(agent, "_open_broadcast_socket", lambda local_ip: FakeSocket())

    client = TestClient(agent.app)
    res = client.post(
        "/wake",
        json={"mac": "F4:6B:8C:05:0D:D1"},
        headers={"X-WOL-Token": "rahasia-token"},
    )

    assert res.status_code == 200
    assert len(sent) == 4

    expected_packet = bytes.fromhex("FF" * 6 + "F46B8C050DD1" * 16)
    for payload, _target in sent:
        assert payload == expected_packet

    targets = {target for _payload, target in sent}
    assert ("192.168.10.255", 9) in targets
    assert ("192.168.10.255", 7) in targets
    assert ("255.255.255.255", 9) in targets
    assert ("255.255.255.255", 7) in targets


def test_agent_returns_503_without_active_interface(monkeypatch):
    monkeypatch.setattr(agent, "WOL_AGENT_TOKEN", "rahasia-token")
    monkeypatch.setattr(agent, "_active_broadcasts", lambda: [])

    client = TestClient(agent.app)
    res = client.post(
        "/wake",
        json={"mac": "F46B8C050DD1"},
        headers={"X-WOL-Token": "rahasia-token"},
    )
    assert res.status_code == 503


# ======================================================================
# Service
# ======================================================================

class _FakeResult:
    def __init__(self, value):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


class _FakeSession:
    """AsyncSession stub — cukup untuk menguji guard di service."""

    def __init__(self, device=None, existing_mac=None):
        self._device = device
        self._existing_mac = existing_mac
        self.committed = False

    async def get(self, model, pk):
        return self._device

    async def execute(self, stmt):
        return _FakeResult(self._existing_mac)

    async def commit(self):
        self.committed = True


class _FakeDevice:
    def __init__(self, is_active=True):
        self.id = 1
        self.name = "Lab PC 1"
        self.mac_address = "F46B8C050DD1"
        self.description = None
        self.is_active = is_active
        self.last_woken_at = None


@pytest.mark.asyncio
async def test_get_active_device_hides_inactive_device():
    from fastapi import HTTPException

    db = _FakeSession(device=_FakeDevice(is_active=False))
    with pytest.raises(HTTPException) as exc:
        await service.get_active_device(db, 1)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_create_device_rejects_duplicate_mac():
    from fastapi import HTTPException

    db = _FakeSession(existing_mac=_FakeDevice())
    with pytest.raises(HTTPException) as exc:
        await service.create_device(
            db, DeviceCreate(name="Duplikat", mac_address="F46B8C050DD1")
        )
    assert exc.value.status_code == 409


# ======================================================================
# Remote shutdown
# ======================================================================

def test_shutdown_username_split():
    from app.modules.wol.shutdown import _split_username

    assert _split_username("LAB\\Administrator") == ("Administrator", "LAB")
    assert _split_username("admin@corp.local") == ("admin", "corp.local")
    assert _split_username("root") == ("root", "")
    assert _split_username(None) == ("", "")


@pytest.mark.asyncio
async def test_shutdown_rejects_unknown_platform():
    from app.modules.wol.shutdown import ShutdownError, run_shutdown

    with pytest.raises(ShutdownError):
        await run_shutdown(platform="solaris", ip="10.0.0.5")


@pytest.mark.asyncio
async def test_shutdown_requires_ip():
    from app.modules.wol.shutdown import ShutdownError, run_shutdown

    with pytest.raises(ShutdownError):
        await run_shutdown(platform="linux", ip="")


def test_proxmox_target_required():
    from app.modules.wol.shutdown import _shutdown_proxmox

    with pytest.raises(Exception):
        _shutdown_proxmox("10.0.0.5", "root", "pw", "")


def test_proxmox_target_must_be_numeric():
    from app.modules.wol.shutdown import _shutdown_proxmox

    with pytest.raises(Exception):
        _shutdown_proxmox("10.0.0.5", "root", "pw", "bukan-vmid")


def test_credentials_roundtrip(monkeypatch):
    from app.modules.wol import credentials

    monkeypatch.setattr(
        credentials.settings, "WOL_CREDENTIALS_KEY", "kunci-uji-123", raising=False
    )
    encrypted = credentials.encrypt_secret("rahasia")
    assert encrypted != "rahasia"
    assert encrypted.startswith(credentials.PREFIX)
    assert credentials.decrypt_secret(encrypted) == "rahasia"
    # Nilai yang bukan terenkripsi dikembalikan apa adanya (data lama).
    assert credentials.decrypt_secret("rahasia") == "rahasia"
    assert credentials.encrypt_secret(None) is None


def test_device_schema_rejects_unknown_shutdown_type():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        DeviceCreate(
            name="X", mac_address="F46B8C050DD1", shutdown_type="solaris"
        )


def test_device_schema_accepts_shutdown_fields():
    payload = DeviceCreate(
        name="X",
        mac_address="F46B8C050DD1",
        shutdown_type="windows",
        shutdown_username="Administrator",
        shutdown_password="secret",
        shutdown_target="LAB",
    )
    assert payload.shutdown_type == "windows"
    assert payload.shutdown_username == "Administrator"


def test_agent_shutdown_endpoint_requires_token():
    client = TestClient(agent.app)
    res = client.post(
        "/shutdown",
        json={"ip": "10.0.0.5", "platform": "linux", "username": "root"},
    )
    assert res.status_code == 401


def test_agent_shutdown_endpoint_rejects_unknown_platform():
    client = TestClient(agent.app)
    res = client.post(
        "/shutdown",
        json={"ip": "10.0.0.5", "platform": "solaris"},
        headers={"X-WOL-Token": agent.WOL_AGENT_TOKEN or "x"},
    )
    # Tanpa token yang cocok tetap 401; token kosong berarti agent menolak semua.
    assert res.status_code == 401


def test_windows_shutdown_calls_win32_process(monkeypatch):
    """Perintah shutdown Windows harus lewat Win32_Process.Create."""
    from impacket.dcerpc.v5.dcom import wmi
    from impacket.dcerpc.v5 import dcomrt
    from app.modules.wol import shutdown as shutdown_mod

    created = {}

    class _FakeProcess:
        def Create(self, command, cwd, env):
            created["command"] = command
            created["cwd"] = cwd
            return type("R", (), {"ReturnValue": 0})()

    class _FakeServices:
        def GetObject(self, name):
            assert name == "Win32_Process"
            return _FakeProcess(), None

        def RemRelease(self):
            pass

    class _FakeLogin:
        def NTLMLogin(self, ns, user, pwd):
            return _FakeServices()

        def RemRelease(self):
            pass

    class _FakeDcom:
        def __init__(self, *a, **kw):
            self.kw = kw

        def connect(self):
            pass

        def CoCreateInstanceEx(self, *a, **kw):
            return object()

        def disconnect(self):
            pass

    monkeypatch.setattr(dcomrt, "DCOMConnection", _FakeDcom)
    monkeypatch.setattr(wmi, "IWbemLevel1Login", lambda i: _FakeLogin())

    message = shutdown_mod._shutdown_windows("10.0.0.9", "LAB\\admin", "pw")
    assert "shutdown /s /t 0 /f" in created["command"]
    # CurrentDirectory harus path valid — impacket gagal marshal None/kosong.
    assert created["cwd"] == shutdown_mod.WINDOWS_WORKING_DIR
    assert "WMI" in message


def test_windows_shutdown_uses_default_dcom_version(monkeypatch):
    """Versi DCOM tidak boleh dipaksa — target menolak dengan VERSION_MISMATCH."""
    from impacket.dcerpc.v5 import dcomrt
    from app.modules.wol import shutdown as shutdown_mod

    called = {}

    class _FakeDcom:
        def __init__(self, *a, **kw):
            called["init"] = kw

        def CoCreateInstanceEx(self, *a, **kw):
            raise RuntimeError("stop")

        def disconnect(self):
            pass

    monkeypatch.setattr(dcomrt, "DCOMConnection", _FakeDcom)

    original = dcomrt.COMVERSION.set_default_version
    monkeypatch.setattr(
        dcomrt.COMVERSION, "set_default_version", lambda *a, **kw: called.setdefault("forced", (a, kw))
    )

    with pytest.raises(Exception):
        shutdown_mod._shutdown_windows("10.0.0.9", "admin", "pw")

    assert "forced" not in called, "COMVERSION tidak boleh di-set manual"
    assert original is not None


def test_linux_shutdown_uses_sudo_with_password_on_stdin(monkeypatch):
    """User non-root harus memakai sudo -S dan password dikirim via stdin."""
    from app.modules.wol import shutdown as shutdown_mod

    captured = {}

    class _FakeStdin:
        def write(self, data):
            captured["stdin"] = data

        def flush(self):
            pass

        @property
        def channel(self):
            return type("C", (), {"shutdown_write": lambda self: None})()

    class _FakeFile:
        def __init__(self, text=""):
            self._text = text

        def read(self):
            return self._text.encode()

        @property
        def channel(self):
            return type("C", (), {"recv_exit_status": lambda self: 0})()

    class _FakeSSH:
        def set_missing_host_key_policy(self, policy):
            pass

        def connect(self, **kwargs):
            captured["connect"] = kwargs

        def exec_command(self, command, timeout=None):
            captured["command"] = command
            return _FakeStdin(), _FakeFile(""), _FakeFile("")

        def close(self):
            pass

    class _FakeParamiko:
        SSHClient = _FakeSSH

        @staticmethod
        def AutoAddPolicy():
            return object()

    monkeypatch.setitem(__import__("sys").modules, "paramiko", _FakeParamiko)

    shutdown_mod._shutdown_linux("10.0.0.8", "ubuntu", "secret")
    assert "sudo -S" in captured["command"]
    assert captured["stdin"].strip() == "secret"
    assert captured["connect"]["username"] == "ubuntu"


def test_linux_shutdown_as_root_uses_plain_command(monkeypatch):
    from app.modules.wol import shutdown as shutdown_mod

    captured = {}

    class _FakeStdin:
        def write(self, data):
            captured["stdin"] = data

        def flush(self):
            pass

        @property
        def channel(self):
            return type("C", (), {"shutdown_write": lambda self: None})()

    class _FakeFile:
        def __init__(self, text=""):
            self._text = text

        def read(self):
            return self._text.encode()

        @property
        def channel(self):
            return type("C", (), {"recv_exit_status": lambda self: 0})()

    class _FakeSSH:
        def set_missing_host_key_policy(self, policy):
            pass

        def connect(self, **kwargs):
            pass

        def exec_command(self, command, timeout=None):
            captured["command"] = command
            return _FakeStdin(), _FakeFile(""), _FakeFile("")

        def close(self):
            pass

    class _FakeParamiko:
        SSHClient = _FakeSSH

        @staticmethod
        def AutoAddPolicy():
            return object()

    monkeypatch.setitem(__import__("sys").modules, "paramiko", _FakeParamiko)

    shutdown_mod._shutdown_linux("10.0.0.8", "root", "secret")
    assert captured["command"] == "shutdown -h now"


def test_windows_smb_fallback_creates_service(monkeypatch):
    """Fallback SCM harus membuat service lalu menjalankannya."""
    from impacket.dcerpc.v5 import scmr, transport
    from app.modules.wol import shutdown as shutdown_mod

    calls = {}

    class _FakeDce:
        def connect(self):
            calls["connect"] = True

        def bind(self, uuid):
            calls["bind"] = True

        def request(self, req):
            calls.setdefault("requests", []).append(type(req).__name__)
            if type(req).__name__ == "ROpenSCManagerW":
                return {"lpScHandle": 1}
            if type(req).__name__ == "RCreateServiceW":
                calls["binpath"] = req["lpBinaryPathName"]
                return {"lpServiceHandle": 2}
            return {}

    class _FakeRpc:
        def set_dport(self, port):
            pass

        def setRemoteHost(self, host):
            calls["host"] = host

        def set_credentials(self, user, pw, domain):
            calls["creds"] = (user, pw, domain)

        def get_dce_rpc(self):
            return _FakeDce()

    monkeypatch.setattr(
        transport, "DCERPCTransportFactory", lambda binding: _FakeRpc()
    )

    message = shutdown_mod._shutdown_windows_smb(
        "10.0.0.7", "admin", "pw", "LAB"
    )
    assert "shutdown /s /t 0 /f" in calls["binpath"]
    assert calls["creds"] == ("admin", "pw", "LAB")
    assert "RStartServiceW" in calls["requests"]
    assert "RDeleteService" in calls["requests"]
    assert "10.0.0.7" in message


@pytest.mark.asyncio
async def test_shutdown_device_records_timestamp(monkeypatch):
    """Perintah shutdown yang berhasil harus menyimpan waktu shut down."""
    from app.modules.wol import service as service_mod
    from app.modules.wol import credentials

    class _FakeShutdownDevice:
        id = 7
        name = "Lab PC"
        is_active = True
        ip_address = "10.0.0.8"
        mac_address = "F46B8C050DD1"
        shutdown_type = "windows"
        shutdown_username = "admin"
        shutdown_password = None
        shutdown_target = None
        last_shutdown_at = None

    class _FakeSession:
        def __init__(self):
            self.device = _FakeShutdownDevice()
            self.committed = False

        async def get(self, model, pk):
            return self.device

        async def commit(self):
            self.committed = True

    monkeypatch.setattr(
        credentials.settings, "WOL_CREDENTIALS_KEY", "kunci-uji", raising=False
    )
    monkeypatch.setattr(
        service_mod, "send_shutdown", lambda **kwargs: _async_value({"ok": True})
    )

    db = _FakeSession()
    result = await service_mod.shutdown_device(db, 7)

    assert db.device.last_shutdown_at is not None
    assert db.committed
    assert result["device"]["id"] == 7
    assert result["shutdown_at"] == db.device.last_shutdown_at


async def _async_value(value):
    return value


def test_device_schema_boot_timeout():
    """Batas booting per perangkat: opsional saat create, default 180 saat read."""
    from pydantic import ValidationError

    from app.modules.wol.schemas import DeviceCreate, DeviceOut

    device = DeviceCreate(name="PC Lab", mac_address="F46B8C050DD1")
    assert device.boot_timeout_seconds is None

    server = DeviceCreate(
        name="Server", mac_address="F46B8C050DD2", boot_timeout_seconds=600
    )
    assert server.boot_timeout_seconds == 600

    # Di luar rentang wajar ditolak.
    with pytest.raises(ValidationError):
        DeviceCreate(
            name="X", mac_address="F46B8C050DD3", boot_timeout_seconds=5
        )

    out = DeviceOut(
        id=1,
        name="PC Lab",
        mac_address="F46B8C050DD1",
        ip_address=None,
        description=None,
        owner_id=None,
        is_active=True,
        last_woken_at=None,
        last_shutdown_at=None,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    assert out.boot_timeout_seconds == 180
