# Panduan Deploy SINF One Gate Auth Node dengan Docker

Dokumen ini menjelaskan cara menjalankan **SINF One Gate Auth Node** (backend
FastAPI + frontend Vite/React) menggunakan Docker / Docker Compose, lengkap
dengan konfigurasi env, port, dan konektivitas antar-service.

> Target pembaca: developer / operator yang sudah familiar dengan Docker.
> Perintah di bawah ini diasumsikan dijalankan dari root repository
> (`/data/project/sinf-auth`).

---

## 1. Arsitektur Singkat

```
┌──────────┐   HTTP   ┌──────────────────────────────────┐
│  Browser │ ───────▶ │ host:3008 → frontend (nginx:80)  │
└──────────┘          │   ├─ /             → SPA statis │
                      │   └─ /api/*        ──┐          │
                      └────────────────────────┼──────────┘
                                               │
                                               ▼
                                ┌──────────────────────────────────┐
                                │ backend:8001 (uvicorn, internal) │
                                │  ├─ Postgres remote 75.75.75.200 │
                                │  ├─ Keycloak remote (HTTPS)      │
                                │  └─ Keycloak Authz (UMA 2.0)     │
                                └──────────────────────────────────┘
```

Ada **dua deployment** yang hidup bersamaan di host berbeda:

| Deployment | FE (host) | BE (host) | Dijangkau lewat |
|---|---|---|---|
| Aktif di 75.75.75.200 (systemd uvicorn + PM2 vite) | **3008** | **8001** | tunnel Cloudflare |
| Stack produksi Portainer (host lain) | **3009** | **8002** | compose `portainer.env` |

Keduanya hanya dijangkau dari luar lewat tunnel Cloudflare — termination
ada di sisi Cloudflare, jadi tidak perlu IP publik di host.

### Pemetaan port

| Service   | Container port | Host port | Publish? | Keterangan                                 |
|-----------|---------------:|----------:|:--------:|--------------------------------------------|
| frontend  | 80 (nginx)     | 3008 / 3009 | ✅     | Publish ke host; FE publik lewat tunnel |
| backend   | 8001 (uvicorn) | 8001 / 8002 | ✅     | Publish ke host; API lewat tunnel |
| sinf-gate | 8090 (uvicorn) | 8090      | ✅       | Proxy Remote Gateway (gw.sinflab.my.id) |
| postgres  | 5432           | —         | ❌       | DB **remote** (tidak di-bundle di compose)   |
| keycloak  | 8080/8443      | —         | ❌       | Keycloak **remote** (sso.sinflab.my.id)     |

> Repo ini tidak menjalankan Postgres / Keycloak di dalam compose.
> Semua diasumsikan sudah jalan di host remote yang reachable dari
> container BE. Lihat `.env` → `DATABASE_URL`, `KEYCLOAK_URL`.

---

## 2. Struktur File yang Ditambahkan

```
.
├── backend/
│   ├── Dockerfile              # Multi-stage: deps → runtime (python:3.12-slim)
│   ├── .dockerignore           # Exclude venv, .env, __pycache__, dll.
│   └── .env                    # Env BE (JANGAN commit ke git)
├── frontend/
│   ├── Dockerfile              # Multi-stage: node build → nginx serve
│   ├── nginx.conf.template     # SPA serve + reverse-proxy /api (template envsubst)
│   ├── .dockerignore           # Exclude node_modules, dist, .env
│   └── .env.production         # (tetap; hanya referensi)
├── docker-compose.yml          # Production / staging orchestration
├── docker-compose.dev.yml      # Overlay untuk development (hot-reload)
├── .env.example                # Template env (placeholder, aman di-commit)
└── DEPLOY.md                   # Dokumen ini
```

---

## 3. Prasyarat

1. **Docker Engine ≥ 24** + **Docker Compose v2** (plugin `docker compose`,
   bukan `docker-compose` legacy).
2. **Akses jaringan** dari host/container ke:
   - Postgres remote `75.75.75.200:5789` (atau host DB sesuai `.env`).
   - Keycloak `https://sso.sinflab.my.id` (atau realm lain).
3. **File `.env` BE** sudah diisi (lihat [§5](#5-konfigurasi-environment)).

Cek cepat:

```bash
docker --version           # minimal Docker 24
docker compose version     # v2.x
docker network ls          # pastikan driver bridge aktif
```

---

## 4. Quick Start

```bash
# 1. Clone repo & masuk ke direktori
cd /data/project/sinf-auth

# 2. Pastikan backend/.env sudah ada & lengkap (lihat §5)
test -f backend/.env && echo "OK" || cp .env.example backend/.env

# 3. Build image
docker compose build

# 4. Jalankan di background
docker compose up -d

# 5. Cek log
docker compose logs -f --tail=100

# 6. Verifikasi kesehatan
curl -fsS http://localhost:3008/healthz      # nginx healthz (FE)
curl -fsS http://localhost:3008/             # SPA index.html
docker compose exec backend curl -fsS http://127.0.0.1:8001/health
```

Akses aplikasi:
- **Frontend**: <http://localhost:3008>
- **API**: <http://localhost:3008/api/auth/...> (via reverse-proxy nginx FE).
  Endpoint health backend ada di root `/health` (bukan `/api/health`) — diakses langsung ke backend.

> **Catatan**: pada stack produksi BE memang di-publish ke host
> (`BE_PORT`, default 8002) karena `api.sinflab.my.id` diakses lewat tunnel
> Cloudflare. Pada deployment systemd/PM2 port yang dipakai 8001.

### Mode development (hot-reload)

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```

Perbedaan utama mode dev:
- Backend pakai `uvicorn --reload`; mount source sebagai read-only ke
  `/app/app`, `/app/alembic`, `/app/policies`.
- Frontend pakai `npm run dev` (Vite HMR), bukan nginx serving bundle.
- Backend port `8001` di-publish ke host untuk akses langsung (Swagger,
  curl).
- `DEBUG=True` di backend.

---

## 5. Konfigurasi Environment

### 5.1 Backend (`backend/.env`)

Backend membaca env dari file ini via `pydantic-settings` (lihat
`backend/app/core/config.py`). Salin `.env.example` ke `backend/.env` lalu
sesuaikan:

```ini
VITE_APP_NAME="SINF One Gate Auth Node"
DEBUG=False

# Keycloak
KEYCLOAK_URL=https://sso.sinflab.my.id
KEYCLOAK_REALM=SINF-UINSA
KEYCLOAK_CLIENT_ID=sinf-web-client
KEYCLOAK_CLIENT_SECRET=…   # sensitif; jangan commit
KEYCLOAK_ADMIN_CLIENT_ID=sinf-web-admin
KEYCLOAK_ADMIN_CLIENT_SECRET=…  # sensitif

# Postgres (host remote, port 5789)
DATABASE_URL=postgresql+asyncpg://USER:PASS@75.75.75.200:5789/sinfauthdev
DATABASE_URL_SYNC=postgresql://USER:PASS@75.75.75.200:5789/sinfauthdev

# CORS — WAJIB memuat origin FE
CORS_ORIGINS=http://localhost:3008,http://75.75.75.50:3008,https://notes.4212.my.id

# SMTP
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=…   # sensitif
SMTP_PASS=…   # sensitif
SMTP_SECURE=False
SMTP_FROM_NAME="One App API"
SMTP_FROM_EMAIL=noreply@sinflab.my.id
SMTP_REPLY_TO_NAME="One App API"
SMTP_MAIL_TEST_TO=test@sinflab.my.id

# Remote Gateway — kredensial gateway terenkripsi (Fernet) + broker sesi
GATEWAY_SECRET_KEY=…            # Fernet key base64 32 byte; WAJIB di production
GATEWAY_SERVICE_TOKEN=…         # shared secret dengan service proxy "SINF Gate"
GATEWAY_SESSION_TTL_MINUTES=15
GATEWAY_PROXY_BASE_URL=https://gw.sinflab.my.id
```

> ⚠️ **Remote Gateway di production**: `GATEWAY_SECRET_KEY` wajib diisi.
> Kalau kosong saat `APP_ENV=production`, backend **gagal start** dengan
> pesan jelas — kunci hilang berarti seluruh secret gateway lama tidak
> bisa didekripsi. Backup nilai ini di tempat yang aman: tanpa kunci,
> data kredensial tidak dapat dipulihkan.

**Override saat compose up**: beberapa nilai di-override di
`docker-compose.yml` bagian `environment:` (lihat file). Yang aman di-
override dari compose: `DEBUG`, `CORS_ORIGINS`. Yang **tidak** boleh di-
override: `DATABASE_URL*` (butuh host DB sesuai topologi).

> ⚠️ **Rahasia**: `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_ADMIN_CLIENT_SECRET`,
> `SMTP_PASS`, dan password di `DATABASE_URL` adalah **data sensitif**.
> Untuk produksi, lebih baik pindahkan ke **Docker secrets** atau
> **vault** (HashiCorp Vault, AWS Secrets Manager, dll.). Repo ini
> memakai `env_file` agar setup lokal tetap sederhana — cukup pastikan
> `backend/.env` masuk `.gitignore` (cek dengan `git status`).

### 5.2 Frontend

Frontend dilayani nginx yang mem-proxy prefix API ke backend. Prefix itu
mengikuti env `API_PREFIX` (§6.1.3) — **WAJIB diisi** dan nilainya harus
sama dengan `API_PREFIX` di backend.

Semua env FE di-bake saat build (`VITE_SINF_AUTH_API_URL` kosong =
same-origin, `VITE_SINF_AUTH_API_PREFIX=/api`), jadi browser request ke
`{hostname}{API_PREFIX}/*` dan nginx FE yang forward ke backend.

> **Jangan isi `VITE_SINF_AUTH_API_URL` dengan prefix yang sama.**
> Kalau origin di-set `/api` dan prefix `/api`, hasilnya `/api/api` →
> request 404 (route backend tidak ada). `buildBaseUrl()` di
> `frontend/src/api/config.ts` sudah bisa meredam prefix dobel, tapi
> lebih baik origin dikosongkan.

Jika ingin build FE dengan URL absolut (mis. FE & BE beda hostname di
public DNS), override saat build:

```bash
docker build \
  --build-arg VITE_SINF_AUTH_API_URL=https://api.example.com \
  --build-arg VITE_SINF_AUTH_API_PREFIX=/api \
  -f frontend/Dockerfile frontend -t sinf-auth-frontend:latest
```

> **Prefix tidak perlu rebuild.** Container FE menulis ulang
> `/usr/share/nginx/html/runtime-config.js` dari env `API_PREFIX` tiap
> start (`frontend/docker-entrypoint.d/25-runtime-config.sh`). Jadi
> mengubah `API_PREFIX` di env cukup restart stack — image yang sama bisa
> dipakai untuk prefix berbeda.

Pastikan `CORS_ORIGINS` di BE memuat origin FE dan backend reachable dari
browser user.

---

## 6. Konektivitas & Networking

### 6.1 Frontend ↔ Backend

- FE (nginx) mendengarkan di container port `FE_CONTAINER_PORT`, dipublish ke
  host port `FE_PORT` (**3009** untuk stack produksi; **3008** untuk
  deployment systemd/PM2).
- BE mendengarkan di container port `BACKEND_PORT`, dipublish ke host port
  `BE_PORT` (**8002** untuk stack produksi; **8001** untuk deployment
  systemd/PM2).
- FE & BE berada di docker network `sinf-net` (bridge). Service name
  `backend` adalah hostname internal yang dipakai nginx untuk
  `proxy_pass http://backend:${BACKEND_PORT};`.
- Browser user request ke `http://host:3008/api/...` → nginx cocok dengan
  `location /api/`, proxy ke `http://backend:8001/...` (perhatikan
  trailing slash — tanpa itu nginx akan rewrite path).

> **Semua port berasal dari env file — compose tidak punya default port lagi.**
> Kalau env file lupa diisi, compose menolak dengan pesan jelas
> (`BE_PORT wajib diisi`), bukan diam-diam bind port yang salah.
> Kalau `BACKEND_PORT` diubah, nilai yang sama otomatis dipakai oleh nginx
> (lewat env `BACKEND_PORT` di container frontend) karena
> `frontend/nginx.conf.template` di-render oleh `envsubst` saat container
> start.

### 6.1.1 Variabel port

Nama variabelnya **sama di semua environment** — yang membedakan hanya env
file yang dipakai. Ini yang dipakai `docker-compose.yml` (produksi) dan
`docker-compose.dev.yml` (dev, sebagai overlay).

| Variabel          | Nilai prod | Arti                                              |
|-------------------|-----------|---------------------------------------------------|
| `BE_PORT`         | 8002      | port backend publish ke host                     |
| `BACKEND_PORT`    | 8001      | port backend di dalam container                  |
| `FE_PORT`         | 3009      | port frontend publish ke host                    |
| `FE_CONTAINER_PORT` | 80      | port nginx di dalam container                    |

Nilai per environment:

| Environment | Env file                    | BE_PORT | FE_PORT | BACKEND_PORT | FE_CONTAINER_PORT |
|-------------|-----------------------------|---------|---------|--------------|-------------------|
| Produksi    | `.env` (root)               | 8002    | 3009    | 8001         | 80                |
| Dev         | `backend/.env.development`  | 8001    | 3008    | 8001         | 80                |
| Staging     | `backend/.env.staging`      | —       | 3009    | 8002         | 80                |

Staging punya variabel sendiri karena backend-nya jalan di container port
8002 (bukan 8001) supaya bisa side-by-side dengan produksi:

| Variabel             | Nilai | Arti                                        |
|----------------------|-------|---------------------------------------------|
| `BACKEND_PORT_STAGING` | 8002 | port backend di dalam container (staging) |
| `FE_PORT_STAGING`    | 3009  | port frontend publish ke host (staging)     |

Untuk environment lain, pilih env file saat memanggil compose:

```bash
docker compose --env-file backend/.env.development \
  -f docker-compose.yml -f docker-compose.dev.yml up -d
```

> `docker-compose.dev.yml` memakai `!override` pada `ports`. Tanpa itu compose
> **menyambung** list `ports` dari file base, sehingga BE ter-publish di dua
> port sekaligus (port prod **dan** port dev) dan bentrok dengan container
> produksi di host yang sama.

### 6.1.2 Variabel port SINF Gate

| Variabel          | Nilai | Arti                                          |
|-------------------|-------|-----------------------------------------------|
| `LISTEN_PORT`     | 8090  | port proxy utama (host network)               |
| `RDP_WORKER_PORT` | 8091  | port worker RDP (loopback host)               |
| `BACKEND_URL`     | —     | base URL backend (host + port publish-nya)    |

### 6.1.3 Prefix route API (`API_PREFIX`)

| Variabel    | Nilai prod | Arti                                          |
|-------------|-----------|-----------------------------------------------|
| `API_PREFIX` | `/api`    | base path semua endpoint backend             |

> **WAJIB diisi, tanpa default.** Kalau env file lupa, compose menolak
> (`API_PREFIX wajib diisi`) dan backend refuse to boot
> (`Value error, API_PREFIX wajib diisi, mis. /api atau /api/v1`).

Prefix ini dipakai oleh **empat** pihak — semuanya harus sama persis:

|_party_ | Dipakai untuk | Diatur di |
|---------|---------------|-----------|
| Backend | route FastAPI (`include_router(prefix=...)`) | `backend/app/core/config.py` |
| Nginx FE | `location ${API_PREFIX}/` → proxy ke backend | `frontend/nginx.conf.template` |
| Frontend | baseURL axios | `frontend/src/api/config.ts` (runtime config) |
| SINF Gate | path tukar token (`/gateways/internal/session-*`) | `app/exchange.py` |

### 6.1.4 Mengganti prefix ke `/api/v1`

Nilai `/api` → `/api/v1` cukup dengan mengubah **satu** variabel env:

```bash
# .env (root) atau portainer.env
API_PREFIX=/api/v1
```

Lalu restart stack. Yang **tidak boleh** lupa:

1. **`SSO_REDIRECT_URI`** — harus ikut prefix baru, dan harus sama dengan
   redirect URI yang terdaftar di Keycloak client:
   ```
   SSO_REDIRECT_URI=https://api.sinflab.my.id/api/v1/auth/sso/callback
   ```
2. **Stack SINF Gate** — env `API_PREFIX` di stack gate disamakan, kalau
   tidak tukar token akan 404.

> Router modul tidak lagi punya prefix hardcode. Semua route pakai
> `f"{API_PREFIX}/..."`, jadi `/api` dan `/api/v1` menghasilkan jumlah path
> yang sama persis (96 path).

## 6.2 Backend ↔ layanan remote

| Dari container BE | Tujuan                  | Env var                  |
|-------------------|-------------------------|--------------------------|
| Postgres          | `75.75.75.200:5789`     | `DATABASE_URL`, `_SYNC`  |
| Keycloak          | `sso.sinflab.my.id:443` | `KEYCLOAK_URL`           |

Container BE langsung keluar ke internet/Intranet (default behavior docker
bridge). Tidak ada NAT service tambahan. Pastikan **firewall host** tidak
memblokir container → remote:

```bash
docker compose exec backend sh -c 'curl -fsS https://sso.sinflab.my.id | head -c 64'
docker compose exec backend sh -c 'nc -zv 75.75.75.200 5789'
docker compose exec backend sh -c 'curl -fsS http://75.75.75.50:8181/health'
```

### 6.3 CORS

BE tetap melakukan CORS check via middleware FastAPI (lihat
`backend/app/main.py:18-24`). Origin FE harus muncul di `CORS_ORIGINS`,
dipisah koma. Karena FE reverse-proxy `/api/*` ke BE dari hostname yang
sama (mis. `http://localhost:3008`), browser mengirim `Origin:
http://localhost:3008` — pastikan nilai itu ada di `CORS_ORIGINS`.

### 6.4 Catatan IP (login history)

Endpoint `/api/auth/login` menulis `X-Forwarded-For` ke tabel
`login_history` (lihat `backend/app/modules/auth/router.py`). Pastikan:
- Nginx FE mengirim `X-Forwarded-For` dan `X-Real-IP` (sudah dikonfig di
  `frontend/nginx.conf.template`).
- Uvicorn jalan dengan `--proxy-headers` (sudah ada di `CMD` Dockerfile).
- Kalau ada reverse proxy tambahan di depan (Cloudflare, nginx TLS, dll.),
  pastikan `X-Forwarded-For` berisi IP asli user, bukan IP proxy.

---

## 7. Migrasi Database

Alembic sudah ter-include di image (lihat `requirements.txt`). Jalankan
upgrade manual:

```bash
# Naik ke revisi terbaru
docker compose exec backend alembic upgrade head

# Cek status
docker compose exec backend alembic current

# Generate revisi baru (opsional; tidak dijalankan di container prod)
docker compose exec backend alembic revision --autogenerate -m "..."
```

Database ada di remote (lihat `DATABASE_URL_SYNC`); tidak perlu port-
forwarding tambahan.

### 7.1 Migrasi Remote Gateway (revisi `b2c4d6e8f0a1`)

Membuat 3 tabel baru: `gateways`, `gateway_shares`, `gateway_audit_log`.

```bash
# 1. Pastikan env GATEWAY_* sudah ter-set sebelum backend start
#    (lihat §5.1) — key kosong = backend refuse to boot di production
docker compose up -d backend

# 2. Terapkan migrasi
docker compose exec backend alembic upgrade head

# 3. Verifikasi
docker compose exec backend alembic current
# →  b2c4d6e8f0a1 (head)
```

> Tabel `gateway_audit_log` sengaja memakai `ON DELETE SET NULL` pada
> `gateway_id` dan `actor_id`: jejak audit tetap hidup walau gateway atau
> user dihapus. `gateways.owner_id` memakai `CASCADE` — hapus user = hapus
> gateway miliknya.

### 7.2 Service proxy "SINF Gate" (sudah ada: `../sinf-gate`)

Tombol "Buka Sesi" membuka URL `{GATEWAY_PROXY_BASE_URL}/session/{token}`.
Service proxy terpisah (`/home/sinf10/deploy/prod/sinf-gate`) sudah
mengimplementasikan kontrak itu:

1. Menerima token sesi (JWT HS256, TTL 15 menit, claim `cv` =
   `credential_version`).
2. Tukar token → secret lewat `POST /api/gateways/internal/session-exchange`
   dengan header `X-Service-Token: $GATEWAY_SERVICE_TOKEN`. **Hanya service
   proxy** yang boleh memanggil endpoint ini; endpoint mengembalikan secret
   plaintext hanya kepada pemanggil yang lolos.
3. Menolak token dengan `cv` yang sudah tidak cocok (kredensial di-reset /
   dirotasi) — ditangani backend.
4. Membuka shell SSH ke target (adapter `asyncssh`) dan menyalakan web
   terminal (xterm.js) lewat WebSocket.
5. Membuka sesi RDP ke target lewat worker terpisah (noVNC di browser).

```bash
cd /home/sinf10/deploy/prod/sinf-gate
docker compose up -d --build
curl -fsS http://127.0.0.1:8090/healthz   # proxy
curl -fsS http://127.0.0.1:8091/healthz   # worker RDP
```

Env (`sinf-gate/.env`):

| Variabel | Nilai | Keterangan |
|---|---|---|
| `BACKEND_URL` | `http://127.0.0.1:8001` | backend SINF One Gate |
| `GATEWAY_SERVICE_TOKEN` | sama dengan backend | shared secret tukar-token |
| `RDP_WORKER_TOKEN` | acak, sendiri | shared secret proxy ↔ worker RDP |
| `RDP_WORKER_URL` | `http://127.0.0.1:8091` | worker RDP |
| `RDP_WORKER_PORT` | `8091` | port worker RDP |

> **Penting — jaringan**: service `sinf-gate` (proxy) jalan dengan
> `network_mode: host`. Dari container dengan jaringan bridge, IP host
> sendiri (75.75.75.200) di-drop firewall, sehingga proxy tidak bisa
> menjangkau backend maupun tunnel menjangkau proxy. Dengan host network:
> backend dijangkau via `127.0.0.1:8001`, dan tunnel (yang juga bridge) bisa
> menjangkau `75.75.75.200:8090`.
>
> Service `sinf-gate-rdp` (worker RDP) justru **harus** di jaringan bridge:
> koneksi ke port RDP target dari namespace host menggantung di tahap
> negosiasi X.224 (TCP connect berhasil, server tidak menjawab), sedangkan
> dari bridge lancar. Jadi `xfreerdp3` hidup di bridge, proxy tetap di host
> network. Keduanya bicara lewat loopback (`127.0.0.1:8091`) dengan header
> `X-Worker-Token`.

Adapter per tipe gateway: saat ini **SSH** dan **RDP**. Tipe lain (db,
compute, containers, storage, tunnel) dijawab proxy dengan pesan
"adapter belum tersedia" — menambahkannya berarti menulis adapter baru di
`sinf-gate/app/`.

> **Cache aset statis**: halaman sesi disajikan dengan
> `Cache-Control: no-store` dan URL aset diberi `?v=<hash isi file>`. Tanpa
> itu Cloudflare menahan CSS versi lama beberapa jam dan tampilan sesi jadi
> berantakan (ikon tanpa ukuran, panel meleset) walau HTML-nya sudah baru.

---

## 8. Health Check & Observability

- **`GET /health`** (backend, port 8001): cek DB + Keycloak. Return 503
  kalau ada yang tidak reachable. Dipakai docker `healthcheck` di compose.
- **`GET /healthz`** (frontend nginx): static response "ok". Dipakai
  docker `healthcheck` FE.
- Log driver: `json-file` dengan rotasi 10 MB × 3 file. Untuk inspeksi:

  ```bash
  docker compose logs --tail=200 backend
  docker compose logs --tail=200 frontend
  ```

---

## 9. Operasi Harian

| Aksi                          | Perintah                                                                  |
|-------------------------------|---------------------------------------------------------------------------|
| Start                         | `docker compose up -d`                                                    |
| Stop                          | `docker compose down`                                                     |
| Stop + hapus volume           | `docker compose down -v` (JANGAN di prod)                                 |
| Rebuild satu service          | `docker compose build backend` atau `frontend`                            |
| Restart setelah config change | `docker compose up -d --force-recreate --build <service>`                 |
| Tail logs                     | `docker compose logs -f --tail=100`                                       |
| Eksekusi di dalam container   | `docker compose exec backend sh`                                          |
| Lihat resource usage          | `docker compose top` atau `docker stats`                                  |
| Akses shell BE                | `docker compose exec backend bash`                                        |

### Rolling deploy sederhana

```bash
git pull
docker compose build --pull         # pull base image terbaru
docker compose up -d --no-deps --build backend   # recreate BE saja
docker compose up -d --no-deps --build frontend  # recreate FE
docker compose run --rm backend alembic upgrade head  # migrasi DB
```

`--no-deps` mencegah compose memberhentikan service dependen. Frontend
& backend sama-sama jalan tanpa downtime singkat (BE butuh beberapa detik
untuk boot).

---

## 10. Troubleshooting

| Gejala                                              | Penyebab umum                                                                              | Solusi                                                                                       |
|-----------------------------------------------------|---------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------|
| FE loading terus, tidak ada UI                      | BE tidak start atau `healthcheck` gagal                                                     | `docker compose logs backend`; cek `KEYCLOAK_URL`, `DATABASE_URL`                             |
| `curl http://localhost:8001/health` 502               | Nginx BE upstream (`http://backend:8001`) tidak reachable                                   | `docker compose ps`; pastikan `backend` running & di network `sinf-net`                       |
| Login gagal: `401 invalid_client`                   | `KEYCLOAK_CLIENT_SECRET` salah                                                              | Reset secret di Keycloak realm → update `backend/.env` → recreate container                   |
| CORS error di console: "blocked by CORS policy"     | Origin FE tidak ada di `CORS_ORIGINS` BE                                                     | Tambah origin FE ke `CORS_ORIGINS` di `backend/.env`, lalu `docker compose up -d --force-recreate --no-deps --build backend` |
| Login_history IP selalu `127.0.0.1`                  | `--proxy-headers` tidak aktif / nginx tidak kirim `X-Forwarded-For`                         | Dockerfile sudah pakai `--proxy-headers`; nginx.conf sudah set header. Cek tidak ada proxy tambahan yang strip header. |
| `npm run build` gagal di dalam container            | `VITE_SINF_AUTH_API_URL` / `VITE_SINF_AUTH_API_PREFIX` salah                                | Build ulang dengan `--build-arg` yang benar (lihat §5.2)                                      |
| Image rebuild lambat                                | Cache invalidation                                                                           | Cek apakah `requirements.txt` / `package.json` berubah; `docker builder prune` kalau perlu    |
| Port 3008 sudah dipakai                             | Service lain di host                                                                         | Ubah mapping di `docker-compose.yml`: `"8088:80"` dll.                                        |

### Debug cepat

```bash
# Cek DNS internal (hostname backend harus resolve dari container FE)
docker compose exec frontend nslookup backend

# Cek env var yang sampai ke container
docker compose exec backend env | grep -E '(KEYCLOAK|DATABASE|CORS)_'

# Cek apakah BE reachable dari FE
docker compose exec frontend wget -qO- http://backend:8001/health
```

---

## 11. Production Hardening (checklist)

- [ ] Ganti `env_file` dengan **Docker secrets** atau **Vault** untuk
      `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_ADMIN_CLIENT_SECRET`, `SMTP_PASS`,
      password di `DATABASE_URL`.
- [ ] Pasang reverse proxy TLS (Caddy / nginx / Traefik) di depan
      `frontend:3008`. Issuance cert Let's Encrypt otomatis (contoh konfig
      Traefik di luar cakupan dokumen ini).
- [ ] Set `DEBUG=False` di `.env` BE (default compose sudah override).
- [ ] Aktifkan **rate limiting** & **WAF rules** di reverse proxy TLS.
- [ ] Set `CORS_ORIGINS` hanya origin FE produksi, **jangan** `*` atau
      localhost.
- [ ] Monitor container (`docker stats`, Prometheus + cAdvisor, atau
      vendor cloud).
- [ ] Backup Postgres rutin (`pg_dump` cron ke object storage).
- [ ] Image tag immutable: ganti `latest` dengan git SHA di `image:`
      untuk rollback deterministik.

---

## 12. Referensi Cepat

```bash
# Production
docker compose up -d --build

# Development
docker compose -f docker-compose.yml -f docker-compose.dev.yml up

# Stop semua
docker compose down

# Tail logs
docker compose logs -f

# Rebuild & restart satu service
docker compose up -d --force-recreate --build backend
docker compose up -d --force-recreate --build frontend

# Migrasi DB
docker compose exec backend alembic upgrade head

# Cek health
curl -fsS http://localhost:3008/healthz
docker compose exec backend curl -fsS http://127.0.0.1:8001/health
```

Jika ada perubahan environment atau topologi, update dokumen ini.

---

## 13. CI/CD (GitHub Actions)

Repo punya dua workflow di `.github/workflows/`:

| Workflow | Trigger | Isi |
|---|---|---|
| `ci.yml` | PR & push ke `dev`/`main` | Validasi: import backend, `npm run lint` (non-blocking), `npm run build`, `docker compose config` untuk semua file compose |
| `build.yml` | push ke `dev`/`main` + manual | Build image backend & frontend lalu push ke GitHub Container Registry |
| `release.yml` | push ke `main` + manual | Rakit paket deploy untuk Portainer → GitHub Release + artifact |

Image disimpan di `ghcr.io/researchlaboratory-sinf-fst-uinsa/sinf-auth-{backend,frontend}`:

- `dev` — branch `dev`
- `latest` — branch `main`
- `sha-<commit>` — tag immutable per commit (paling aman untuk deploy)

### 13.1 Repo SINF-GATE

Repo proxy Remote Gateway terpisah: `ResearchLaboratory-SINF-FST-UINSA/SINF-GATE`.
Punya workflow sendiri (`.github/workflows/build.yml`) yang build image
`ghcr.io/researchlaboratory-sinf-fst-uinsa/sinf-gate` dengan tag yang sama
(`dev` / `latest` / `sha-<commit>`).

Compose untuk Portainer ada di repo itu: `docker-compose.portainer.yml`
(versi `docker-compose.yml` di repo yang sama tetap dipakai untuk build lokal).

### 13.2 Paket deploy (release.yml)

`release.yml` merakit satu zip berisi semuanya:

```
sinf-deploy-<sha>.zip
├── docker-compose.yml            # stack sinf-auth
├── docker-compose.gate.yml       # stack SINF Gate
├── portainer.env.example         # template env stack sinf-auth
├── portainer.gate.env.example    # template env stack SINF Gate
└── README-deploy.md              # langkah deploy di Portainer
```

Tersedia sebagai **artifact** workflow (unduh di halaman run) dan sebagai
**asset GitHub Release** `deploy-<sha>`. Compose gate diambil dari repo
SINF-GATE branch `main` (bisa diganti lewat input `gate_ref`).

Format paket: **compose saja** — image ditarik dari GHCR, tidak ada image
di-bundle di dalam zip. Advantage: paket kecil, dan rollback cukup ganti
`IMAGE_TAG` di stack Portainer tanpa upload ulang file.

Deploy **dilakukan manual** — file `docker-compose.yml` sengaja dibuat tanpa
`env_file:` sehingga bisa dipakai dua tempat:

**a) Lewat Portainer (UI)**

1. Registry → add `ghcr.io` (user + PAT scope `read:packages`) → paket ini private.
2. Stacks → Add stack → upload `docker-compose.yml`.
3. Environment variables → tempel isi `portainer.env` (satu baris `KEY=VALUE`).
4. Deploy. Jangan jalankan stack CLI (`./scripts/deploy.sh`) bersamaan dengan
   stack Portainer — keduanya bind port 3009/8002 dan akan bentrok.

**b) Lewat CLI di server**

```bash
cd /home/sinf10/deploy/prod/sinf-auth
export GHCR_TOKEN=<PAT read:packages>
./scripts/deploy.sh sha-<commit>    # skrip: pull → migrasi → up → health check
```

Manual per langkah:

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u labsifst --password-stdin
set -a; . backend/.env.production; . backend/.env; . .env; set +a   # env → shell
export IMAGE_TAG=sha-<commit>
docker compose -f docker-compose.yml pull
docker compose -f docker-compose.yml run --rm backend alembic upgrade head
docker compose -f docker-compose.yml up -d
curl -fsS http://127.0.0.1:3009/healthz
curl -fsS http://127.0.0.1:8002/health   # health backend ada di root /health
```

Rollback: jalankan perintah yang sama dengan `IMAGE_TAG` commit sebelumnya.

Variabel yang **wajib** diisi (compose menolak deploy dengan pesan jelas):
`DATABASE_URL`, `DATABASE_URL_SYNC`, `KEYCLOAK_CLIENT_SECRET`,
`KEYCLOAK_ADMIN_CLIENT_SECRET`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`.

Paket GHCR **private** → butuh PAT dari GitHub
(`Settings → Developer settings → Personal access tokens`) dengan scope `read:packages`.

Konfigurasi GitHub yang dipakai workflow:

- **Variable** `IMAGE_NAMESPACE` = `researchlaboratory-sinf-fst-uinsa` (namespace GHCR).
  Ganti nilainya kalau image mau disimpan di user/namespace lain.

Port produksi diambil dari `.env` di root project: `FE_PORT=3009`, `BE_PORT=8002`.
Stack produksi memakai container `sinf-auth-backend-prod` / `sinf-auth-frontend-prod`
dan network `sinf-net-prod`, terpisah dari compose dev/staging.

> Environment systemd `sinf-auth-backend` / `sinf-auth-frontend` (port 8001/3008) dipakai
> untuk environment demo/dev dan **tidak** disentuh oleh stack produksi.


