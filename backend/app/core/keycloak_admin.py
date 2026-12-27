import httpx
from app.core.config import settings
from app.common.exceptions import AppException

class KeycloakAdminClient:
    def __init__(self):
        self.base_url = settings.KEYCLOAK_URL.rstrip('/')
        self.realm = settings.KEYCLOAK_REALM

    async def get_admin_token(self) -> str:
        url = f"{self.base_url}/realms/{self.realm}/protocol/openid-connect/token"
        data = {
            "grant_type": "client_credentials",
            "client_id": settings.KEYCLOAK_ADMIN_CLIENT_ID,
            "client_secret": settings.KEYCLOAK_ADMIN_CLIENT_SECRET,
        }
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(url, data=data)
            if res.status_code != 200:
                raise AppException(f"Gagal mendapatkan admin token: {res.text}", 500)
            return res.json()["access_token"]

    async def create_user(self, username: str, email: str, first_name: str, last_name: str, password: str) -> str:
        token = await self.get_admin_token()
        url = f"{self.base_url}/admin/realms/{self.realm}/users"
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        
        # User dibuat DISABLED dulu sampai OTP diverifikasi
        payload = {
            "username": username,
            "email": email,
            "firstName": first_name,
            "lastName": last_name,
            "enabled": False,
            "emailVerified": False,
            "requiredActions": [],
            "credentials": [{
                "type": "password", 
                "value": password, 
                "temporary": False
            }]
        }
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(url, json=payload, headers=headers)
            if res.status_code == 409:
                raise AppException("Username atau email sudah terdaftar di Keycloak", 409)
            if res.status_code != 201:
                raise AppException(f"Gagal membuat user di Keycloak: {res.text}", 400)
            
            location = res.headers.get("Location")
            return location.split("/")[-1]

    async def activate_user(self, keycloak_id: str):
        token = await self.get_admin_token()
        url = f"{self.base_url}/admin/realms/{self.realm}/users/{keycloak_id}"
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        payload = {
            "enabled": True,
            "emailVerified": True,
            "requiredActions": []
        }
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.put(url, json=payload, headers=headers)
            if res.status_code not in (200, 204):
                raise AppException(f"Gagal aktivasi user di Keycloak: {res.text}", 400)

    async def reset_password(self, keycloak_id: str, new_password: str):
        token = await self.get_admin_token()
        url = f"{self.base_url}/admin/realms/{self.realm}/users/{keycloak_id}/reset-password"
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        payload = {"type": "password", "value": new_password, "temporary": False}
        
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.put(url, json=payload, headers=headers)
            if res.status_code != 204:
                raise AppException("Gagal mereset password di Keycloak", 400)

    async def add_user_to_group(self, keycloak_id: str, group_id: str):
        token = await self.get_admin_token()
        url = f"{self.base_url}/admin/realms/{self.realm}/users/{keycloak_id}/groups/{group_id}"
        headers = {"Authorization": f"Bearer {token}"}

        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.put(url, headers=headers)
            if res.status_code not in (204, 200):
                raise AppException("Gagal menambahkan role group di Keycloak", 400)

    async def find_user(self, username: str | None = None, email: str | None = None) -> dict | None:
        """Cari user Keycloak berdasarkan username atau email.

        Dipakai saat seeding/import supaya prosesnya idempoten: user yang
        sudah ada tidak dibuat dua kali.
        """
        token = await self.get_admin_token()
        url = f"{self.base_url}/admin/realms/{self.realm}/users"
        params = {"exact": "true"}
        if username:
            params["username"] = username
        if email:
            params["email"] = email
        headers = {"Authorization": f"Bearer {token}"}
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(url, params=params, headers=headers)
            if res.status_code != 200:
                return None
            users = res.json()
            return users[0] if users else None

    async def remove_user_from_group(self, keycloak_id: str, group_id: str):
        """Kebalikan dari add_user_to_group — dipakai saat rollback approval."""
        token = await self.get_admin_token()
        url = f"{self.base_url}/admin/realms/{self.realm}/users/{keycloak_id}/groups/{group_id}"
        headers = {"Authorization": f"Bearer {token}"}

        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.delete(url, headers=headers)
            # 204 = sukses, 404 = user sudah tidak di group (dianggap sukses).
            if res.status_code not in (204, 200, 404):
                raise AppException("Gagal menghapus role group di Keycloak", 400)

keycloak_admin = KeycloakAdminClient()