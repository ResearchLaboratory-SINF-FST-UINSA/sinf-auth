"""Utilitas probe kesehatan aplikasi eksternal.

Parsing target dan klasifikasi status HTTP adalah fungsi murni supaya
bisa diuji tanpa jaringan. Probe async ada di file yang sama (lihat
`probe_health`).
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class HealthTarget:
    scheme: str
    host: str
    port: int
    path: str


@dataclass
class HealthResult:
    status: str
    latency_ms: int
    http_status: int | None
    message: str
    target: str
    checked_at: int


def parse_health_target(url: str) -> HealthTarget:
    raw = (url or "").strip()
    if not raw:
        raise ValueError("URL health kosong")
    if "://" not in raw:
        raw = f"http://{raw}"
    scheme, _, rest = raw.partition("://")
    scheme = scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError(f"Scheme tidak didukung: {scheme}")
    authority, _, path_q = rest.partition("/")
    path = f"/{path_q.split('?')[0].split('#')[0]}" if path_q else "/"
    # Query/fragment pada authority (mis. "http://host?x=1") bukan bagian host.
    authority = authority.split("?", 1)[0].split("#", 1)[0]
    if "@" in authority:
        authority = authority.rsplit("@", 1)[1]
    if authority.startswith("["):
        host, _, tail = authority.partition("]")
        host = host[1:]
        port = int(tail[1:]) if tail.startswith(":") and tail[1:].isdigit() else (443 if scheme == "https" else 80)
    else:
        host, _, port_s = authority.partition(":")
        port = int(port_s) if port_s.isdigit() else (443 if scheme == "https" else 80)
    if not host:
        raise ValueError("Host tidak ditemukan pada URL health")
    return HealthTarget(scheme=scheme, host=host, port=port, path=path)


def classify_http_status(code: int) -> str:
    return "up" if 200 <= code < 400 else "degraded"
