import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app.modules.users.health_service import HealthCache, HealthResult, parse_health_target, probe_health


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"ok")
        else:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"err")

    def log_message(self, *args):
        pass


@pytest.fixture()
def http_server():
    srv = HTTPServer(("127.0.0.1", 0), _Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield srv.server_address[1]
    srv.shutdown()


def _closed_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


async def test_probe_up_when_health_path_200(http_server):
    target = parse_health_target(f"http://127.0.0.1:{http_server}")
    res = await probe_health(target, "/health", 3000)
    assert res.status == "up"
    assert res.http_status == 200
    assert res.latency_ms >= 0


async def test_probe_degraded_when_http_500(http_server):
    target = parse_health_target(f"http://127.0.0.1:{http_server}")
    res = await probe_health(target, "/tidak-ada", 3000)
    assert res.status == "degraded"
    assert res.http_status == 500


async def test_probe_down_when_port_closed():
    target = parse_health_target(f"http://127.0.0.1:{_closed_port()}")
    res = await probe_health(target, "/health", 2000)
    assert res.status == "down"
    assert res.http_status is None
    assert res.message


async def test_probe_uses_target_path_when_health_path_none(http_server):
    target = parse_health_target(f"http://127.0.0.1:{http_server}/health")
    res = await probe_health(target, None, 3000)
    assert res.status == "up"


def test_cache_returns_none_when_empty():
    cache = HealthCache(ttl_seconds=30)
    assert cache.get("a") is None


def test_cache_returns_stored_result():
    cache = HealthCache(ttl_seconds=30)
    result = HealthResult(status="up", latency_ms=1, http_status=200, message="OK", target="t", checked_at=0)
    cache.put("a", result)
    assert cache.get("a") is result


def test_cache_expires_after_ttl():
    cache = HealthCache(ttl_seconds=30)
    cache.put("a", HealthResult(status="up", latency_ms=1, http_status=200, message="OK", target="t", checked_at=0))
    cache.clock = lambda: 10**12  # masa depan: entri dianggap kedaluwarsa
    assert cache.get("a") is None
