# Modul Service Form — App Deployment

Dokumen ini merangkum implementasi modul `service_form` (App Deployment)
mengikuti PRD `catatan/prd-app-deployment-final.md` v1.0.

## Gambaran umum

Modul ini menambah alur *"service form"* pada SINF Gate: mahasiswa
mengajukan proyek aplikasi, sistem menyiapkan resource (repo, database,
bucket, port, subdomain), admin menyetujui dan mengeksekusi deploy, lalu
aplikasi dipantau lewat health check per service.

Dua tahap pengajuan:

| Tahap | Isi | Status masuk | Status keluar |
|---|---|---|---|
| 1 — Inisiasi | Identitas, informasi dasar, repository, database/storage | `draft` | `pending_approval` |
| 2 — Deploy | Spesifikasi teknis, subdomain, env, kredensial demo | `repo_ready` | `ready_to_deploy` |

## Struktur backend

```
backend/app/modules/deployments/
├── models.py         # 11 tabel: project, member, service, env, env version,
│                     # run, approval, extension, port allocation, audit log,
│                     # course code
├── naming.py         # Penamaan repo / db / bucket / s3 user
├── integrations.py   # Adapter GitHub, Portainer, Cloudflare, Docker secret
├── config.py         # Konfigurasi runtime (settings, secret terenkripsi)
├── provisioning.py   # Pembuatan user+database PostgreSQL & bucket S3
├── silo.py          # Klien API console Silo (user IAM + policy)
├── vm.py             # Deploy ke VM via SSH (asyncssh)
├── permissions.py    # Pemeriksaan peran pemohon / admin / auditor
├── service.py        # State machine, alokasi port, health check, notifikasi
├── schemas.py        # Skema Pydantic (payload & response)
├── router.py         # /api/deployments
├── admin_router.py   # /api/admin/deployments
└── seed_data.py      # 76 master kode mata kuliah
```

### Tabel

- `course_codes` — master kode MK (code, name, short_code).
- `deployment_projects` — satu baris = satu proyek aplikasi.
- `deployment_members` — anggota kelompok (ketua otomatis = pemohon).
- `deployment_services` — service di dalam satu proyek (frontend/backend/worker).
- `deployment_env_vars` — environment variable (public & private).
- `deployment_env_versions` — riwayat perubahan env.
- `deployment_runs` — catatan setiap eksekusi deploy.
- `deployment_approvals` — jejak persetujuan tiap tahap.
- `deployment_extensions` — permintaan perpanjangan masa aktif.
- `port_allocations` — alokasi port host (20000–49151).
- `deployment_audit_logs` — jejak audit append-only.

### Migrasi

- `20261227-120000_d3e4f5a6b7c8_add_deployment_module.py` (revision
  `d3e4f5a6b7c8`) — membuat 11 tabel.
- `20261227-130000_e4f5a6b7c8d9_seed_course_codes.py` (revision
  `e4f5a6b7c8d9`) — mengisi 76 master kode MK. `INSERT ... ON CONFLICT
  (code) DO NOTHING`, jadi aman dijalankan ulang.

- `20261227-140000_f5a6b7c8d9e0_add_project_db_credentials.py` (revision
  `f5a6b7c8d9e0`) — menambah kolom `db_host`, `db_port`, dan `db_password`
  (ciphertext) ke `deployment_projects`.

Semuanya dijalankan otomatis oleh `scripts/deploy.sh` lewat
`alembic upgrade head`.

### Master kode mata kuliah

Seed 76 kode MK sudah tersedia di `seed_data.py`. Untuk menambah atau
memperbarui kode, jalankan CLI idempotent:

```bash
cd backend
./venv/bin/python -m app.scripts.seed_course_codes
```

Alternatifnya admin bisa mengimpor CSV lewat panel admin
(`POST /api/admin/deployments/course-codes/import`) dengan header:

```csv
code,name,short_code
SIF121101,Algoritma dan Struktur Data 1,IF2301
```

`short_code` dipakai untuk nama repo karena kode penuh `SIF121101` tidak
bisa dipetakan deterministik ke kode kuliah `IF2301`.

## Endpoint

### Pemohon / anggota

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/deployments` | Daftar proyek (admin melihat semua) |
| GET | `/api/deployments/meta` | Label & opsi form |
| GET | `/api/deployments/course-codes` | Master kode MK |
| GET | `/api/deployments/repo-name-preview` | Pratinjau nama repo |
| POST | `/api/deployments` | Buat draft tahap 1 |
| PUT | `/api/deployments/{id}` | Ubah tahap 1 |
| POST | `/api/deployments/{id}/submit` | Ajukan tahap 1 |
| DELETE | `/api/deployments/{id}` | Hapus proyek milik sendiri (hanya draft/ditolak) |
| POST | `/api/deployments/{id}/approve` | Setujui |
| POST | `/api/deployments/{id}/reject` | Tolak (wajib ada alasan) |
| PUT | `/api/deployments/{id}/stage2` | Simpan tahap 2 |
| POST | `/api/deployments/{id}/stage2/submit` | Ajukan deploy |
| GET/PUT/DELETE | `/api/deployments/{id}/env[/{key}]` | Environment variable |
| GET | `/api/deployments/{id}/env/versions` | Riwayat versi env |
| POST/DELETE | `/api/deployments/{id}/members[/{user_id}]` | Anggota kelompok |
| GET/POST | `/api/deployments/{id}/extensions` | Perpanjangan masa aktif |
| POST | `/api/deployments/extensions/{id}/decide` | Putuskan perpanjangan |
| GET | `/api/deployments/{id}/credentials` | Kredensial service proyek (database & object storage) |
| PUT | `/api/deployments/{id}/credentials` | Rotasi kredensial proyek |
| GET | `/api/deployments/{id}/health` | Health check per service |
| GET | `/api/deployments/{id}/audit` | Jejak audit |
| GET | `/api/deployments/{id}/approvals` | Riwayat persetujuan |

### Admin

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/admin/deployments/integrations` | Status konfigurasi integrasi |
| POST | `/api/admin/deployments/{id}/deploy` | Eksekusi deploy |
| POST | `/api/admin/deployments/{id}/suspend` | Hentikan container |
| POST | `/api/admin/deployments/{id}/archive` | Arsipkan & lepas port |
| POST | `/api/admin/deployments/{id}/always-active` | Tandai always-active |
| GET | `/api/admin/deployments/course-codes` | Master kode MK |
| POST | `/api/admin/deployments/course-codes/import` | Impor CSV kode MK |
| GET | `/api/admin/deployments/config` | Konfigurasi runtime deployment (tanpa nilai secret) |
| PUT | `/api/admin/deployments/config` | Simpan konfigurasi runtime deployment |
| POST | `/api/admin/deployments/{id}/provision` | Buat ulang repo + database + bucket |
| POST | `/api/admin/deployments/{id}/sync-app` | Sinkronkan proyek ke daftar aplikasi portal (Admin Configuration) |
| DELETE | `/api/admin/deployments/{id}` | Hapus proyek (khusus admin) |

## Aplikasi portal (Admin Configuration)

Aplikasi hasil deployment muncul di **Admin Configuration** dengan badge
sumber, supaya bisa dibedakan dari aplikasi yang didaftarkan manual:

| Badge | Arti | Kolom `source` |
|---|---|---|
| 🚀 Deployment | Dibuat oleh modul App Deployment | `deployment` |
| Manual | Didaftarkan manual oleh admin | `manual` |

Kolom yang disamakan dua arah:

| Kolom | Sumber nilai |
|---|---|
| Nama & slug | Nama aplikasi dari proyek deployment |
| URL aplikasi | `custom_domain` → `https://<custom_domain>`; jika tidak, `https://<subdomain>.sinflab.my.id` |
| URL ikon | `deployment_projects.icon_url` (input form tahap 2) |
| Host lokal | `deployment_projects.host` (target VM) atau `host` yang diisi manual |
| Port lokal | `deployment_projects.host_port` atau `port` yang diisi manual |
| Subdomain | `deployment_projects.subdomain` — dipakai record Cloudflare Tunnel |
| Peran yang diizinkan | Role dari `user_roles` untuk pemohon + anggota kelompok aktif |

Kolom baru di tabel `external_applications`: `source`,
`deployment_project_id`, `host`, `port`, `subdomain`, `tunnel_status`,
`cloudflare_record_id`.

Sinkronisasi otomatis terjadi saat proyek **di-deploy** (aplikasi dibuat
aktif), **disuspend**, dan **diarsipkan** (aplikasi dinonaktifkan). Proyek
lama bisa disinkronkan ulang lewat tombol **Sinkronkan ke aplikasi** di
panel admin deployment atau endpoint `POST /api/admin/deployments/{id}/sync-app`.

### Tunnel untuk aplikasi manual

Aplikasi manual bisa diisi **host lokal**, **port lokal**, dan **subdomain**
pada form Edit. Endpoint `PUT /api/admin/apps/{id}` memindahkan record DNS
saat subdomain berubah (hapus record lama → buat record CNAME baru ke
`slug.tunnel`) dan menurunkan `health_url` dari `host:port` bila kosong.
Endpoint `POST /api/admin/apps/{id}/tunnel` menyegarkan record DNS.

## Menghapus proyek

| Pelaku | Boleh menghapus | Keterangan |
|---|---|---|
| Admin | Semua proyek kecuali yang sedang berjalan (`deployed`/`deploying`) | Aplikasi aktif harus diarsipkan lebih dulu |
| Pemohon / ketua kelompok | Hanya proyek `draft` atau `rejected` | Pengajuan yang sudah masuk perlu diarsipkan atau ditolak admin |

Yang ikut terhapus: baris proyek beserta anggota, pembimbing, env var,
persetujuan, audit, dan baris aplikasinya di portal (`external_applications`).
Selain itu record DNS Cloudflare dihapus, alokasi port dilepas, dan berkas
secret dibersihkan.

**Tidak dihapus:** repo GitHub, database aplikasi, dan bucket — resource itu
dipakai tim dan masih bisa dipakai lagi.

## Penamaan repo

Format nama repo: `[kategori]-[kodemk]-[nama_aplikasi]-[skema]-[tahun]`

Setiap bagian memakai kapital di awal kata:

- Kategori: `Tugas`, `Penelitian`, `Praktikum`, `Mandiri`
- Kode MK: `IF2301`
- Nama aplikasi: `Inventaris Lab` → `Inventaris-Lab`
- Skema: `Team` (kelompok) atau `Individual`

Contoh: `Tugas-IF2301-Inventaris-Lab-Team-2026`

Resource turunanannya (stack Docker/Portainer, database, bucket, user S3,
label tunnel) memakai bentuk huruf kecil dari nama repo
(`tugas-if2301-inventaris-lab-team-2026`) karena aturan platformnya
meny huruf kecil.

## Penyelesaian anggota & dosen pembimbing

Tidak ada endpoint pencarian user umum untuk non-admin, jadi anggota kelompok
dan dosen pembimbing diisi dengan **username akun SINF Gate**, lalu
di-resolve server-side ke user id:

- `member_usernames: string[]` → dicocokkan dengan `users.username`.
  Username yang tidak ditemukan dilewati (salah ketik tidak boleh membuat
  seluruh pengajuan gagal).
- `supervisor_usernames: string[]` → daftar dosen pembimbing (boleh lebih dari
  satu). Kalau ada username yang tidak ditemukan, pengajuan **ditolak** dengan
  pesan jelas, karena dosen pembimbing wajib ada untuk Tugas Mata Kuliah.
  `supervisor_username` (tunggal) masih diterima untuk kompatibilitas.
- Penyimpanan: tabel `deployment_project_supervisors` (relasi banyak-ke-satu),
  sementara `deployment_projects.supervisor_id` tetap menjadi pembimbing utama
  (approver tahap 1).

### Pencarian user (combobox)

`GET /api/deployments/users/search?q=&role=` mencari user (username, nama,
email) dan memfilter berdasarkan role. Dipakai form tahap 1 untuk memilih kode
MK, anggota kelompok, dan dosen pembimbing lewat combobox searchable —
bukan input teks bebas.

## Alur persetujuan tahap 1

Persetujuan akhir **selalu milik admin** — repo, database, dan bucket baru
dibuat setelah admin menyetujui. Baris persetujuan tiap proyek (tabel
`deployment_approvals`, kolom `approver_type`):

| Kategori | Baris approval | Alur |
|---|---|---|
| Tugas Mata Kuliah | `supervisor` (wajib) + `admin` | Dosen pembimbing menyetujui → admin menyetujui → provisioning |
| Penelitian | `supervisor` (opsional) + `admin` | Ada dosen: dosen → admin. Tidak ada dosen: admin saja |
| Praktikum | `supervisor` (opsional) + `admin` | Sama seperti Penelitian |
| Mandiri | `supervisor` (opsional) + `admin` | Sama seperti Penelitian |

- Dosen pembimbing hanya bisa menyetujui barisnya sendiri; baris `admin`
  tetap menunggu (tidak bisa dilewati).
- Admin boleh menyetujui seluruh baris tahap 1 sekaligus (dosen pembimbing
  boleh dilewati) — persetujuan admin adalah yang terakhir dan memicu
  provisioning.
- Setelah dosen pembimbing menyetujui, admin diberi tahu lewat email
  (`notify_admins`) supaya pengajuan tidak menggantung.

## Alur persetujuan di UI

| Status | Siapa menyetujui | Di halaman mana |
|---|---|---|
| `pending_approval` | Dosen pembimbing proyek (atau role Dosen), lalu admin | Halaman pembimbing (`/forms/app-deployment`) dan admin (`/admin/deployments`) |
| `ready_to_deploy` | Admin saja | Admin (`/admin/deployments`) |

Tombol Setujui/Tolak **tidak** muncul di halaman pemohon — pemohon hanya
melihat status "Menunggu persetujuan dosen pembimbing". Dosen pembimbing
melihat proyek yang di supervise di daftar miliknya (backend menyertakan
proyek-proyek tersebut pada `GET /api/deployments`).

## Persetujuan cepat (provisioning di latar belakang)

Membuat repo GitHub + database + bucket butuh 10–20 detik. Supaya tombol
Setujui tidak terasa lambat:

1. `POST /api/deployments/{id}/approve` langsung mencatat keputusan approval
   dan mengubah status proyek menjadi `provisioning`, lalu **langsung
   membalas** (< 1 detik).
2. Pembuatan resource berjalan sebagai background task
   (`provision_in_background` di `service.py`) memakai session DB sendiri.
3. Kalau provisioning gagal, status proyek dikembalikan ke
   `pending_approval` dan alasannya dicatat di audit log — admin bisa
   mengulang lewat tombol "Provision ulang".

Frontend menampilkan status `Menyiapkan Resource` dan melakukan polling
setiap 5 detik sampai status berubah.

### Pemulihan proyek macet

Provisioning berjalan sebagai background task di proses web. Agar proyek
tidak menggantung selamanya di status "Menyiapkan Resource":

- Task dibatasi waktu 10 menit (`PROVISIONING_TIMEOUT_SECONDS`). Lewat
  batas → proyek dikembalikan ke status `pending_approval` beserta audit
  `provision_failed`.
- Kegagalan task dikembalikan ke antrean persetujuan memakai **sesi DB
  baru** — sesi lama bisa saja sudah rusak sehingga tidak bisa menulis.
- Relasi proyek (`members`, `supervisors`, `services`, `env_vars`) dimuat
  otomatis (`lazy="selectin"`), jadi tidak ada lazy load yang gagal di
  dalam coroutine async.
- Admin bisa menjalankan ulang provisioning lewat tombol **Provision ulang**
  di panel admin — proyek berstatus `provisioning` otomatis dikembalikan
  ke antrean persetujuan lalu diprovisioning ulang.

## Provisioning resource (Repo Ready)

PRD bagian 7: setelah tahap 1 disetujui, sistem membuat **repo, database,
dan bucket**. Urutan: repo → database → bucket.

| Resource | Yang dibuat | Sumber kredensial |
|---|---|---|
| Repo GitHub | Repo privat `labsifst/<nama-repo>` (atau fork) | `DEPLOY_GITHUB_TOKEN` |
| Database | Role + database `db-[nama-repo]` di server database | `deploy.db.admin_url` |
| Bucket | Bucket `bucket-[nama-repo]` + user IAM `s3-[nama-repo]` di Silo | `S3_*` + console Silo |

Catatan penting:

- **GitHub**: pemohon otomatis diundang sebagai collaborator repo (hak
  `push`) memakai `github_username` yang diisi di tahap 1. Undangan GitHub
  harus diterima pemohon sebelum bisa push.
- `labsifst` adalah akun **user**, bukan organisasi. Endpoint
  pembuatan repo dipilih otomatis: `/user/repos` kalau owner sama dengan
  login pemilik token, `/orgs/{org}/repos` kalau owner organisasi.
  (Dulu selalu pakai endpoint org → GitHub membalas 404 dan repo tidak
  pernah dibuat.)
- **Database**: user baru dibuat dengan hak hanya pada database miliknya
  sendiri. Password di-generate dan disimpan terenkripsi Fernet di
  `deployment_projects.db_password`; provisioning ulang memakai password
  yang sudah tersimpan supaya aplikasi yang sudah jalan tidak terputus.
- **Object storage**: bucket dibuat memakai kredensial admin lab, lalu
  dibuatkan **user IAM khusus proyek** (`s3-[nama-repo]`) beserta policy
  yang hanya mengizinkan akses ke bucket proyek tersebut. Kredensial user
  itu yang dipakai aplikasi, jadi aplikasi tidak bisa menyentuh bucket
  proyek lain. Management user lewat API console Silo (`/api/v1/...`), bukan
  API admin MinIO — API MinIO ditolak server dengan
  `XMinioAdminVersionMismatch` pada mode single.
- **Idempoten**: repo/bucket yang sudah ada dipakai apa adanya, dan
  provisioning yang gagal bisa diulang dari Admin UI
  (`POST /api/admin/deployments/{id}/provision`).
- Kegagalan salah satu resource menghentikan provisioning — proyek tidak
  naik ke status *Repo Ready* kalau repo/database/bucket belum siap.

Env aplikasi yang disuntikkan otomatis dari hasil provisioning:
`DB_HOST`, `DB_PORT`, `DB_NAME`/`DB_DATABASE`, `DB_USER`/`DB_USERNAME`,
`DB_PASSWORD` (rahasia), `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, plus
`DATABASE_URL` yang dirakit dari kredensial database proyek.

## Kredensial service & isolasi akses

Anggota proyek (pemohon, ketua, anggota) bisa melihat kredensial service
miliknya sendiri lewat kartu **Kredensial service** di halaman detail
proyek. Endpoint di bawah memakai session auth Keycloak yang sudah ada,
jadi kredensial hanya bisa dibaca anggota proyek & SysAdmin (pembimbing
tidak ikut melihat).

| Method | Endpoint | Fungsi |
|---|---|---|
| GET | `/api/deployments/{id}/credentials` | Lihat kredensial database & object storage proyek |
| PUT | `/api/deployments/{id}/credentials` | Putar (rotasi) password database & secret key object storage |

Isi response:

```json
{
  "database": {
    "host": "75.75.75.53",
    "port": 3001,
    "name": "db-[nama-repo]",
    "user": "db-[nama-repo]",
    "password": "...",
    "url": "postgresql://db-[nama-repo]:...@75.75.75.53:3001/db-[nama-repo]"
  },
  "storage": {
    "endpoint": "https://s3.sinflab.my.id",
    "region": "us-east-1",
    "bucket": "bucket-[nama-repo]",
    "access_key": "s3-[nama-repo]",
    "secret_key": "..."
  }
}
```

Password database dan secret key object storage disimpan terenkripsi
Fernet di `deployment_projects` (`db_password`, `s3_secret_key`) dan hanya
didekripsi saat dikirim ke anggota proyek.

### Isolasi antar proyek

| Layanan | Mekanisme |
|---|---|
| Database | `CONNECT` dicabut dari `PUBLIC` untuk **semua** database di cluster, lalu diberikan hanya ke role pemilik masing-masing. Di dalam database proyek, hak schema `public` juga diambil dari `PUBLIC`. User proyek A ditolak saat connect ke database proyek B (`InsufficientPrivilege`). |
| Object storage | User IAM per proyek + policy `s3:*` yang hanya menunjuk bucket proyek tersebut. Bucket lain `AccessDenied`. |

Role & policy dibuat idempoten: provisioning ulang memakai kredensial yang
sudah tersimpan, hanya diganti kalau tidak valid lagi.

### Rotasi kredensial

Tombol **Putarkan password database** / **Buat ulang secret key** di UI
menjalankan rotasi di server aslinya (ALTER ROLE untuk database,
penggantian secret user Silo untuk object storage), lalu menyimpan nilai
baru terenkripsi. Rotasi tercatat di audit log (`rotate_db_password`,
`rotate_storage_key`).

### Environment console Silo

```bash
SILO_CONSOLE_URL=https://silo.sinflab.my.id
SILO_CONSOLE_ACCESS_KEY=sinfgate
SILO_CONSOLE_SECRET_KEY=...
```

Kredensial di atas adalah user console Silo dengan hak `iamAdmin` — dipakai
backend hanya untuk membuat user IAM & policy per proyek.

## Integrasi eksternal — mode simulasi

Empat integrasi eksternal dipakai: GitHub, Portainer, Cloudflare DNS, dan
penulisan Docker secret. Semuanya **fallback ke mode simulasi** bila
konfigurasi belum tersedia:

| Integrasi | Perilaku tanpa konfigurasi |
|---|---|
| GitHub | Tidak membuat repo sungguhan; `external_id` diisi dengan slug simulasi dan pesan "simulasi" |
| Portainer | Tidak membuat stack sungguhan; port tetap dialokasikan di DB |
| Cloudflare | Tidak membuat record DNS sungguhan |
| Docker Secrets | Tidak menulis file secret; env private tetap dienkripsi di DB |

Konfigurasi (backend `app/core/config.py`, blok "Modul Service Form"):

```env
DEPLOY_PORT_RANGE_START=20000
DEPLOY_PORT_RANGE_END=49151
DEPLOY_SUBDOMAIN_DOMAIN=sinflab.my.id
DEPLOY_EXTENSION_MAX_DAYS=14
DEPLOY_GITHUB_ORG=labsifst
DEPLOY_GITHUB_TOKEN=
DEPLOY_PORTAINER_URL=
DEPLOY_PORTAINER_TOKEN=
DEPLOY_CLOUDFLARE_ZONE_ID=
DEPLOY_CLOUDFLARE_TOKEN=
DEPLOY_DOCKER_SECRET_DIR=/opt/sinf-secrets

# Object storage (dipakai provisioning bucket per proyek)
S3_ENDPOINT_URL=https://s3.sinflab.my.id
S3_ACCESS_KEY=
S3_SECRET_KEY=
S3_REGION=us-east-1
```

Status tiap integrasi bisa dicek dari panel admin atau
`GET /api/admin/deployments/integrations`.

## Penyimpanan secret aplikasi

Env private **tidak pernah dikirim apa adanya ke browser** — nilainya
disimpan di DB terenkripsi (Fernet, master key `GATEWAY_SECRET_KEY`) dan
hanya didekripsi di backend saat deploy.

Ada dua cara pengiriman secret, dipilih admin lewat
`deploy.secret_delivery`:

| Mode | Cara kerja | Catatan |
|---|---|---|
| `env` (default) | Nilai didekripsi di backend lalu dikirim sebagai `environment` stack | Praktik yang sudah dipakai stack mahasiswa; nilai tersimpan di DB Portainer dalam bentuk plaintext |
| `docker_file` | Nilai ditulis sebagai file di host target (mode `0600`, direktori `0700`) lalu di-mount ke `/run/secrets/<KEY>` lewat blok `secrets:` di compose | Direktori harus ada di host yang menjalankan docker daemon target |

File secret yang key-nya sudah tidak dipakai dihapus saat deploy
berikutnya, dan seluruh file dihapus saat proyek diarsipkan.

Keterbatasan `docker_file`: compose mereferensikan file secret lewat
path di host target, sedangkan backend berjalan di host lain (75.75.75.200)
dan stack Portainer berjalan di 75.75.75.53 / 75.75.75.73. Karena itu
mode `docker_file` hanya benar-benar bekerja kalau backend dan daemon
target berada di host yang sama — atau kalau target-nya VM yang diakses
lewat SSH (lihat section di bawah).

## Konfigurasi deployment (Admin UI)

Seluruh parameter runtime deployment dikelola dari
**Admin → App Deployment → Konfigurasi** dan disimpan di tabel
`settings` (group `deployment`), jadi perubahan langsung berlaku tanpa
restart. Endpoint: `GET`/`PUT /api/admin/deployments/config`.

| Key | Jenis | Keterangan |
|---|---|---|
| `deploy.target` | string | `portainer` (default) atau `vm` |
| `deploy.vm.host` / `.port` / `.username` | string/number | Kredensial VM tujuan deployment |
| `deploy.vm.auth_type` | string | `password` atau `ssh_key` |
| `deploy.vm.password` / `deploy.vm.private_key` | secret | Disimpan terenkripsi Fernet |
| `deploy.db.url` | secret | Connection string database aplikasi (kosong = dari database per proyek) |
| `deploy.db.admin_url` | secret | Connection string admin server database (untuk provisioning user + database per proyek) |
| `deploy.portainer.endpoint_id` | number | Id endpoint Portainer target (13 = 75.75.75.53, 15 = 75.75.75.73) |
| `deploy.secret_delivery` | string | `env` (default) atau `docker_file` |
| `deploy.docker_secret.dir` | string | Direktori file Docker secret di host target |
| `deploy.secret_delivery` | string | `env` (default) atau `docker_file` |

Nilai secret tidak pernah dikembalikan API — respons hanya berisi status
"terisi/tidak". Field secret yang dikosongkan saat disimpan berarti
secret dihapus; field yang tidak dikirim berarti tidak diubah.

### Deploy ke VM (`deploy.target = vm`)

Alur deploy lewat SSH (`app/modules/deployments/vm.py`, asyncssh):

1. Backend connect ke VM dengan kredensial di atas.
2. File `docker-compose.yml` dan `.env` ditulis ke
   `/opt/sinf-apps/<nama-stack>/` (mode `0600`).
3. Secret privat dikirim lewat `.env` (mode `env`) atau ditulis sebagai
   file di direktori secret (mode `docker_file`).
4. `docker compose up -d` dijalankan di VM.

### Deploy ke Portainer (`deploy.target = portainer`)

Stack dibuat lewat Portainer API dengan `endpointId` dari
`deploy.portainer.endpoint_id`. Endpoint kosong/0 **ditolak** — nilai 0
bukan host yang valid, sebelumnya sempat dipakai sebagai default.

### Connection string database

`deploy.db.url` dipakai sebagai env `DATABASE_URL` untuk aplikasi yang
belum punya env `DATABASE_URL` sendiri.

## Health check

Menggunakan service health check yang sudah ada
(`app/modules/users/health_service.py`):

- TCP connect dulu; kalau gagal → **Mati**.
- HTTP GET; `200–399` → **Online**, `4xx/5xx` → **Gangguan**,
  timeout → **Gangguan**.

Agregasi per proyek: backend `down` → proyek `down`; ada service
`degraded`/`down` → proyek `degraded`; semua belum dicek → `unknown`.

Endpoint health milik aplikasi **tidak boleh** memakai auth atau redirect,
dan harus membalas dalam timeout. Standar lengkap untuk mahasiswa ada di
[`docs/health-check-standard.md`](health-check-standard.md).

## Halaman frontend

| Route | Halaman |
|---|---|
| `/forms/app-deployment` | Daftar proyek + filter status |
| `/forms/app-deployment/new` | Form tahap 1 |
| `/forms/app-deployment/:id` | Detail proyek (termasuk kartu kredensial service) |
| `/forms/app-deployment/:id/edit` | Form tahap 1 & tahap 2 (tab) |
| `/admin/deployments` | Panel admin (konfigurasi, antrean deploy, suspend/arsip, impor kode MK) |

Menu sidebar: **App Deployment** (menu utama) dan **App Deployment**
(menu admin).

### Interaksi form

| Field | Komponen |
|---|---|
| Kode MK | Combobox searchable (master kode MK, endpoint `/course-codes`) |
| Dosen pembimbing | Multi-select combobox — pencarian ke server dengan filter role `dosen`, boleh lebih dari satu |
| Anggota kelompok | Multi-select combobox — pencarian ke server (`/users/search`) |
| Target pengguna | Multi-select dengan 17 role SINF + nilai custom |
| Estimasi pengguna aktif | Radio button + slider yang saling sinkron |
| Role akun demo | Combobox 17 role SINF (`useRoles()`) + nilai custom, disimpan di `demo_role` |
| URL ikon | Input URL — kolomnya sama dengan ikon aplikasi portal |
| Hapus proyek | Tombol **Hapus** di detail proyek (admin, atau pemohon saat proyek masih draft/ditolak) dan kartu **Hapus proyek** di panel admin — dengan dialog konfirmasi |
| Environment variables | Toggle **Mode developer**: isi file `.env` mentah (baris `KEY=VALUE`, bagian private setelah penanda `# --- PRIVATE ---`), disinkronkan dua arah dengan daftar env terkelola/private |

Dropdown (combobox & multi-select) dirender lewat portal ke `document.body`
karena card memakai `overflow-hidden` — tanpa portal, daftar pilihan terpotong
oleh card.

## Catatan implementasi

- Semua timestamp disimpan sebagai epoch detik UTC di DB, ditampilkan
  dalam WIB (UTC+7).
- Nilai environment variable privat dienkripsi Fernet dan tidak pernah
  dikembalikan ke klien — hanya kunci dan nomor versi.
- Secret konfigurasi (password VM, private key, connection string DB)
  juga disimpan terenkripsi Fernet di tabel `settings`.
- `DeploymentMember.user` memakai `foreign_keys=[user_id]` karena ada dua
  FK ke tabel `users` (`user_id` dan `added_by`).
- Query yang menyentuh `members`/`services`/`env_vars` wajib
  `selectinload` — lazy load di luar greenlet akan meledak.
