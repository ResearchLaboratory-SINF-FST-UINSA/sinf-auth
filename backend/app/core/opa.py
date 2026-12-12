# import httpx
# from app.core.config import settings

# # OPA_URL = base URL OPA (mis. http://opa:8181). opa.py menambahkan path
# # /v1/data/{package}/authz/allow secara eksplisit agar tidak ada suffix
# # '/v1/data/...' yang tertinggal di env (yang sebelumnya menyebabkan
# # URL dobel seperti ".../authz/v1/data/prodi/authz/allow" → 404 dari
# # OPA → false → 403).
# OPA_BASE_URL = settings.OPA_URL.rstrip("/")

# # Dua package policy yang aktif di repo ini:
# #   - main    → package main.authz     (default bundle, lihat main-rego.md)
# #   - prodi   → package prodi.authz    (lihat prodi-rego.md, dipakai utama)
# MAIN_POLICY_PATH = "/v1/data/main/authz/allow"
# PRODI_POLICY_PATH = "/v1/data/prodi/authz/allow"


# async def check_opa_permission(
#     user_payload: dict,
#     action_permission: str = None,
#     path: str = None,
#     method: str = "GET",
#     resource_id: str = None,
#     assigned_resources: list[str] = None
# ) -> bool:
#     payload = {
#         "input": {
#             "user": user_payload,
#             "groups": user_payload.get("groups", []),
#             "action_permission": action_permission,
#             "path": path,
#             "method": method,
#             "resource_id": resource_id,
#             "assigned_resources": assigned_resources or []
#         }
#     }

#     url = f"{OPA_BASE_URL}{PRODI_POLICY_PATH}"

#     async with httpx.AsyncClient(timeout=3.0) as client:
#         try:
#             res = await client.post(url, json=payload)
#             if res.status_code != 200:
#                 return False
#             return res.json().get("result", False)
#         except Exception:
#             return False

# async def evaluate_opa(user: dict, action: str, resource: str, context: dict = None) -> bool:
#     payload = {
#         "input": {
#             "user": user,
#             "action": action,
#             "resource": resource,
#             "context": context or {}
#         }
#     }
#     url = f"{OPA_BASE_URL}{MAIN_POLICY_PATH}"
#     async with httpx.AsyncClient(timeout=3.0) as client:
#         try:
#             res = await client.post(url, json=payload)
#             if res.status_code != 200:
#                 return False
#             return res.json().get("result", False)
#         except Exception:
#             return False