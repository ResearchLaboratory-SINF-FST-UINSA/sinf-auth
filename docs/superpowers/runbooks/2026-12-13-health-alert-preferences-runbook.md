# Runbook: Health Check Aplikasi, Alert Email & Preferensi User

Dokumen ini menyertai fitur yang diimplementasikan pada branch
`feature/portal-apps-health-preferences`. Berisi cara mengonfigurasi, cara
memverifikasi, dan **langkah deploy yang belum dijalankan** — migrasi DB
produksi, seed setting, dan restart service sengaja tidak dieksekusi dan
harus dijalankan manual sesuai bagian [§5](#5-runbook-deploy-belum-dijalankan).

---

## 1. Ringkasan fitur

| Fitur | Ringkasan |
|---|---|
| **Health check** | Backend mem-probe tiap aplikasi eksternal (TCP connect + HTTP GET) dan menampilkan status `up` / `degraded` / `down` / `unknown` sebagai badge di portal. |
| **Alert email** | Background monitor mengirim email ke alamat sistem saat ada aplikasi yang mati / gangguan / pulih. |
| **Preferensi user** | Kategori buatan sendiri, penugasan app→kategori, bookmark, urutan, dan mode tampilan — disimpan di **server** (per user), bukan localStorage. |
| **Fix "aplikasi hilang"** | Tiga sebabnya sudah ditutup: timeout request 1,5 dtk → 10 dtk, role tidak dibaca ulang setelah token di-refresh, dan error vs. empty state tidak dibedakan. |

---

## 2. Konfigurasi

### 2.1 Per aplikasi (lewat Admin → Aplikasi)

Field baru pada form admin aplikasi:

| Field | Tipe | Default | Arti |
|---|---|---|---|
| `health_enabled` | boolean | `true` | Master switch probe untuk aplikasi ini. |
| `health_url` | string | `""` | Target URL/IP yang diprobe. Kosong → pakai host dari `app_url`. |
| `health_path` | string | `/health` | Path yang di-hit. Wajib diawali `/`. |
| `health_timeout_ms` | integer | `5000` | Timeout probe. Harus `> 0` dan `<= 120000`. |

Validasi dijalankan di backend (422) maupun ringan di frontend. Kolomnya
disimpan otomatis oleh form admin — tidak perlu migrasi tambahan.

### 2.2 Global (lewat Admin → Pengaturan, group `monitoring`)

| Key DB | Env fallback | Default | Arti |
|---|---|---|---|
| `alert.enabled` | `ALERT_ENABLED` | `true` | Master switch notifikasi email. |
| `alert.emails` | `ALERT_EMAILS` | `""` | Penerima, dipisah koma. Kosong → pakai email SysAdmin aktif. |
| `alert.interval_minutes` | `ALERT_INTERVAL_MINUTES` | `5` | Jarak antar probe background (menit). |
| `alert.renotify_hours` | `ALERT_RENOTIFY_HOURS` | `6` | Kapan mengulang email "masih mati" (jam). |
| `alert.notify_recovery` | `ALERT_NOTIFY_RECOVERY` | `true` | Kirim email saat aplikasi pulih. |
| `alert.notify_degraded` | `ALERT_NOTIFY_DEGRADED` | `true` | Kirim email saat status jadi `degraded`. |

Nilai di DB dibaca ulang tiap iterasi monitor → perubahan dari Admin UI
**langsung berlaku tanpa restart**. Seed 6 setting ini belum ada di DB
produksi, jalankan perintah di [§5.2](#52-seed-setting-monitoring).

### 2.3 Aturan email (ringkas)

- Observasi pertama setelah start → **tidak ada email** (baseline).
- `up → down`, `up → degraded`, `degraded → down` → email.
- `down → up` → email **hanya** kalau `alert.notify_recovery` aktif.
- `degraded → up` → tidak ada email (perbaikan parsial, bukan pemulihan).
- Status tidak berubah dalam 5 menit → tidak ada email (anti-flicker).
- Tetap `down` setelah 6 jam → email pengingat "masih mati".

---

## 3. API

| Method | Path | Fungsi |
|---|---|---|
| `GET` | `/api/portal/apps/health` | Status health semua aplikasi yang bisa diakses user. Query `refresh=true` memaksa probe ulang (bypass cache 30 detik). |
| `GET` | `/api/users/me/app-preferences` | Preferensi milik user. Baris dibuat otomatis saat pertama dibaca, dengan 3 kategori bawaan (Keuangan / HR & People / Operasional). |
| `PUT` | `/api/users/me/app-preferences` | Simpan preferensi. Partial: section yang tidak dikirim tidak berubah. |
| `GET`/`PUT`/`DELETE` | `/api/admin/apps` | CRUD aplikasi (payload admin tetap snake_case). |

Bentuk respons health:

```json
{
  "checked_at": 1734000000,
  "results": [
    {
      "app_id": "…", "status": "up", "latency_ms": 42,
      "http_status": 200, "message": "OK",
      "target": "http://10.0.0.5:8080/health", "checked_at": 1734000000
    }
  ]
}
```

Di sisi frontend bentuk datanya sudah camelCase (`appId`, `latencyMs`,
`checkedAt`) — mapping terjadi di `frontend/src/api/endpoints/api.service.ts`.

---

## 4. Verifikasi lokal (sudah dilakukan saat implementasi)

```bash
cd backend && ./venv/bin/pytest -q          # 139 test passed
cd frontend && npx tsc -b --noEmit           # hijau
cd frontend && npx vite build               # sukses
```

Belum dilakukan: verifikasi visual di browser sungguhan (tidak ada
Playwright/Chromium di lingkungan build) dan pengujian email terhadap SMTP
produksi. Dua hal ini tetap perlu dicek manual setelah deploy.

---

## 5. Runbook deploy (BELUM dijalankan)

Ada **dua** target deployment; pilih yang sesuai:

- **Stack produksi (Portainer)** — container `sinf-auth-backend-prod`,
  FE `3009` / BE `8002`.
- **Systemd di 75.75.75.200** — `sinf-auth-backend` / `sinf-auth-frontend`,
  FE `3008` / BE `8001` (disebut demo/dev di `DEPLOY.md`, tapi aktif).

### 5.1 Migrasi database

Migrasi baru (revisi `c1e2f3a4b5d6`, `add_health_and_preferences`):
menambah 4 kolom pada `external_applications` dan membuat tabel
`user_app_preferences` + `app_health_states`.

```bash
# Stack produksi (compose)
docker compose exec backend alembic upgrade head
docker compose exec backend alembic current    # → c1e2f3a4b5d6 (head)

# Systemd
cd backend && ./venv/bin/alembic upgrade head
```

> Per-hatikan: bila migrasi `d4e5f6a7b8c9` (gateway sessions) dari sesi lain
> sudah masuk ke branch, `alembic upgrade head` akan menerapkan keduanya.
> Pastikan urutan revisi berurutan.

### 5.2 Seed setting `monitoring`

```bash
# hanya 6 setting alerting
docker compose exec backend python -m app.scripts.seed_settings --only \
  alert.enabled alert.emails alert.interval_minutes \
  alert.renotify_hours alert.notify_recovery alert.notify_degraded

# cek hasilnya
docker compose exec backend python -m app.scripts.seed_settings --dry-run
```

Setelah itu, **isi `alert.emails`** di Admin → Pengaturan (atau isi
`ALERT_EMAILS` di env bila tidak ingin memakai UI). Kosong → email jatuh ke
alamat SysAdmin aktif.

### 5.3 Build & restart

```bash
docker compose build
docker compose up -d
docker compose logs -f --tail=100 backend     # lihat log monitor health
```

Untuk systemd: `systemctl restart sinf-auth-backend` (dan
`sinf-auth-frontend` bila FE ikut berubah).

### 5.4 Cek cepat setelah restart

```bash
# 1. Monitor hidup & tidak error
docker compose logs backend | grep -i "health\|monitor"

# 2. Endpoint health merespons (butuh cookie/token)
curl -s http://localhost:8001/api/portal/apps/health -H "Cookie: access_token=<token>" | head -c 800

# 3. Tabel baru ada
docker compose exec backend alembic current
```

---

## 6. Uji email end-to-end (langkah manual)

1. Pastikan `alert.enabled=true` dan `alert.emails` terisi.
2. Turunkan interval sementara (`alert.interval_minutes` = 1) supaya cepat.
3. Pilih satu aplikasi uji yang sehat → **matikan** (`health_enabled=false`
   sementara, atau hentikan servicenya).
4. Tunggu ≤ 1 interval → cek inbox: harus ada email "Aplikasi Mati".
5. Nyalakan kembali aplikasinya → tunggu 1 interval → harus ada email
   "Aplikasi Pulih" (kalau `alert.notify_recovery` aktif).
6. Biarkan mati → tunggu > `alert.renotify_hours` → email pengingat
   "Masih Mati".
7. Kembalikan `alert.interval_minutes` ke 5.

Tidak ada email yang keluar saat observasi pertama — itu disengaja
(baseline), jadi jangan simpulkan SMTP rusak hanya karena restart pertama
tidak menghasilkan email.

---

## 7. Batasan & catatan operasional

- **Single worker.** Tiap worker background menjalankan monitor sendiri →
  dengan lebih dari satu worker, email bisa terkirim N kali. Repo default
  single-worker, jadi aman; kalau nanti scaling ke multi-worker, cooldown
  perlu dibuat lintas-instance (saat ini `last_notified_at` disimpan di DB,
  jadi transisi mendadak masih bisa dobel — portofolio single-worker dulu).
- **Cache in-memory.** Cache health (TTL 30 detik) hidup di memori proses,
  jadi tiap worker punya cache sendiri. Tidak masalah untuk single worker.
- **Health check dari server, bukan browser.** Probe dijalankan dari host
  backend, jadi aplikasi hanya terjangkau dari jaringan server — bukan dari
  jaringan user. Jika sebuah aplikasi hanya terbuka untuk user (atau hanya
  via reverse proxy user), probe akan terbaca `down`.
- **`verify=False` pada probe HTTPS** (sertifikat internal tidak dipercaya).
- **Tidak ada integrasi DB test untuk `app_health_states`.** Skema diverifikasi
  lewat render `--sql`; periksa manual saat deploy (bagian 5.4).
- **Deteksi `degraded` = HTTP ≥ 400.** Aplikasi yang mengembalikan 401/403
  karena butuh login akan terbaca `degraded`, bukan `up` — sesuaikan
  `health_path` ke endpoint publik bila perlu.
