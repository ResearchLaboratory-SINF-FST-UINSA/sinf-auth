"""Eksekusi perintah "matikan" (shutdown) ke mesin remote.

Dijalankan di dalam WOL agent (yang punya akses ke LAN tempat PC lab berada).
Tiga platform didukung:

  - ``windows`` : WMIC/DCOM lewat impacket (butuh port 135/445 terbuka).
  - ``linux``   : SSH (Ubuntu/Debian & distro lain) lalu ``shutdown -h now``.
  - ``proxmox`` : SSH ke host Proxmox lalu ``qm shutdown <vmid>`` (atau
                  ``pct shutdown`` untuk LXC).

Semua fungsi di modul ini bersifat blocking; pemanggilnya (agent) membungkus
dengan ``asyncio.to_thread`` supaya event loop tidak tersendat.
"""

import asyncio
import logging
import random
import string

logger = logging.getLogger(__name__)

SUPPORTED_PLATFORMS = ("windows", "linux", "proxmox")

# Batas waktu koneksi & perintah.
CONNECT_TIMEOUT = 10
COMMAND_TIMEOUT = 20

# Batas waktu percobaan shutdown Windows (DCOM lalu SCM).
WINDOWS_DCOM_TIMEOUT = 25
WINDOWS_SCM_TIMEOUT = 25

# Kodebalikan WMI yang sering muncul (dari dokumentasi WMI).
WMI_ERRORS = {
    2: "akses ditolak — akun harus punya hak admin",
    8: "hanya-flag — perintah tidak dijalankan",
    9: "path tidak ditemukan",
    21: "timeout saat menjalankan perintah",
    70: "koneksi DCOM ke target terputus",
}

# Direktori kerja saat perintah dijalankan lewat WMI di mesin Windows.
WINDOWS_WORKING_DIR = "C:\\Windows\\System32"


class ShutdownError(Exception):
    """Kegagalan menjalankan perintah shutdown."""


def _split_username(username: str | None) -> tuple[str, str]:
    """Pisahkan ``DOMAIN\\user`` / ``user@domain`` jadi (user, domain)."""
    raw = (username or "").strip()
    if not raw:
        return "", ""
    if "\\" in raw:
        domain, _, user = raw.partition("\\")
        return user, domain
    if "@" in raw:
        user, _, domain = raw.partition("@")
        return user, domain
    return raw, ""


# ======================================================================
# Windows — DCOM/WMI
# ======================================================================

def _shutdown_windows(
    ip: str,
    username: str | None,
    password: str | None,
    domain: str | None = None,
) -> str:
    try:
        from impacket.dcerpc.v5.dcom import wmi
        from impacket.dcerpc.v5.dcomrt import DCOMConnection
        from impacket.dcerpc.v5.dtypes import NULL
    except ImportError as e:  # pragma: no cover - dependensi optional
        raise ShutdownError(
            "dukungan Windows butuh paket impacket di image agent"
        ) from e

    user, parsed_domain = _split_username(username)
    # Domain dari "DOMAIN\\user" menang; kalau tidak ada, pakai kolom domain.
    domain = parsed_domain or (domain or "").strip()
    if not user:
        raise ShutdownError("username Windows wajib diisi")

    try:
        # impacket memakai DCOM versi 5.7 (default). Jangan dipaksa ke versi
        # lain — target Windows akan menolak dengan RPC_E_VERSION_MISMATCH.
        # impacket 0.12 melakukan koneksi ke portmap di dalam constructor.
        dcom = DCOMConnection(ip, user, password or "", domain, remoteHost=ip)
        i_interface = dcom.CoCreateInstanceEx(
            wmi.CLSID_WbemLevel1Login, wmi.IID_IWbemLevel1Login
        )
        i_wbem_login = wmi.IWbemLevel1Login(i_interface)
        i_wbem_services = i_wbem_login.NTLMLogin("//./root/cimv2", NULL, NULL)
        i_wbem_login.RemRelease()

        win32_process, _ = i_wbem_services.GetObject("Win32_Process")
        # CurrentDirectory harus berupa path valid — impacket gagal memarshal
        # nilai kosong/None (WDOMarshal error "isUnicode").
        result = win32_process.Create(
            "shutdown /s /t 0 /f", WINDOWS_WORKING_DIR, None
        )
        i_wbem_services.RemRelease()

        code = getattr(result, "ReturnValue", 0)
        if code not in (0, None):
            raise ShutdownError(
                "WMI Win32_Process.Create gagal: "
                f"{WMI_ERRORS.get(code, f'kode {code}')}"
            )
    except ShutdownError:
        raise
    except Exception as e:
        raise ShutdownError(f"gagal menjalankan shutdown Windows: {e}") from e
    finally:
        if dcom is not None:
            try:
                dcom.disconnect()
            except Exception:  # pragma: no cover - best effort
                pass

    return "shutdown /s /t 0 /f dikirim via WMI"


# ======================================================================
# Windows — fallback: service via SCM over SMB (tanpa DCOM)
# ======================================================================

def _shutdown_windows_smb(
    ip: str,
    username: str | None,
    password: str | None,
    domain: str | None = None,
    command: str = r"%COMSPEC% /C shutdown /s /t 0 /f",
) -> str:
    """Jalankan perintah Windows lewat service yang dibuat lewat SMB.

    Jalur ini hanya butuh port 445 (named pipe \\pipe\\svcctl), tidak butuh
    DCOM/RPC dynamic port. Perintah berjalan sebagai SYSTEM, jadi akun login
    harus punya hak admin (bisa membuka Service Control Manager).
    """
    try:
        from impacket.dcerpc.v5 import scmr, transport
    except ImportError as e:  # pragma: no cover - dependensi optional
        raise ShutdownError(
            "dukungan Windows butuh paket impacket di image agent"
        ) from e

    user, parsed_domain = _split_username(username)
    domain = parsed_domain or (domain or "").strip()
    if not user:
        raise ShutdownError("username Windows wajib diisi")

    service_name = "WOLShut" + "".join(
        random.choice(string.ascii_uppercase) for _ in range(6)
    )

    rpc = transport.DCERPCTransportFactory(r"ncacn_np:%s[\pipe\svcctl]" % ip)
    rpc.set_dport(445)
    rpc.setRemoteHost(ip)
    rpc.set_credentials(user, password or "", domain)

    dce = rpc.get_dce_rpc()
    dce.connect()
    dce.bind(scmr.MSRPC_UUID_SCMR)

    service_handle = None
    try:
        h_scm = scmr.hROpenSCManagerW(dce)["lpScHandle"]
        resp = scmr.hRCreateServiceW(
            dce,
            h_scm,
            service_name,
            "WOL Shutdown",
            dwServiceType=scmr.SERVICE_WIN32_OWN_PROCESS,
            dwStartType=scmr.SERVICE_DEMAND_START,
            dwErrorControl=scmr.SERVICE_ERROR_NORMAL,
            lpBinaryPathName=command,
        )
        service_handle = resp["lpServiceHandle"]
        scmr.hRStartServiceW(dce, service_handle)
    except Exception as e:
        raise ShutdownError(
            f"gagal menjalankan perintah lewat service Windows: {e}"
        ) from e
    finally:
        # Berhapus service-nya (machine mungkin sudah mati, jadi abaikan error).
        if service_handle is not None:
            try:
                # impacket 0.12 memakai hRDeleteService (tanpauffix "W").
                delete = getattr(scmr, "hRDeleteServiceW", None) or scmr.hRDeleteService
                delete(dce, service_handle)
                scmr.hRCloseServiceHandle(dce, service_handle)
            except Exception:  # pragma: no cover - best effort
                pass

    return f"{command} dijalankan sebagai service di {ip}"


# ======================================================================
# Linux / Ubuntu — SSH
# ======================================================================

def _ssh_exec(
    ip: str,
    username: str | None,
    password: str | None,
    command: str,
    stdin_data: str | None = None,
) -> str:
    try:
        import paramiko
    except ImportError as e:  # pragma: no cover - dependensi optional
        raise ShutdownError(
            "dukungan Linux/Proxmox butuh paket paramiko di image agent"
        ) from e

    user = (username or "root").strip() or "root"
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(
            hostname=ip,
            port=22,
            username=user,
            password=password or None,
            timeout=CONNECT_TIMEOUT,
            banner_timeout=CONNECT_TIMEOUT,
            auth_timeout=CONNECT_TIMEOUT,
            allow_agent=False,
            look_for_keys=False,
        )
        stdin, stdout, stderr = client.exec_command(command, timeout=COMMAND_TIMEOUT)
        if stdin_data is not None:
            stdin.write(stdin_data + "\n")
            stdin.flush()
            stdin.channel.shutdown_write()
        out = stdout.read().decode(errors="replace").strip()
        err = stderr.read().decode(errors="replace").strip()
        status = stdout.channel.recv_exit_status()
    except ShutdownError:
        raise
    except Exception as e:
        raise ShutdownError(f"gagal konek SSH ke {ip}: {e}") from e
    finally:
        try:
            client.close()
        except Exception:  # pragma: no cover - best effort
            pass

    if status not in (0, None):
        raise ShutdownError(f"perintah remote gagal (exit {status}): {err or out}")
    return out or err or "ok"


def _shutdown_linux(ip: str, username: str | None, password: str | None) -> str:
    user = (username or "root").strip() or "root"
    if user == "root":
        return _ssh_exec(ip, user, password, "shutdown -h now")

    # User non-root butuh sudo; password dikirim lewat stdin supaya tidak
    # muncul di process list mesin target.
    return _ssh_exec(
        ip,
        user,
        password,
        "sudo -S -p '' shutdown -h now",
        stdin_data=password or "",
    )


# ======================================================================
# Proxmox — SSH ke host, matikan guest
# ======================================================================

def _shutdown_proxmox(
    ip: str, username: str | None, password: str | None, target: str | None
) -> str:
    raw = (target or "").strip()
    if not raw:
        raise ShutdownError("VMID Proxmox wajib diisi (contoh: 101 atau lxc:101)")

    kind = "qm"
    if raw.lower().startswith("lxc:"):
        kind, raw = "pct", raw.split(":", 1)[1].strip()
    if not raw.isdigit():
        raise ShutdownError(f"VMID Proxmox tidak valid: {raw}")

    command = f"{kind} shutdown {raw}"
    out = _ssh_exec(ip, username or "root", password, command)
    return f"{command} dijalankan di host Proxmox ({out or 'ok'})"


# ======================================================================
# Entry point
# ======================================================================

async def run_shutdown(
    platform: str,
    ip: str,
    username: str | None = None,
    password: str | None = None,
    target: str | None = None,
) -> dict:
    """Jalankan perintah shutdown sesuai platform. Blocking call di-offload."""
    kind = (platform or "").strip().lower()
    if kind not in SUPPORTED_PLATFORMS:
        raise ShutdownError(
            f"platform shutdown tidak didukung: {platform!r} "
            f"(pilihan: {', '.join(SUPPORTED_PLATFORMS)})"
        )
    if not ip:
        raise ShutdownError("IP perangkat belum diisi")

    if kind == "windows":
        # Untuk Windows, kolom "target" dipakai sebagai domain (mis. LAB).
        errors: list[str] = []
        try:
            message = await asyncio.wait_for(
                asyncio.to_thread(
                    _shutdown_windows, ip, username, password, target
                ),
                timeout=WINDOWS_DCOM_TIMEOUT,
            )
        except asyncio.TimeoutError:
            errors.append(
                f"DCOM timeout setelah {WINDOWS_DCOM_TIMEOUT:.0f} detik"
            )
            message = ""
        except ShutdownError as e:
            errors.append(str(e))
            message = ""
        except Exception as e:  # pragma: no cover - tak terduga
            errors.append(f"DCOM gagal: {e}")
            message = ""

        if not message:
            # Fallback: service via SCM over SMB — tanpa DCOM.
            try:
                message = await asyncio.wait_for(
                    asyncio.to_thread(
                        _shutdown_windows_smb, ip, username, password, target
                    ),
                    timeout=WINDOWS_SCM_TIMEOUT,
                )
            except asyncio.TimeoutError:
                raise ShutdownError(
                    "; ".join(errors + [f"SCM timeout setelah {WINDOWS_SCM_TIMEOUT:.0f} detik"])
                ) from None
            except ShutdownError as e:
                detail = "; ".join(errors + [str(e)])
                if "access_denied" in detail or "access denied" in detail.lower():
                    detail += (
                        " — akun ini tidak punya hak admin pada mesin target. "
                        "Gunakan akun administrator, atau masukkan akun tersebut "
                        "ke grup lokal Administrators / Remote Management Users."
                    )
                raise ShutdownError(detail) from None
    elif kind == "linux":
        message = await asyncio.to_thread(_shutdown_linux, ip, username, password)
    else:
        message = await asyncio.to_thread(
            _shutdown_proxmox, ip, username, password, target
        )

    return {"platform": kind, "ip": ip, "message": message}
