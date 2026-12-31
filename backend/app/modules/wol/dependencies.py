"""Dependency modul WOL: identitas caller (baris User di DB) + flag admin."""
from __future__ import annotations

import uuid

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dependencies import get_current_user, get_db
from app.common.roles import caller_is_sysadmin
from app.modules.users.models import User


async def get_caller_user(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """User DB yang mewakili caller (dicari dari `keycloak_id`)."""
    res = await db.execute(select(User).where(User.keycloak_id == current_user["sub"]))
    user = res.scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User tidak ditemukan di database",
        )
    return user


def caller_id(user: User) -> uuid.UUID:
    return user.id


def caller_admin(current_user: dict) -> bool:
    return caller_is_sysadmin(current_user)
