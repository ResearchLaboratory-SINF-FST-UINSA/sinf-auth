"""Dependency & helper bersama untuk modul Remote Gateway."""
from __future__ import annotations

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_current_user, get_db
from app.modules.users.models import User

# Role yang dianggap SysAdmin. Sama seperti management_router.py supaya
# konsisten: admin here berarti "melihat & mengelola semua gateway".
ADMIN_ROLE_CODES = ("SINF_Role_SysAdmin", "admin", "sinf-admin")


def _role_codes(current_user: dict) -> set[str]:
    realm = current_user.get("realm_access", {}) or {}
    realm_roles = realm.get("roles", []) if isinstance(realm, dict) else []
    raw = set(current_user.get("groups", []) or []) | set(realm_roles or [])
    return {str(r).replace("/", "") for r in raw if isinstance(r, str)}


def caller_is_sysadmin(current_user: dict) -> bool:
    """True bila caller punya role admin (claims `groups`/`realm_access`)."""
    codes = _role_codes(current_user)
    return any(code in codes for code in ADMIN_ROLE_CODES)


async def get_caller_user(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """User DB yang mewakili caller (dicari dari `keycloak_id`)."""
    res = await db.execute(
        select(User).where(User.keycloak_id == current_user["sub"])
    )
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User tidak ditemukan di database",
        )
    return user


async def require_sysadmin(
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Guard admin untuk modul gateway (bukan UMA — pakai klaim JWT,
    sama seperti management_router.py)."""
    if not caller_is_sysadmin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya SysAdmin yang boleh mengakses endpoint ini",
        )
    return current_user
