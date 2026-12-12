import httpx
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.common.dependencies import get_current_user
from app.core.config import settings

security = HTTPBearer()


def require_permission(resource: str, scope: str = "access"):
    """
    Dependency FastAPI yang mengevaluasi izin melalui Keycloak
    Authorization Services (UMA 2.0 Ticket Grant).
    """
    async def permission_dependency(
        credentials: HTTPAuthorizationCredentials = Depends(security),
        current_user: dict = Depends(get_current_user),
    ) -> dict:
        audience = settings.KEYCLOAK_AUTHZ_CLIENT_ID or settings.KEYCLOAK_CLIENT_ID
        payload = {
            "grant_type": "urn:ietf:params:oauth:grant-type:uma-ticket",
            "audience": audience,
            "permission": f"{resource}#{scope}",
            "response_mode": "decision",
        }
        headers = {
            "Authorization": f"Bearer {credentials.credentials}",
            "Content-Type": "application/x-www-form-urlencoded",
        }

        async with httpx.AsyncClient(timeout=5.0) as client:
            try:
                res = await client.post(
                    settings.token_endpoint,
                    data=payload,
                    headers=headers,
                )
            except httpx.RequestError:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Layanan otorisasi Keycloak tidak dapat dihubungi",
                )

        if res.status_code != 200 or res.json().get("result") is not True:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Akses ditolak untuk resource '{resource}' ({scope})",
            )

        return current_user

    return permission_dependency