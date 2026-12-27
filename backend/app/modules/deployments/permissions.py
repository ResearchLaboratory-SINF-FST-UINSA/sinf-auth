"""Aturan akses modul App Deployment (PRD bagian 26).

Role dikelola di Keycloak. Pola di sini sama dengan modul lain: kode role
dikumpulkan dari klaim `groups` dan `realm_access.roles` pada JWT, lalu
dinormalikan (prefix `/` dibuang).
"""
from __future__ import annotations

ADMIN_ROLE_CODES = ("SINF_Role_SysAdmin", "admin", "sinf-admin")
SUPERVISOR_ROLE_CODES = ("SINF_Role_Dosen", "SINF_Role_DosenPembimbing", "Dosen")
AUDITOR_ROLE_CODES = ("SINF_Role_Auditor", "Auditor")


def caller_role_codes(current_user: dict) -> set[str]:
    realm = current_user.get("realm_access", {}) or {}
    realm_roles = realm.get("roles", []) if isinstance(realm, dict) else []
    raw = set(current_user.get("groups", []) or []) | set(realm_roles or [])
    return {str(r).replace("/", "") for r in raw if isinstance(r, str)}


def is_admin(current_user: dict) -> bool:
    return any(code in caller_role_codes(current_user) for code in ADMIN_ROLE_CODES)


def is_supervisor(current_user: dict) -> bool:
    return any(code in caller_role_codes(current_user) for code in SUPERVISOR_ROLE_CODES)


def is_auditor(current_user: dict) -> bool:
    return any(code in caller_role_codes(current_user) for code in AUDITOR_ROLE_CODES)
