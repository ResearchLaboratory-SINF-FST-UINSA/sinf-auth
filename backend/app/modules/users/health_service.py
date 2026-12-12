"""Utilitas probe kesehatan aplikasi eksternal.

Parsing target dan klasifikasi status HTTP adalah fungsi murni supaya
bisa diuji tanpa jaringan. Probe async ada di file yang sama (lihat
`probe_health`).
"""
from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from typing import Callable

import httpx

CACHE_TTL_SECONDS = 30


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


class HealthCache:
    """Cache hasil probe per app dengan TTL. `clock` bisa di-override untuk tes."""

    def __init__(self, ttl_seconds: int = CACHE_TTL_SECONDS) -> None:
        self.ttl_seconds = ttl_seconds
        self.clock: Callable[[], float] = time.time
        self._store: dict[str, tuple[HealthResult, float]] = {}

    def get(self, app_id: str) -> HealthResult | None:
        entry = self._store.get(app_id)
        if not entry:
            return None
        result, expires_at = entry
        if self.clock() >= expires_at:
            return None
        return result

    def put(self, app_id: str, result: HealthResult) -> None:
        self._store[app_id] = (result, self.clock() + self.ttl_seconds)

    def invalidate(self, app_id: str | None = None) -> None:
        if app_id is None:
            self._store.clear()
        else:
            self._store.pop(app_id, None)


health_cache = HealthCache()


async def probe_health(target: HealthTarget, health_path: str | None, timeout_ms: int) -> HealthResult:
    """Probe TCP lalu HTTP GET. Status: up / degraded / down."""
    timeout = max(0.5, timeout_ms / 1000)
    started = time.monotonic()
    target_str = f"{target.scheme}://{target.host}:{target.port}{target.path}"

    try:
        _, writer = await asyncio.wait_for(
            asyncio.open_connection(target.host, target.port), timeout=timeout
        )
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass
    except Exception as exc:
        latency = int((time.monotonic() - started) * 1000)
        return HealthResult(
            status="down",
            latency_ms=latency,
            http_status=None,
            message=f"{type(exc).__name__}: {exc}",
            target=target_str,
            checked_at=int(time.time()),
        )

    path = health_path or target.path
    if not path.startswith("/"):
        path = f"/{path}"
    url = f"{target.scheme}://{target.host}:{target.port}{path}"
    try:
        async with httpx.AsyncClient(timeout=timeout, verify=False, follow_redirects=True) as client:
            response = await client.get(url)
        latency = int((time.monotonic() - started) * 1000)
        status = classify_http_status(response.status_code)
        message = "OK" if status == "up" else f"HTTP {response.status_code}"
        return HealthResult(
            status=status,
            latency_ms=latency,
            http_status=response.status_code,
            message=message,
            target=url,
            checked_at=int(time.time()),
        )
    except Exception as exc:
        latency = int((time.monotonic() - started) * 1000)
        return HealthResult(
            status="degraded",
            latency_ms=latency,
            http_status=None,
            message=f"{type(exc).__name__}: {exc}",
            target=url,
            checked_at=int(time.time()),
        )
