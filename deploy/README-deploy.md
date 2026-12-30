# Deploy SINF One Gate di Portainer

Paket ini berisi **dua stack** yang dideploy terpisah, karena topologinya berbeda:

| File | Stack | Isi | Port host |
|---|---|---|---|
| `docker-compose.yml` | sinf-auth | backend (FastAPI) + frontend (nginx) | 3009 (FE), 8002 (BE) |
| `docker-compose.gate.yml` | sinf-gate | proxy utama + worker RDP | 8090 (proxy), 8091 (worker, loopback) |

> `sinf-gate` memakai `network_mode: host` untuk proxy — dia harus jalan di host
> yang serve `gw.sinflab.my.id` (75.75.75.200). Kalau stack auth dan stack gate
> di-deploy di host berbeda, jangan pakai port yang sama.

---

## 1. Registrasi GHCR (sekali saja)

1. **Registry → Add registry → GitHub Container Registry**
2. Username: akun GitHub pemilik paket (mis. `labsifst`).
3. Password: **Personal Access Token** dengan scope `read:packages`.
   PAT dibuat di GitHub → Settings → Developer settings → Personal access tokens.
4. Simpan registry tersebut — Portainer butuh kredensial ini untuk menarik
   image private dari `ghcr.io`.

> Kalau paket GHCR di organization dibuat **public**, langkah ini bisa dilewati.

---

## 2. Stack sinf-auth

1. **Stacks → Add stack → Add stack via GitOps**? Tidak — pakai **Upload compose file**.
2. Upload `docker-compose.yml`.
3. **Environment variables** → tempel isi `portainer.env.example`, lalu ganti
   semua `__ISIKAN__` dengan nilai asli (lihat tabel di bawah).
4. **Deploy**.

### Nilai environment yang wajib diisi

Semua port juga wajib diisi — compose tidak punya default port lagi, jadi kalau
salah satu lupa, deploy ditolak dengan pesan jelas (`BE_PORT wajib diisi`).

| Variabel | Nilai | Sumber |
|---|---|---|
| `BE_PORT` | 8002 | port backend publish ke host |
| `BACKEND_PORT` | 8001 | port backend di dalam container |
| `FE_PORT` | 3009 | port frontend publish ke host |
| `FE_CONTAINER_PORT` | 80 | port nginx di dalam container |
| `API_PREFIX` | /api | prefix route API backend (bisa `/api/v1`) |
| `DATABASE_URL`, `DATABASE_URL_SYNC` | — | Postgres produksi (`postgresql+asyncpg://...`) |
| `KEYCLOAK_CLIENT_SECRET` | — | Keycloak realm SINF-UINSA, client `sinf-web-client` |
| `KEYCLOAK_ADMIN_CLIENT_SECRET` | — | Keycloak, client `sinf-web-admin` |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL` | — | Akun SMTP |
| `GATEWAY_SECRET_KEY` | — | Fernet key (`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`) |

`KEYCLOAK_URL`, `KEYCLOAK_REALM`, `CORS_ORIGINS`, `SSO_REDIRECT_URI`,
`FRONTEND_BASE_URL`, `GATEWAY_PROXY_BASE_URL` punya default yang sudah benar
untuk produksi — biarkan kalau tidak berubah.

> **`API_PREFIX` dipakai empat pihak sekaligus** — backend (route FastAPI),
> nginx FE (location proxy), frontend (baseURL axios), dan stack SINF Gate
> (path tukar token). Semuanya harus sama persis, kalau tidak request-nya
> 404. Kalau diubah ke `/api/v1`, `SSO_REDIRECT_URI` harus ikut jadi
> `https://api.sinflab.my.id/api/v1/auth/sso/callback` **dan** di-update juga
> di Keycloak client.

### Migrasi database

Stack baru = database kosong → wajib migrasi sekali:

```bash
docker compose -f docker-compose.yml run --rm backend alembic upgrade head
```

Lewat Portainer: **Stacks → stack sinf-auth → ⋮ → Exec** (atau Console) →
jalankan `alembic upgrade head`.

### Cek health

```bash
curl -fsS http://127.0.0.1:3009/healthz   # frontend nginx
curl -fsS http://127.0.0.1:8002/health    # backend (root /health)
```

---

## 3. Stack SINF Gate

1. **Stacks → Add stack → Upload compose file** → `docker-compose.gate.yml`.
2. **Environment variables** → tempel isi `portainer.gate.env.example`, ganti:
   - `GATEWAY_SERVICE_TOKEN` → **harus identik** dengan `GATEWAY_SERVICE_TOKEN`
     di stack sinf-auth. Kalau berbeda, tukar token ditolak (401/403).
   - `RDP_WORKER_TOKEN` → token bebas, tapi harus sama di dua service
     (proxy dan worker) — compose sudah menunjuk variabel yang sama.
   - `API_PREFIX` → **harus identik** dengan `API_PREFIX` di stack sinf-auth.
     Gate memanggil backend di `{API_PREFIX}/gateways/internal/session-*`;
     kalau berbeda, tukar token akan 404.
   - `BACKEND_URL` → **pakai `http://127.0.0.1:8002` kalau kedua stack di
     host yang sama.** Service `sinf-gate` jalan dengan `network_mode: host`,
     jadi akses ke IP publik host sendiri masuk ke hairpin NAT yang diblokir
     (timeout). Kalau backend ada di host lain, pakai IP host tersebut.
3. **Deploy**.

> **Jangan upload `docker-compose.yml` (yang lokal) ke stack gate.** File itu
> punya `build:` sehingga Portainer mencoba build image dan gagal dengan
> `compose build operation failed: listing workers for Build`. Pakai
> `docker-compose.gate.yml` dari paket ini — image ditarik dari GHCR.

### Cek health

```bash
curl -fsS http://127.0.0.1:8090/healthz
```

---

## 4. Menjalankan dua stack ini

Proxy gate memanggil backend untuk tukar token sesi. Kalau backendnya belum
siap, sesi gateway akan gagal dengan error tukar-token — normal saat rollout.

Urutan yang aman: **sinf-auth dulu, cek health, baru sinf-gate.**

---

## 5. Rollback

Tag image dikunci lewat env `IMAGE_TAG` di masing-masing stack:

- `latest` → build terbaru branch `main`
- `dev` → build branch `dev`
- `sha-<commit>` → tag immutable per commit (**paling aman untuk rollback**)

Cara rollback: di UI stack → **Edit stack** → ubah `IMAGE_TAG` ke commit lama →
**Update the stack**. Tidak perlu upload ulang compose, dan image lama masih
ada di GHCR karena tag `sha-*` tidak pernah dihapus.

---

## 6. Catatan image

| Image | Dipakai oleh |
|---|---|
| `ghcr.io/<ns>/sinf-auth-backend` | stack sinf-auth |
| `ghcr.io/<ns>/sinf-auth-frontend` | stack sinf-auth |
| `ghcr.io/<ns>/sinf-gate` | stack SINF Gate (proxy + worker RDP) |

`<ns>` = `IMAGE_NAMESPACE`, default `researchlaboratory-sinf-fst-uinsa`.
Build-nya terjadi di GitHub Actions — server tidak pernah `docker build`.
