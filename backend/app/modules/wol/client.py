import httpx

from app.core.config import settings
from app.common.http import safe_json, safe_json_dict, response_excerpt


class WolAgentError(Exception):
    pass


async def send_wake(mac: str) -> dict:
    try:
        async with httpx.AsyncClient(timeout=settings.WOL_AGENT_TIMEOUT) as client:
            res = await client.post(
                f"{settings.WOL_AGENT_URL}/wake",
                json={"mac": mac},
                headers={"X-WOL-Token": settings.WOL_AGENT_TOKEN},
            )
    except httpx.HTTPError as e:
        raise WolAgentError(f"agent tidak terjangkau: {e}") from e

    if res.status_code != 200:
        raise WolAgentError(f"agent menolak permintaan: HTTP {res.status_code}")
    return safe_json_dict(res)


async def send_check(items: list[dict]) -> list[dict]:
    """Cek status hidup beberapa perangkat sekaligus.

    `items` = [{"mac": ..., "ip": ...}, ...]. Balasan agent berisi daftar
    hasil dengan urutan sama seperti request.
    """
    try:
        async with httpx.AsyncClient(timeout=settings.WOL_AGENT_TIMEOUT) as client:
            res = await client.post(
                f"{settings.WOL_AGENT_URL}/check",
                json={"items": items},
                headers={"X-WOL-Token": settings.WOL_AGENT_TOKEN},
            )
    except httpx.HTTPError as e:
        raise WolAgentError(f"agent tidak terjangkau: {e}") from e

    if res.status_code != 200:
        raise WolAgentError(f"agent menolak permintaan: HTTP {res.status_code}")
    return safe_json_dict(res).get("results", [])


async def send_shutdown(
    platform: str,
    ip: str,
    mac: str | None = None,
    username: str | None = None,
    password: str | None = None,
    target: str | None = None,
) -> dict:
    """Minta agent menjalankan perintah shutdown pada mesin remote."""
    payload = {
        "platform": platform,
        "ip": ip,
        "mac": mac,
        "username": username,
        "password": password,
        "target": target,
    }
    try:
        async with httpx.AsyncClient(timeout=settings.WOL_SHUTDOWN_TIMEOUT) as client:
            res = await client.post(
                f"{settings.WOL_AGENT_URL}/shutdown",
                json=payload,
                headers={"X-WOL-Token": settings.WOL_AGENT_TOKEN},
            )
    except httpx.HTTPError as e:
        raise WolAgentError(f"agent tidak terjangkau: {e}") from e

    if res.status_code != 200:
        detail = (
            safe_json_dict(res).get("detail")
            if res.headers.get("content-type", "").startswith("application/json")
            else response_excerpt(res)
        )
        raise WolAgentError(
            detail or f"agent menolak permintaan: HTTP {res.status_code}"
        )
    return safe_json_dict(res)
