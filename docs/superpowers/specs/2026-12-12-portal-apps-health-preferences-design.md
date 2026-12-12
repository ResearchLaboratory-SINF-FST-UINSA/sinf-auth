# Design: Health Check Aplikasi, Preferensi User, dan Fix "Aplikasi Hilang"

Tanggal: 2026-12-12

## Intent & Why

Dua halaman daftar aplikasi — `PortalAppsPage.tsx` (route `/Portal`) dan `AppsPage.tsx`
(route `/apps`) — punya tiga masalah yang saling terkait:

1. **Status aplikasi tidak pernah terlihat.** Satu-satunya indikator adalah titik hijau
   statis di pojok ikon (`bg-emerald-500`) yang selalu menyala, apa pun kondisi server
   aplikasi. Saat satu aplikasi mati, user tidak punya cara tahu sebelum menekan link
   dan mendapat halaman error. Yang diminta: mengecek domain/IP + port atau path health
   supaya kondisi "error / gangguan / mati" terlihat jelas.

2. **Preferensi user hanya ada setengah jalan.** Kategori buatan sendiri, label, dan
   bookmark (bintang) sudah ada di `localStorage`, tapi:
   - `sortMode` dan `viewMode` tidak pernah dipersist (balik ke default tiap reload),
   - kunci `localStorage` global (`portal_app_favorites`, dst.) sehingga tercampur antar
     akun di browser yang sama,
   - kategori hanya jadi badge — tidak bisa dipakai untuk memfilter daftar.

3. **Aplikasi "hilang" setelah web aktif lama.** Ini bug, bukan kondisi normal:

   - `getPortalApps()` memanggil API dengan `timeout: 1500` (1,5 detik,
     [api.service.ts:557](../../frontend/src/api/endpoints/api.service.ts#L557)). Setelah
     sistem idle, backend/Postgres lambat merespons → request timeout → react-query
     jadi error → `appsQ.data` jadi `undefined` → FE menampilkan empty state
     *"Belum ada aplikasi yang dapat Anda akses"* **tanpa penanda error apa pun**.
     Refresh halaman = request baru, biasanya lolos.
   - Role dibaca dari JWT cookie lewat `readAuthRoles()` dan di-memo dengan dependensi
     `[user?.id]` ([PortalAppsPage.tsx:231](../../frontend/src/pages/PortalAppsPage.tsx#L231)).
     Kalau access token di-refresh di tengah sesi (cookie berubah), role **tidak** dibaca
     ulang, sehingga filter default-deny `filterAppsByUserAccess` bisa membuang semua app.
     Baru setelah refresh halaman (remount) cookie baru terbaca.

Target: halaman daftar aplikasi selalu menampilkan **keadaan sebenarnya** — aplikasi
yang hidup, yang lambat, yang mati, plus daftar yang gagal dimuat dengan alasan yang
jelas — dan setiap user bisa mengatur sendiri kategorinya, bookmark, dan urutannya,
tersimpan di server agar ikut ke device lain. Selain itu, ketika ada aplikasi yang mati
atau gangguan, sistem **mengirim email notifikasi** memakai akun email sistem yang
sudah ada (SMTP), supaya pihak yang bertanggung jawab tahu tanpa perlu membuka portal.

## Goals

- Status real-time per aplikasi: `up` / `degraded` / `down` / `unknown`, lengkap dengan
  latency dan pesan penyebab (mis. "connection refused", "HTTP 503").
- Probe dijalankan dari backend, sehingga bisa menjangkau **IP lokal + port** di jaringan
  internal, bukan hanya domain publik. Tanpa CORS.
- Admin bisa mengonfigurasi target health per aplikasi (URL/port/path health, timeout,
  enable/disable) dari halaman admin aplikasi yang sudah ada.
- Preferensi user tersimpan di server: kategori buatan sendiri (label + warna),
  penugasan app→kategori, bookmark, mode urutan, mode tampilan.
- **Alerting email**: saat status aplikasi berubah menjadi `down` (atau `degraded`),
  sistem mengirim email notifikasi memakai SMTP sistem yang sudah dipakai untuk OTP.
  Email "pemulihan" dikirim saat aplikasi kembali hidup.
- UI daftar aplikasi bisa difilter per kategori.
- Bug "aplikasi hilang" benar-benar diperbaiki: tidak ada lagi state "tidak ada
  aplikasi" yang sebenarnya adalah "request gagal". Selalu ada banner error + tombol
  coba lagi, dan daftar lama tetap terlihat saat refetch.
- Role dibaca ulang otomatis saat token berubah (tanpa perlu refresh halaman).

## Non-goals

- Tidak ada integrasi ke tool eksternal (Slack, Telegram, PagerDuty). Notifikasi hanya
  lewat email.
- Tidak ada grafik uptime historis / SLI report. Health check adalah kondisi saat ini
  (status terakhir per app tetap disimpan satu baris, untuk mendeteksi transisi).
- Modul internal mock di `AVAILABLE_MODULES` (`PortalAppsPage.tsx`) **tidak** diprobe —
  itu placeholder halaman dalam sinf-auth sendiri, bukan URL aplikasi eksternal.
- Tidak ada proxy/SSO przez portal — aplikasi tetap dibuka di tab baru seperti sekarang.
- Tidak ada pengaturan health global (threshold latency "degraded") di level sistem;
  status degraded ditentukan per probe (TCP gagal = down, HTTP non-2xx = degraded).
- Email tidak dikirim setiap kali status berkedip (flicker) — ada cooldown dan aturan
  re-notify.

## Constraints

- Backend: FastAPI + SQLAlchemy 2.0 async + Alembic + `httpx` (sudah terpasang).
  Migrasi DB wajib lewat `docker compose exec backend alembic upgrade head`.
- FE: React 19, TanStack Query v5, Tailwind v4, komponen UI shadcn-style di
  `src/components/ui/`. `localStorage` cookie FE-managed untuk token (lihat
  `src/lib/cookies.ts`).
- Role dihitung dari klaim JWT (`groups` + `realm_access.roles`) karena backend tidak
  punya endpoint "my roles". Backend tetap authoritative; FE hanya defensive filter.
- Target health diisi admin ⇒ tidak ada risiko SSRF dari user biasa.

## Approaches

### A. Health check: probe dari backend (DIPILIH)

Endpoint baru `GET /api/portal/apps/health`. Backend melakukan:
1. TCP connect ke `host:port` hasil parse `app_url` (atau `health_url` override),
2. bila scheme http/https: HTTP GET ke health path dengan `httpx`.

**Trade-off:** perlu kolom baru di `external_applications` + 1 migrasi Alembic, perlu
service probe baru, dan perlu field baru di form admin aplikasi.
**Alasan:** hanya backend yang bisa menjangkau IP lokal/port internal jaringan UINSA,
dan tidak terkena CORS. FE mustahil melakukan ping TCP/ICMP dari browser.

### B. Health check: probe dari browser (DIPILIH TIDAK)

FE `fetch(app_url, { mode: "no-cors" })` dengan timeout pendek.

**Trade-off:** tanpa migrasi DB dan jauh lebih murah, tapi: (a) hanya bisa mengetuk
domain publik yang mengizinkan CORS, (b) tidak bisa menjangkau IP lokal server,
(c) status "up" hanya berarti "TCP + TLS handshake di browser berhasil", tanpa
verifikasi health path, (d) gagal=CORS ambigu antara "app mati" dan "CORS tolak".
**Alasan:** user secara eksplisit menyebut "IP lokal beserta portnya" — opsi ini
tidak mungkin melakukannya.

### C. Preferensi: tabel DB `user_app_preferences` (DIPILIH)

Satu baris per user, kolom JSONB (`categories`, `app_categories`, `favorites`) +
kolom skalar (`sort_mode`, `view_mode`). Endpoint `GET/PUT /api/users/me/app-preferences`.

**Trade-off:** butuh migrasi DB + 2 endpoint + hook react-query; preferensi lama di
`localStorage` perlu migrasi sekali ke server.
**Alasan:** user minta preferensi "milik mereka sendiri" — tersimpan di server berarti
ikut saat ganti browser/device dan tidak hilang saat cache browser dibersihkan.

### D. Preferensi: `localStorage` per-user (DIPILIH TIDAK)

**Trade-off:** nol migrasi, tapi tidak sinkron antar device dan mudah hilang.
**Alasan:** sudah ditolak; user's choice = server.

### E. Komponen UI: satu komponen bersama `AppsExplorer` (DIPILIH)

Kedua halaman saat ini menduplikasi seluruh logika daftar aplikasi (grid/list,
kategori, favorit, sortir) — ~400 baris dobel. Bila health + preferensi baru
ditambahkan di dua tempat, permukaan bug jadi dobel juga.

**Trade-off:** refactor (menghapus kode duplikat) menyentuh kedua file lama.
**Alasan:** dua halaman ini harus menampilkan data yang identik (status, kategori,
urutan). Satu sumber kebenaran lebih murah daripada dua salinan yang harus selalu
selaras.

### F. Pemicu alert: background task di backend (DIPILIH)

Asyncio task yang hidup di dalam proses FastAPI (`lifespan`), looping tiap N menit:
probe semua app aktif → bandingkan dengan status sebelumnya → kirim email saat transisi.

**Trade-off:** alert hanya jalan selama container backend hidup (kalau backend mati,
tidak ada yang bisa kirim email juga — chicken-and-egg); tidak ada lock multi-replica
(beberapa replica backend akan masing-masing mengirim email ⇒ perlu cooldown di DB).
**Alasan:** tidak menambah komponen infrastruktur baru (tidak perlu cron container,
Prometheus, atau service eksternal), memakai SMTP yang sudah ada, dan statusnya
persis sama dengan yang dilihat user di portal.

### G. Pemicu alert: on-demand saat portal dibuka (DIPILIH TIDAK)

Kirim email dari dalam handler `GET /api/portal/apps/health` saat status berubah.

**Trade-off:** jauh lebih sederhana (tanpa loop, tanpa tabel status).
**Alasan:** hanya jalan kalau ada user yang membuka portal — justru saat semua
user justru butuh tahu ada yang mati, tidak ada yang membuka portal. Tidak
memenuhi tujuan alerting.

### H. Pemicu alert: service monitoring eksternal (DIPILIH TIDAK)

Cron/monitoring service (Uptime Kuma, Prometheus blackbox, cron + curl) yang
memprobe URL dan mengirim email sendiri.

**Trade-off:** tidak menyentuh kode sama sekali; tapi harus dipasang & dikelola
di luar repo, tidak tahu tentang kolom `health_url`/`health_path` yang sudah
dikonfigurasi admin di portal, dan duplikasi dengan status yang tampil di UI.
**Alasan:** sudah ada SMTP + admin UI + service probe sendiri di dalam sistem;
menambah satu sistem eksternal hanya menambah Failure Point.

## Design

### Backend

#### 1. Model `external_applications` — kolom health baru

| Kolom | Tipe | Default | Arti |
|---|---|---|---|
| `health_enabled` | BOOLEAN | TRUE | Matikan probe per app (mis. app yang memang sering mati / maintenance terjadwal) |
| `health_url` | VARCHAR(255) NULL | NULL | URL absolut untuk probe, mis. `http://10.0.0.5:8080/health`. Kalau NULL, host/port diturunkan dari `app_url` |
| `health_path` | VARCHAR(255) NULL | `/health` | Path HTTP yang diprobe pada host dari `app_url` |
| `health_timeout_ms` | INTEGER | 5000 | Batas waktu TCP + HTTP per target |

Migrasi Alembic: `down_revision = "b2c4d6e8f0a1"` (head saat ini), add column dengan
server_default supaya aman untuk data lama.

#### 2. Service probe — `app/modules/users/health_service.py`

```
probe_target(url, path, timeout_ms) -> HealthResult
```

- Parse target: `http(s)://host[:port][/path]`, `host:port` (tanpa scheme → default
  http + port 80), IPv4/IPv6, dan `https` → port 443.
- Langkah 1: `asyncio.open_connection(host, port)` dengan timeout → gagal = `down`
  dengan pesan errno (`connection refused`, `no route to host`, `timed out`).
- Langkah 2: kalau scheme http/https → `httpx.AsyncClient(verify=False,
  follow_redirects=True)` GET ke `health_url` atau `{scheme}://{host}:{port}/{path}`.
  2xx/3xx = `up`; 4xx/5xx = `degraded` ("HTTP 503"); error koneksi setelah TCP ok =
  `degraded`.
- `HealthResult`: `{status, latency_ms, http_status, message, target, checked_at}`.
- Semua target diprobe **paralel** dengan `asyncio.Semaphore(10)`; satu target yang
  error tidak boleh menggagalkan response keseluruhan (try/except per target).
- Cache in-memory: `app_id → (result, expires_at)` TTL 30 detik, supaya beberapa user
  membuka portal bersamaan tidak menycalakan probe berulang. `?refresh=1` melewati cache.
- Hasil lama tetap dikembalikan dengan flag `stale: true` bila probe berjalan > TTL
  (mis. timeout total), supaya UI tetap menampilkan sesuatu.

#### 3. Endpoint `GET /api/portal/apps/health`

Query: `?refresh=true` (opsional). Response:

```json
{
  "checked_at": 1734000000,
  "results": [
    { "app_id": "…", "status": "up", "latency_ms": 42, "http_status": 200,
      "message": "OK", "target": "http://10.0.0.5:8080/health", "checked_at": 1734000000 },
    { "app_id": "…", "status": "down", "latency_ms": 5001, "http_status": null,
      "message": "Connection refused", "target": "…", "checked_at": 1734000000 }
  ]
}
```

Hanya app yang boleh diakses caller yang diprobe (filter role yang sama dengan
`/api/portal/apps`), supaya user tidak bisa membaca status app yang tidak diizinkan.

#### 4. Model `user_app_preferences` (BARU)

```
id          UUID PK
user_id     UUID FK users.id ON DELETE CASCADE (unique)
categories     JSONB default []   # [{id, label, color}]
app_categories JSONB default {}   # {app_id: category_id}
favorites      JSONB default []   # [app_id]
sort_mode      VARCHAR(20) default 'default'   # default | name-asc | favorites
view_mode      VARCHAR(10) default 'grid'       # grid | list
updated_at     BIGINT
```

#### 5. Endpoint preferensi

- `GET /api/users/me/app-preferences` → objek preferensi (atau default bila belum ada).
- `PUT /api/users/me/app-preferences` → upsert. Body berisi semua section; bagian yang
  tidak dikirim dibiarkan apa adanya (partial update per section).

#### 6. Admin aplikasi

`AppCreate`/`AppUpdate` di `app/modules/admin/schemas.py` ditambah field health;
`AdminAppPage` + `AppFormDialog` di FE menambah input: checkbox "Aktifkan pemeriksaan
health", input "Health URL (opsional)", input "Health Path", input "Timeout (ms)".

#### 7. Alerting email — `app/modules/users/health_monitor.py`

**Pemicu:** background asyncio task, dimulai di `app/main.py:lifespan` dan
dibatalkan saat shutdown.

```
loop:
  sleep(interval)          # default 5 menit, setting alert.interval_minutes
  probe semua app aktif dengan health_enabled = true   # paralel, semaphore 10
  untuk tiap hasil:
    bandingkan dengan status tersimpan di app_health_states
    tentukan aksi: none | notify_down | notify_recovery | renotify_down
  kirim email sesuai aksi (tidak halt loop kalau SMTP gagal — log error)
```

**Aturan notifikasi** (mencegah flood email):

| Situasi | Aksi |
|---|---|
| Observasi pertama (baseline, mis. setelah restart/deploy) | Simpan status, **tanpa** email |
| `up`/`degraded` → `down` | Kirim email **"Aplikasi Mati"** |
| `up` → `degraded` | Kirim email **"Gangguan"** (bisa dimatikan via `alert.notify_degraded`) |
| `down` → `up`/`degraded` | Kirim email **"Aplikasi Pulih"** (bila `alert.notify_recovery` aktif) |
| Status tetap `down`, sudah > `alert.renotify_hours` (default 6 jam) sejak email terakhir | Kirim ulang pengingat **"Masih Mati"** |
| Perubahan status < cooldown (default 5 menit) sejak email terakhir | Tidak kirim (anti-flicker) |

**Penerima (recipients):**
1. Primary: setting `alert.emails` — daftar email dipisah koma, dikelola admin di
   halaman **Admin → Settings** (group "monitoring"). Contoh: `ops@uinsa.ac.id,ti@uinsa.ac.id`.
2. Fallback: kalau `alert.emails` kosong → pakai email semua user **aktif** yang punya
   role SysAdmin (`SINF_Role_SysAdmin` / `admin` / `sinf-admin`) dan `is_email_verified = true`.
3. Kalau dua-duanya kosong → tidak ada email; monitor tetap jalan dan hanya menulis log.

**Pengiriman:** fungsi baru `send_health_alert_email()` di `app/core/email.py`, memakai
SMTP yang sama dengan OTP (`aiosmtplib`, `get_smtp_*()`), gaya HTML + plain text yang
konsisten dengan email OTP yang sudah ada.

Isi email:

```
Subjek: [SINF] APLIKASI MATI — SIMPATI (10.0.0.5:8080)
        [SINF] APLIKASI PULIH — SIMPATI (10.0.0.5:8080)

Isi (HTML + teks):
  - Nama aplikasi + slug
  - Status lama → status baru
  - Target yang diprobe (host:port + path health)
  - Pesan penyebab (mis. "Connection refused", "HTTP 503")
  - Latency probe terakhir
  - Waktu kejadian (WIB)
  - Jumlah aplikasi lain yang sedang down saat event terjadi
  - Tautan ke portal untuk detail
  - Catatan: email ini otomatis, balas email ini tidak diproses
```

**Model BARU `app_health_states`** (menyimpan status terakhir per app, supaya status
terbacaacross restart dan tidak salah kirim email "pulih" yang tidak pernah ada):

```
id                UUID PK
app_id            UUID FK external_applications.id ON DELETE CASCADE (unique)
status            VARCHAR(20)     # up | degraded | down | unknown
message           TEXT NULL
latency_ms        INTEGER NULL
http_status       INTEGER NULL
target            VARCHAR(255) NULL
last_checked_at   BIGINT
last_changed_at   BIGINT
last_notified_at  BIGINT NULL
notified_status   VARCHAR(20) NULL
```

**Setting baru** (tabel `settings`, group `monitoring` — seed lewat
`app/modules/admin/seed_settings.py`, env sebagai default; halaman Admin → Settings
menampilkan dan mengeditnya secara generik):

| Key | Tipe | Default | Arti |
|---|---|---|---|
| `alert.enabled` | boolean | true | Master switch alerting |
| `alert.emails` | string | "" | Penerima, dipisah koma. Kosong = pakai SysAdmin |
| `alert.interval_minutes` | number | 5 | Jarak antar probe background |
| `alert.renotify_hours` | number | 6 | Kapan mengulang email "masih mati" |
| `alert.notify_recovery` | boolean | true | Kirim email saat aplikasi pulih |
| `alert.notify_degraded` | boolean | true | Kirim email saat status `degraded` |

Semua key ini juga ditambah sebagai field di `app/core/config.py` (env override) dan
`SEEDABLE_ENVS` agar bisa di-seed ke DB.

### Frontend

#### 1. Fix bug "aplikasi hilang"

- `getPortalApps()`: hapus `timeout: 1500` → `timeout: 10000` (default axios 15 detik
  masih berlaku sebagai pagar).
- `usePortalApps()`: `placeholderData: keepPreviousData` (daftar lama tetap tampil saat
  refetch), `retry: 2`, `refetchOnWindowFocus: true`, `refetchInterval: 60_000`.
- **Role reaktif** — hook baru `useAuthRoles()` di `src/lib/permissions.ts`:
  membaca cookie access token, menghitung ulang bila string token berubah; memicu
  recompute pada interval 30 detik, event `focus`/`visibilitychange`, dan event
  `authBroadcaster` (`login`/`switchAccount`). Nilai ini menggantikan
  `useMemo(() => readAuthRoles().all, [user?.id])`.
- **State error yang jujur** — tidak lagi menampilkan "Belum ada aplikasi yang dapat
  Anda akses" saat query error. Tiga state terpisah:
  - `isError` → banner merah: "Gagal memuat daftar aplikasi — <pesan>. Bukan berarti
    Anda kehilangan akses." + tombol **Coba Lagi** (invalidate query).
  - `hasNoAppsAtAll` (query sukses, array kosong) → empty state "Belum ada aplikasi
    yang dapat Anda akses" (benar).
  - `isEmpty` (query sukses, hasil filter kosong) → "Tidak ada aplikasi yang cocok".

#### 2. Health di UI

- `usePortalAppsHealth()` — query react-query, `staleTime: 20_000`, `refetchInterval:
  30_000`.
- Badge status menggantikan titik hijau statis:
  - `up` → hijau + tooltip "OK · 42 ms",
  - `degraded` → amber + tooltip "HTTP 503 · 120 ms",
  - `down` → merah + tooltip "Connection refused",
  - `unknown` → abu-abu (belum dicek / app nonaktif).
- Ringkasan di header card: "3 online · 1 gangguan · 1 mati" + tombol **Cek Ulang**
  (`refetch` dengan `refresh=true`).
- Ikon status di card = titik, di list view = badge teks.

#### 3. Preferensi user

- `useAppPreferences()` — query `GET /api/users/me/app-preferences` + mutation PUT.
- **Migrasi sekali** dari `localStorage`: kalau server masih default (belum pernah
  disimpan) dan `localStorage` punya data lama (`portal_app_favorites`,
  `portal_app_categories`, `portal_app_custom_categories`), kirim sekali ke server
  lalu hapus penanda migrasi. Setelah itu server jadi sumber kebenaran.
- Kategori: modal "Kelola Kategori" yang sudah ada, sekarang menunjuk server
  (create/edit/delete → mutation).
- Filter kategori: deretan chip di toolbar — "Semua", tiap kategori, "Tanpa kategori".
  Filter + pencarian + sortir digabung (AND).
- `sortMode` & `viewMode` ikut dipersist (pernah hilang tiap reload).

#### 4. Komponen bersama

`src/components/portal/AppsExplorer.tsx` — berisi header card + toolbar + grid/list +
modal kategori, dipakai oleh `AppsPage.tsx` dan `PortalAppsPage.tsx`.
`PortalAppsPage` tetap punya navbar + seksi "Modul Sistem" mock + dialog logout/ganti
akun; `AppsPage` tetap memakai `PageHeader`.

### Tampilan (mockup)

```
┌─────────────────────────────────────────────────────────────────────┐
│ All Apps & Internal Modules                                        │
│ Daftar lengkap modul internal dan aplikasi eksternal ...           │
└─────────────────────────────────────────────────────────────────────┘

  Modul Sistem                                       4 modul terdaftar
  [Dashboard Utama] [Role & Permission] [Approvals] [Admin Config]

┌─────────────────────────────────────────────────────────────────────┐
│ 🖼 Aplikasi Tersedia            3 online · 1 gangguan · 1 mati   [⟳] │
│ 6 dari 8 aplikasi ditemukan · 2 favorit                           │
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────────────┐ │
│ │ 🔍 Cari… ⌘K  │ │ [Tag] Kategori│ │ [↑↓] Urutkan │ ▦ ☰        │ │
│ └──────────────┘ └──────────────┘ └──────────────────────────────┘ │
│ ( Semua ) ( Keuangan ) ( HR & People ) ( Operasional ) ( Tanpa kategori)│
│                                                                     │
│  ┌────────┐  ┌────────┐  ┌────────┐  ┌────────┐                     │
│  │ ★      │  │ ★      │  │        │  │        │   ← titik merah = mati│
│  │  [I] ● │  │  [I] ● │  │  [I] ● │  │  [I] ● │                     │
│  │ SIMPATI│  │  SiLakan│  │  RET │  │  API  │                     │
│  │ [Keuangan]│ │ [Operasional]│ │ [Retensi]│ │ [Tanpa kategori]│    │
│  └────────┘  └────────┘  └────────┘  └────────┘                     │
└─────────────────────────────────────────────────────────────────────┘
```

Hover pada titik status menampilkan tooltip: `Mati — Connection refused (5.0 s)`.

### Migrasi data

1. Alembic `upgrade head` menambah kolom health + tabel `user_app_preferences` +
   tabel `app_health_states`.
2. Tidak ada backfill yang wajib: kolom health punya default yang waras
   (`health_enabled=true`, `health_path='/health'`, timeout 5000 ms). Admin bisa
   menyesuaikan per app setelah deploy.
3. Preferensi lama di `localStorage` dimigrasikan oleh browser user saat halaman
   dibuka (satu kali).
4. Seed setting alerting: `python -m app.scripts.seed_settings --only alert.enabled
   alert.emails alert.interval_minutes alert.renotify_hours alert.notify_recovery
   alert.notify_degraded` (atau seed semua). Tanpa ini, monitor berjalan dengan default
   env dan email belum ada penerima.
5. Kolom `app_health_states` kosong setelah migrasi → monitor akan establishes baseline
   pada putaran pertama **tanpa** mengirim email (tidak ada spam setelah deploy).

### Verifikasi

- **Backend**: unit test parsing target (`http://host:8080/health`, `10.0.0.5:9000`,
  `https://host`), dan uji langsung ke app yang sengaja dimatikan (port tertutup) →
  harusnya `down` + "Connection refused".
- **FE**: `tsc -b` + `vite build` lolos; manual check:
  - app dengan `health_url` ke port tertutup → badge merah + ringkasan "1 mati",
  - backend lambat (delay 3 detik) → daftar tetap tampil (tidak jadi kosong),
  - ganti akun → kategori/favorit terpisah per user,
  - reload → `sortMode`, `viewMode`, dan kategori tetap sama (tersimpan di server),
  - matikan token di tengah sesi → role & daftar tetap sinkron tanpa refresh halaman.
- **Alerting**:
  - app dengan `health_url` ke port tertutup → email "APLIKASI MATI" diterima,
  - app kembali hidup → email "APLIKASI PULIH",
  - app tetap mati > `alert.renotify_hours` → email pengingat "MASIH MATI",
  - SMTP down → monitor tetap jalan (log error, tidak crash loop), dan aplikasi
    lain tetap diprobe.
  - setting `alert.emails` kosong → penerima otomatis adalah SysAdmin aktif.

### Deploy

`scripts/deploy.sh` sudah menjalankan `alembic upgrade head` otomatis; kalau deploy
manual, jalankan `docker compose exec backend alembic upgrade head` lalu seed setting
alerting (`docker compose exec backend python -m app.scripts.seed_settings`) dan
restart FE.

Catatan operasional: background monitor memakai **satu proses asyncio di dalam
container backend**. Kalau deployment memakai `docker compose run --rm` untuk migrasi,
instance migrasi itu akan ikut menjalankan monitor selama satu siklus — karena itu
`alert.enabled` sebaiknya `false` sampai penerima email diisi, dan monitor harus
mengecek flag itu setiap putaran (bukan hanya saat start).

## Keputusan yang diambil

- Health check: probe dari backend (A), bukan dari browser (B).
- Preferensi: tabel DB `user_app_preferences` (C), bukan localStorage (D).
- Komponen UI: satu `AppsExplorer` bersama (E) untuk kedua halaman.
- Threshold "degraded" tidak dikonfigurasi global: degraded = HTTP non-2xx setelah
  TCP berhasil; down = TCP gagal.
- Alerting: background task di backend (F), bukan on-demand dari portal (G) dan bukan
  monitoring service eksternal (H). Notifikasi hanya lewat email SMTP sistem yang
  sudah ada; tanpa cooldown/renotify, email akan membanjiri inbox.
- Tidak ada grafik uptime historis.
