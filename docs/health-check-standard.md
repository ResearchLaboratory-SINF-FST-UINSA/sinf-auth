# Standar Health Check Aplikasi (SINF One Gate)

Dokumen ini adalah acuan bagi developer aplikasi (mahasiswa) yang aplikasinya
didaftarkan di portal SINF One Gate. Portal membaca status tiap aplikasi dari
tabel `app_health_states`, yang diisi oleh probe backend otomatis **tiap 5 menit**
(interval bisa diubah admin lewat `alert.interval_minutes`).

Ringkasnya: aplikasi cukup menyediakan **satu endpoint HTTP GET** yang selalu
membalas cepat dengan status 200 saat aplikasinya sehat. Sisanya (maintenance,
keterangan) dikelola admin lewat portal.

---

## 1. Kontrak endpoint

| Item | Nilai |
| --- | --- |
| Metode | `GET` (tanpa body, tanpa parameter) |
| Path | default `/health`, dapat diubah per aplikasi di halaman Admin (kolom **Health Path**) |
| URL dasar | diisi di kolom **Health URL**, mis. `https://app.sinf.ac.id` |
| Auth | **tidak boleh** butuh login/token |
| Timeout | default 5000 ms, dapat diubah 500–120000 ms |
| Redirect | **dilarang** — probe mengikuti redirect, jadi endpoint yang mengarahkan ke halaman login akan tetap terbaca "Online" |

Probe melakukan dua langkah:

1. Koneksi TCP ke `host:port` dari Health URL.
2. `GET {health_url}{health_path}` dengan timeout.

Karena itu **host:port harus benar-benar bisa diakses dari container backend**,
dan `Health Path` adalah path lengkap (bukan hanya segmen terakhir).

---

## 2. Arti setiap kondisi (mapping status)

Probe hanya membaca kode HTTP dan konektivitas. Tidak ada negosiasi header
khusus, tidak ada body parsing.

| Kondisi di aplikasi | Hasil probe | Status di DB | Label di portal |
| --- | --- | --- | --- |
| TCP gagal (connection refused, DNS gagal, host mati) | `down` | `down` | **Mati** |
| TCP ok, HTTP `200`–`399` | `up` | `up` | **Online** |
| TCP ok, HTTP `400`–`599` (mis. `503`) | `degraded` | `degraded` | **Gangguan** |
| TCP ok, tapi HTTP timeout / exception | `degraded` | `degraded` | **Gangguan** |
| Belum pernah diprobe | (belum ada row) | — | **Belum dicek** |
| Admin sets status manual "maintenance" | probe tetap jalan | — | **Maintenance** (badge manual menang atas hasil health check) |

Penting: **angka `503` TIDAK menghasilkan label "Maintenance"**, melainkan
"Gangguan". Lihat bagian 4.

---

## 3. Aturan isi endpoint

1. **Selalu balas dalam ambang timeout.** Timeout bawaan 5 detik. Health check
   tidak boleh doing pekerjaan berat: bukan full-table scan, bukan memanggil
   API pihak ketiga yang lambat, bukan queue job. TUJUKANNYA hanya membuktikan
   "aplikasi ini hidup dan bisa menerima request".
2. **Balas 200 saat sehat.** `200 OK` adalah satu-satunya kode yang paling
   aman. `204`/`301` juga dianggap "Online" oleh probe, tapi `204` (tanpa body)
   akan membingungkan monitoring lain.
3. **Balas 503 hanya kalau memang ada komponen vital yang mati** (mis.
   database utama tidak bisa dijangkau). Jangan pakai 503 hanya untuk
   "menandai sedang ada fitur yang dimatikan".
4. **Tanpa autentikasi dan tanpa redirect.** Kalau endpoint butuh login, probe
   diarahkan ke halaman login dan akan salah dibaca.
5. **Boleh mengembalikan JSON sederhana**, tapi isi body saat ini **tidak
   ditampilkan** ke user — tooltip portal menampilkan "OK" atau
   "HTTP {kode}". Yang tampil ke user berasal dari pesan yang diketik admin.

Contoh body (opsional, berguna untuk log internal aplikasi Anda):

```json
{
  "status": "ok",
  "version": "1.4.0",
  "checks": {
    "database": "ok",
    "cache": "ok"
  }
}
```

---

## 4. Status "Maintenance" disetel Admin, bukan oleh aplikasi

Ada dua jalur status yang berbeda dan keduanya sengaja dipisah:

- **Health check** → otomatis, dicek tiap 5 menit,, mencerminkan kondisi teknis nyata.
- **Status manual** → disetel admin di halaman Admin → kolom
  **Status Manual** dengan pilihan `Tanpa Status` / `Maintenance` / `Info`,
  ditambah **Pesan Status** (mis. "Maintenance terjadwal 27 Des 2026 23:00 WIB").

Aturan main:

- **Maintenance dijadwalkan** → admin yang mengeset. Aplikasi tetap boleh
  membalas `200` di `/health` (prosesnya memang hidup), dan user melihat badge
  **Maintenance** beserta pesan dari admin, bukan "Gangguan".
- **Aplikasi benar-benar mati** → biarkan probe yang menemukan sendiri
  (port mati / HTTP 500). Jangan di-manual-kan ke Maintenance, karena begitu
  begitu probe tidak lagi dibutuhkan.

Badge **Info** dipakai untuk pengumuman tanpa memengaruhi status (mis.
"Fitur X sedang dalam masa uji"). Pesannya tampil di bawah judul aplikasi dan
di modal info.

---

## 5. Contoh implementasi

### 5.1 Node.js / Express

```js
// Pastikan listen di 0.0.0.0 supaya bisa diakses dari container backend.
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", version: process.env.APP_VERSION ?? "1.0.0" });
});
```

### 5.2 Python / FastAPI

```python
from fastapi import FastAPI

app = FastAPI()

@app.get("/health")
async def health():
    return {"status": "ok", "version": "1.0.0"}
```

### 5.3 PHP / Laravel

```php
// routes/web.php
Route::get('/health', fn () => response()->json(['status' => 'ok']));
```

Semua contoh di atas tidak menjalankan pengecekan berat — kalau memang perlu
memeriksa dependensi, lakukan dengan timeout pendek dan tetap balas 200
selama prosesnya hidup.

---

## 6. Checklist sebelum mendaftarkan aplikasi

- [ ] `GET {health_url}{health_path}` membalas 200 tanpa login, tanpa redirect.
- [ ] Akses dari luar jaringan aplikasi (dari host SINF) berhasil — cek dari
      host yang sama dengan backend, bukan dari localhost.
- [ ] Balasan keluar di bawah timeout yang disetel (default 5 detik).
- [ ] `Health URL` memakai host:port yang benar (bukan `localhost`).
- [ ] Kalau aplikasi memang akan sering maintenance, inti ke admin supaya
      status **Maintenance** + pesannya disetel lewat portal.
