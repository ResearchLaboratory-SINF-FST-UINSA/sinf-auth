# 1. Ambil Admin Token
ADMIN_TOKEN=$(curl -s -X POST "https://sso.sinflab.my.id/realms/SINF-UINSA/protocol/openid-connect/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=sinf-web-admin" \
  -d "client_secret=SECRET_ADMIN_ANDA" | jq -r .access_token)

# 2. Cari user berdasarkan email
curl -s -X GET "https://sso.sinflab.my.id/admin/realms/SINF-UINSA/users?email=umarabziz2@gmail.com&exact=true" \
  -H "Authorization: Bearer $ADMIN_TOKEN"

# 3. Cari user berdasarkan username
curl -s -X GET "https://sso.sinflab.my.id/admin/realms/SINF-UINSA/users?username=umarabziz2&exact=true" \
  -H "Authorization: Bearer $ADMIN_TOKEN"

curl -i -X DELETE "https://sso.sinflab.my.id/admin/realms/SINF-UINSA/users/1895cbc4-e9a7-47ab-9002-44ac616e3397" \
  -H "Authorization: Bearer $ADMIN_TOKEN"


curl -X POST "https://sso.sinflab.my.id/realms/SINF-UINSA/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "client_id=sinf-web-client" \
  -d "client_secret=LMsWZY9xvF195xdDk3NAwnSezlzALECh" \
  -d "grant_type=password" \
  -d "username=umarabziz2" \
  -d "password=azizaziz" \
  -d "scope=openid profile email"

curl -X POST "https://sso.sinflab.my.id/realms/SINF-UINSA/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "client_id=sinf-web-client" \
  -d "client_secret=LMsWZY9xvF195xdDk3NAwnSezlzALECh" \
  -d "grant_type=password" \
  -d "username=umarabziz2@gmail.com" \
  -d "password=azizaziz" \
  -d "scope=openid profile email"