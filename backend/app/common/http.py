"""Helper untuk membaca body JSON dari respons HTTP upstream.

Keycloak / gateway kadang balas dengan body kosong (mis. 502 dari proxy
saat server hilir sedang mati). `res.json()` akan melempar JSONDecodeError
yang tidak menjelaskan apa pun, jadi body-nya dibaca aman di sini.
"""

import json
from typing import Any


_UNSET = object()


def safe_json(res: Any, default: Any = _UNSET) -> Any:
    """Parse body JSON; kalau body kosong/tidak valid, kembalikan `default`."""
    try:
        return res.json()
    except (json.JSONDecodeError, ValueError, UnicodeDecodeError):
        return {} if default is _UNSET else default


def safe_json_dict(res: Any) -> dict:
    """Sama seperti `safe_json`, tapi selalu mengembalikan dict."""
    value = safe_json(res, default={})
    return value if isinstance(value, dict) else {}


def response_excerpt(res: Any, limit: int = 200) -> str:
    """Potongan singkat body respons untuk pesan error."""
    try:
        text = (res.text or "").strip().replace("\n", " ")
    except Exception:  # pragma: no cover - best effort
        return ""
    return text[:limit]
