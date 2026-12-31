"""Cek peran SysAdmin dari klaim JWT (Keycloak).

Claims dibaca dari `groups` realm dan `realm_access.roles`, keduanya
dinormalisasi (garis `/` dibuang) supaya nama role dari realm bisa ditulis
dalam bentuk `nama/realm`.
"""
from __future__ import annotations

from fastapi import Depends, HTTPException, status

from app.common.dependencies import get_current_user

ADMIN_ROLE_CODES = ("SINF_Role_SysAdmin", "admin", "sinf-admin")


def role_codes(current_user: dict) -> set[str]:
    """Kumpulkan semua role caller dari klaim `groups` dan `realm_access.roles`."""
    realm = current_user.get("realm_access", {}) or {}
    realm_roles = realm.get("roles", []) if isinstance(realm, dict) else []
    raw = set(current_user.get("groups", []) or []) | set(realm_roles or [])
    return {str(r).replace("/", "") for r in raw if isinstance(r, str)}


def caller_is_sysadmin(current_user: dict) -> bool:
    """True bila caller punya role admin."""
    codes = role_codes(current_user)
    return any(code in codes for code in ADMIN_ROLE_CODES)


async def require_sysadmin(current_user: dict = Depends(get_current_user)) -> dict:
    """Guard admin: 403 bila caller bukan SysAdmin."""
    if not caller_is_sysadmin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya SysAdmin yang boleh mengakses endpoint ini",
        )
    return current_user
