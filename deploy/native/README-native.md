# Deployment native (systemd) — SINF One Gate (sinf-auth)

Pengganti deployment Docker (stack Portainer) dengan service systemd di host
`75.75.75.200`. Dipakai karena beberapa hal di Docker selalu bermasalah
(`host.docker.internal`, hairpin NAT, `network_mode: host`, publish port,
dan image `latest` yang berubah diam-diam).

## Arsitektur

```
internet ──cloudflared──► host .200
                           ├── nginx  0.0.0.0:3009  (FE statis + proxy /api)
                           │     └── backend 0.0.0.0:8001  (FastAPI/uvicorn)
                           │            └── WOL agent 0.0.0.0:9100
                           └── (port 80/443 tetap milik Coolify/Traefik)
```

Ketiganya **terekspos ke LAN** (`0.0.0.0`) supaya bisa diakses langsung dari
mesin lab / browser host lain:

| Service | LAN | Loopback |
|---|---|---|
| FE (nginx) | `75.75.75.200:3009` | ✓ |
| Backend | `75.75.75.200:8001` | ✓ |
| WOL agent | `75.75.75.200:9100` | ✓ |

Backend **wajib** listen di `0.0.0.0:8001` karena origin tunnel
`api.sinflab.my.id` diarahkan ke `http://75.75.75.200:8001` (IP LAN host) —
kalau backend cuma bind `127.0.0.1`, tunnel membalas **502**.

Proteksi yang tersisa di port yang terbuka:
- WOL agent: semua endpoint wajib header `X-WOL-Token` (401 tanpa token).
- Backend: `/api/*` butuh token bearer (Keycloak), jadi 401 tanpa login.
- FE: hanya file statis, tidak ada data sensitif.

## Service

| Unit | Listen | Fungsi |
|---|---|---|
| `sinf-auth-wol-agent.service` | `0.0.0.0:9100` | broadcast magic packet + remote shutdown (Windows/Linux/Proxmox) |
| `sinf-auth-backend.service` | `0.0.0.0:8001` | API FastAPI |
| `sinf-auth-frontend.service` | `0.0.0.0:3009` | nginx statis `frontend/dist` + proxy `/api` → 8001 |

Semua unit punya hardening yang sama: `NoNewPrivileges`, `ProtectSystem=strict`,
`ProtectHome=read-only`, `PrivateDevices`, `SystemCallFilter=@system-service`,
`RestrictAddressFamilies`, plus `Restart=on-failure` + `StartLimitBurst=5`
(jadi restart otomatis tanpa restart-storm).

## Pemasangan

```bash
cd /home/sinf10/deploy/prod/sinf-auth
sudo bash deploy/native/setup-native.sh
```

Yang dilakukan skrip:

1. Membuat `/etc/sinf-auth/backend.env` (0600 root) — **disalin apa adanya**
   dari `backend/.env` (jadi `APP_ENV=development`, `DEBUG`, DB, Keycloak, dll
   tetap sama seperti sekarang), hanya 3 baris yang ditimpa:
   `HOST=127.0.0.1`, `PORT=8001`, `WOL_AGENT_URL=http://127.0.0.1:9100`.
2. Membuat `/etc/sinf-auth/wol-agent.env` (0600 root) berisi `WOL_AGENT_TOKEN`
   yang **sama** dengan di backend (kalau tidak sama, agent menolak dengan 401).
3. Memasang 3 unit ke `/etc/systemd/system/` + `systemctl enable --now`.
4. Mengecek `/health` (backend), `/health` (agent), `/healthz` (frontend).

## Cutover (pindah trafik)

1. **Stop proses lama** yang masih memegang port:

   ```bash
   # uvicorn manual di terminal (port 8001)
   pkill -f "uvicorn app.main:app"
   # WOL agent manual (port 9100)
   pkill -f "app.modules.wol.agent:app"
   systemctl restart sinf-auth-wol-agent sinf-auth-backend
   ```

2. **API publik** tidak perlu perubahan — tunnel `api.sinflab.my.id` sudah
   mengarah ke `127.0.0.1:8001` di host ini.

3. **FE publik** masih diserve stack `.73` (nginx container, port 3009).
   Untuk pindah ke host ini, ubah origin public hostname di Cloudflare
   (`sinflab.my.id`) dari `http://75.75.75.73:3009` → **`http://127.0.0.1:3009`**
   (cloudflared jalan di host yang sama, jadi loopback cukup dan FE tetap
   tidak terekspos ke LAN).

4. Verifikasi:

   ```bash
   curl -fsS http://127.0.0.1:8001/health
   curl -fsS http://127.0.0.1:9100/health
   curl -fsS http://127.0.0.1:3009/healthz
   curl -fsS https://api.sinflab.my.id/health
   curl -fsS https://sinflab.my.id/ | head -5
   ```

## Rebuild FE

```bash
cd frontend
npm ci && npm run build
printf 'window.__SINF_CONFIG__ = {\n  apiPrefix: "/api",\n  apiOrigin: "",\n};\n' > dist/runtime-config.js
sudo systemctl restart sinf-auth-frontend
```

## Rollback

```bash
sudo bash deploy/native/setup-native.sh --rollback
```

Unit dilepas dan dimatikan. Stack Docker di `.73` tidak disentuh, jadi
publik bisa dialihkan balik ke sana lewat Cloudflare.

## Catatan khusus host ini

- Binary `nginx` milik **BT Panel** (`/www/server/nginx`), bukan paket distro:
  - butuh `lua_package_path "/www/server/nginx/lib/lua/?.lua;;"` di blok `http`,
    kalau tidak worker gagal start (`failed to load the 'resty.core' module`);
  - `mime.types` tidak ada di `/etc/nginx` → disalin ke `deploy/native/nginx/`;
  - harus `daemon off;` supaya nginx tetap di foreground (systemd `Type=exec`).
- `StartLimitIntervalSec` / `StartLimitBurst` harus di seksi `[Unit]`,
  bukan `[Service]` (systemd mengabaikannya kalau salah tempat).
- Unit backend memakai `--host ${HOST} --port ${PORT}` supaya ikut nilai dari
  `/etc/sinf-auth/backend.env` (bukan hardcode).

## Catatan keamanan

- `WOL_CREDENTIALS_KEY` **tidak boleh diganti** selama ada password shutdown
  tersimpan di DB — kalau berubah, password lama tidak bisa didekripsi dan
  harus diketik ulang per device.
- `WOL_CREDENTIALS_KEY` pernah ikut ter-commit di `c53be37` → idealnya di-rotasi
  (setelah semua password shutdown diketik ulang).
- Ketiga service listen di `0.0.0.0` → terjangkau dari LAN `75.75.75.0/24`.
  Agent diamankan token `X-WOL-Token`, backend diamankan Keycloak (401).
  Kalau host ini masuk jaringan lebih luas, tambahkan aturan firewall
  (iptables/ufw) untuk 8001/3009/9100.
- `WOL_AGENT_BIND` bisa diubah jadi `127.0.0.1` di `backend/.env` kalau agent
  tidak perlu diakses dari luar host (installer membacanya dari sana).
- Otorisasi shutdown tetap hanya untuk role SysAdmin (`require_sysadmin`).
- Yang tersisa untuk dipoles: `APP_ENV=production` + `DEBUG=False` (mengubah
  cookie auth jadi `secure=True`), rotasi secret Keycloak/SMTP, dan
  firewall default-deny (host ini masih dipakai Coolify, jadi firewall global
  belum dipasang).
