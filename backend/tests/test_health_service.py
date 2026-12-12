import pytest
from app.modules.users.health_service import classify_http_status, parse_health_target


def test_parse_full_url():
    t = parse_health_target("http://10.0.0.5:8080/health")
    assert (t.scheme, t.host, t.port, t.path) == ("http", "10.0.0.5", 8080, "/health")


def test_parse_bare_host_port_defaults_http_80():
    t = parse_health_target("10.0.0.5:9000")
    assert (t.scheme, t.host, t.port) == ("http", "10.0.0.5", 9000)


def test_parse_https_defaults_443():
    t = parse_health_target("https://app.uinsa.ac.id")
    assert (t.scheme, t.host, t.port, t.path) == ("https", "app.uinsa.ac.id", 443, "/")


def test_parse_bare_host_defaults_http_80():
    t = parse_health_target("app.uinsa.ac.id")
    assert (t.scheme, t.host, t.port) == ("http", "app.uinsa.ac.id", 80)


def test_parse_keeps_query_and_strips_it():
    t = parse_health_target("http://host:8080/health?x=1")
    assert t.path == "/health"


def test_parse_query_without_path_does_not_leak_into_host():
    t = parse_health_target("http://host:8080?x=1")
    assert (t.host, t.port, t.path) == ("host", 8080, "/")


def test_parse_fragment_is_stripped():
    t = parse_health_target("http://host:8080/health#section")
    assert (t.host, t.path) == ("host", "/health")


def test_parse_empty_raises():
    with pytest.raises(ValueError):
        parse_health_target("   ")


def test_classify_http_status():
    assert classify_http_status(200) == "up"
    assert classify_http_status(204) == "up"
    assert classify_http_status(301) == "up"
    assert classify_http_status(404) == "degraded"
    assert classify_http_status(503) == "degraded"
