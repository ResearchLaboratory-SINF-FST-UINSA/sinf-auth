import asyncio
import hmac
import ipaddress
import os
import socket
import time

import psutil
from fastapi import FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from app.modules.wol.shutdown import ShutdownError, run_shutdown

WOL_AGENT_TOKEN = os.environ.get("WOL_AGENT_TOKEN", "")
app = FastAPI(title="WOL Agent", docs_url=None, redoc_url=None, openapi_url=None)

# Port yang dicek saat memverifikasi apakah mesin benar-benar bangun.
# Port RDP/SSH/SMB/HTTP — biasanya salah satunya terbuka di PC laboratorium.
PROBE_PORTS = (3389, 22, 445, 80, 443)
PROBE_TIMEOUT = 0.8


class WakeRequest(BaseModel):
    mac: str = Field(min_length=12, max_length=17)


class CheckItem(BaseModel):
    mac: str | None = None
    ip: str | None = None


class CheckRequest(BaseModel):
    items: list[CheckItem] = Field(default_factory=list)


class ShutdownRequest(BaseModel):
    ip: str | None = None
    mac: str | None = None
    platform: str = Field(min_length=1, max_length=20)
    username: str | None = None
    password: str | None = None
    target: str | None = None


def _active_broadcasts():
    stats = psutil.net_if_stats()
    result = []
    for name, addrs in psutil.net_if_addrs().items():
        if name not in stats or not stats[name].isup or "loopback" in name.lower():
            continue
        for a in addrs:
            if a.family != socket.AF_INET or not a.netmask:
                continue
            if a.address.startswith(("127.", "169.254.")):
                continue
            net = ipaddress.IPv4Network(f"{a.address}/{a.netmask}", strict=False)
            result.append((name, a.address, str(net.broadcast_address)))
    return result


def _open_broadcast_socket(local_ip: str):
    """Socket UDP siap kirim broadcast, terikat ke IP interface asal."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    sock.bind((local_ip, 0))
    return sock


def _send_magic(mac_hex: str) -> list[dict]:
    packet = bytes.fromhex("FF" * 6 + mac_hex * 16)
    report = []
    for name, local_ip, bcast in _active_broadcasts():
        try:
            with _open_broadcast_socket(local_ip) as sock:
                for target in (bcast, "255.255.255.255"):
                    for port in (9, 7):
                        sock.sendto(packet, (target, port))
            report.append({"iface": name, "ip": local_ip, "broadcast": bcast, "ok": True})
        except OSError as e:
            report.append({"iface": name, "ip": local_ip, "ok": False, "error": str(e)})
    return report


def _resolve_ip_from_arp(mac: str) -> str | None:
    """Cari IP device dari MAC lewat tabel ARP kernel (/proc/net/arp).

    Dipakai kalau perangkat tidak punya IP yang dicatat manual.
    """
    if not mac:
        return None
    target = mac.replace(":", "").replace("-", "").lower()
    try:
        with open("/proc/net/arp", "r") as f:
            next(f, None)  # skip header
            for line in f:
                parts = line.split()
                if len(parts) >= 4 and parts[3].replace(":", "").lower() == target:
                    return parts[0]
    except OSError:
        return None
    return None


async def _probe_tcp(ip: str, ports=PROBE_PORTS, timeout=PROBE_TIMEOUT) -> dict:
    """Cek apakah host hidup lewat koneksi TCP pada salah satu port.

    Dipakai sebagai ganti ICMP ping: agent berjalan tanpa hak privileged
    (tidak bisa membuat raw socket), sedangkan TCP connect selalu boleh.
    """
    for port in ports:
        started = time.monotonic()
        try:
            _reader, writer = await asyncio.wait_for(
                asyncio.open_connection(ip, port), timeout
            )
            writer.close()
            try:
                await writer.wait_closed()
            except OSError:
                pass
            return {
                "awake": True,
                "port": port,
                "latency_ms": round((time.monotonic() - started) * 1000, 2),
            }
        except (OSError, asyncio.TimeoutError):
            continue
    return {"awake": False, "port": None, "latency_ms": None}


async def _check_one(mac: str | None, ip: str | None) -> dict:
    target_ip = ip
    if not target_ip and mac:
        target_ip = _resolve_ip_from_arp(mac)

    if not target_ip:
        return {
            "mac": mac,
            "ip": None,
            "awake": False,
            "port": None,
            "latency_ms": None,
            "error": "IP belum diketahui — isi IP perangkat atau perbarui ARP.",
        }

    result = await _probe_tcp(target_ip)
    return {"mac": mac, "ip": target_ip, **result}


def _require_token(x_wol_token: str) -> None:
    if not WOL_AGENT_TOKEN or not hmac.compare_digest(x_wol_token, WOL_AGENT_TOKEN):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="token tidak valid")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/wake")
async def wake(body: WakeRequest, x_wol_token: str = Header(default="")):
    _require_token(x_wol_token)

    mac_clean = body.mac.replace(":", "").replace("-", "").strip().upper()
    if len(mac_clean) != 12 or any(c not in "0123456789ABCDEF" for c in mac_clean):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="format MAC tidak valid")

    results = _send_magic(mac_clean)
    if not results:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="tidak ada interface aktif")
    return {"mac": body.mac, "sent": results}


@app.post("/check")
async def check(body: CheckRequest, x_wol_token: str = Header(default="")):
    """Verifikasi apakah perangkat benar-benar hidup (probe TCP).

    Menerima banyak item sekaligus supaya polling periodik tidak menambah
    jumlah request HTTP ke agent.
    """
    _require_token(x_wol_token)

    results = await asyncio.gather(
        *(_check_one(item.mac, item.ip) for item in body.items)
    )
    return {"results": list(results)}


@app.post("/shutdown")
async def shutdown(body: ShutdownRequest, x_wol_token: str = Header(default="")):
    """Matikan mesin remote (Windows/Linux/Proxmox) memakai kredensial device."""
    _require_token(x_wol_token)

    target_ip = body.ip
    if not target_ip and body.mac:
        target_ip = _resolve_ip_from_arp(body.mac)

    try:
        return await run_shutdown(
            platform=body.platform,
            ip=target_ip or "",
            username=body.username,
            password=body.password,
            target=body.target,
        )
    except ShutdownError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))
