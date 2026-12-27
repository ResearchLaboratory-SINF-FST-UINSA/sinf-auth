# Remote Gateway — Halaman/Dialog per Tipe + Operasi Massal (Import/Export/Reset)

Tanggal: 2026-12-27
Status: menunggu persetujuan
Menggantikan: draft sebelumnya (halaman per tipe) — sekarang digabung di sini.

## Intent & Why

Dua masalah yang terpisah:

**1. Dialog generik, membingungkan.** Semua 7 tipe memakai satu dialog create/edit
([GatewayFormDialog.tsx](../../sinf-auth/frontend/src/pages/gateways/GatewayFormDialog.tsx))
yang selalu merender field yang sama — Tipe, Varian/OS/Engine, Host, Port,
Username Login, Jenis Kredensial, Kredensial, URI Koneksi. User yang membuat
*Webhook Tunnel* tetap ditanya "Username Login di Target"; user *Remote DB*
ditanya "Varian / OS / Engine" padahal yang relevan adalah engine database +
nama database. Ditambah deretan chip 7 tipe di dalam halaman yang
menduplikasi submenu sidebar.

**2. Operasi massal tidak ada.** Admin tidak bisa membuat gateway dalam
jumlah banyak (mis. 200 lab SSH untuk satu semester), dan tidak bisa
menyusun daftar gateway ke format yang bisa dipakai di tempat lain (JSON /
CSV / Excel multi-tab). Reset kredensial hanya bisa acak dan secret-nya
tidak pernah bisa dikendalikan, padahal ada kasus nyata: admin yang perlu
meny Doctoratekan kredensial bersama untuk akses tim, atau owner yang
memerlukan password tertentu (mis. ditentukan oleh kebijakan lab).

Tujuan:

- Tiap tipe gateway punya **halaman + dialog tersendiri** dengan isian
  yang relevan untuk tipenya saja.
- **Admin** bisa import gateway massal dari JSON / CSV / Excel multi-tab,
  dan export daftar gateway.
- **Admin dan user** bisa reset kredensial dengan secret acak **atau**
  dengan teks yang ditentukan.
- **User** bisa memperbarui koneksi gateway-nya sendiri, termasuk
  mengganti secret-nya.
- Navigasi antar tipe hanya lewat sidebar.

## Temuan penting — bug yang harus dibereskan

[service.py:209-212](../../sinf-auth/backend/app/modules/gateways/service.py#L209):
`update()` menerima `credential_secret` dari payload PUT, mengenkripsi, dan
**menyimpannya** — padahal komentar di kode dan field di dialog FE
menyatakan secret tidak boleh diubah lewat update. Yang lebih penting,
`credential_version` **tidak dinaikkan** saat secret diganti lewat PUT,
sehingga sesi aktif **tidak** otomatis invalid — berbeda dari
`rotate_credential()` yang menaikkan versi.

Perbaikan: `credential_secret` **dihapus** dari skema `GatewayUpdate`.
PUT tidak boleh pernah bisa mengganti secret. Penggantian secret selalu
lewat jalur rotate (versi naik + sesi invalid), baik dari user maupun
admin.

## Goals

- Dialog per tipe: hanya field relevan; field khas per tipe disimpan di
  `meta` (JSONB) — tanpa migrasi DB.
- 7 route tipe eksplisit + 1 route "Dibagikan dengan Saya".
- Import massal (JSON/CSV/XLSX multi-tab) dengan preview + validasi
  per-baris sebelum commit.
- Export JSON/CSV/XLSX. Admin: metadata gateway (secret tidak pernah
  ikut). Owner: gateway miliknya sendiri, boleh menyertakan secret.
- Reset kredensial (user & admin) dengan pilihan acak atau secret yang
  ditentukan.
- User bisa edit metadata + mengganti secret gateway-nya.

## Non-goals

- Tidak ada migrasi database, tidak ada kolom baru.
- **Tidak ada konsep "dimiliki bersama"** (co-owner). Satu gateway selalu
  punya tepat satu owner. Baris import untuk user lain dimbuffer penuh
  ke user itu; akses orang lain lewat share. Butuh pivot owner + endpoint
  transfer bila suatu saat dibutuhkan — di luar scope ini.
- Tidak ada perubahan pada mekanisme sesi/broker/share/revoke yang sudah
  ada — hanya reuse.
- Admin **tidak** pernah bisa *membaca* secret gateway orang lain lewat
  endpoint reveal (prinsip lama tetap berlaku). Admin boleh *menentukan*
  secret saat reset — konsekuensinya admin menjadi tahu secret itu, dan itu
  disengaja serta dicatat di audit log.
- Halaman admin `/admin/gateways` tetap satu halaman (bukan dipecah per
  tipe) — di situ chip berfungsi sebagai filter tabel.

## Constraints

- `host` wajib di backend (`min_length=1`) untuk semua tipe → tiap dialog
  wajib punya field host/endpoint.
- `credential_type` valid: `password`, `private_key`, `token`, `none`.
- Tipe gateway mengunci saat edit.
- Parser XLSX butuh `openpyxl`; upload file butuh `python-multipart`.
  Keduanya **belum ada** di `requirements.txt` → image backend perlu
  rebuild (lihat "Deploy").
- `service.create()` meng-audit dengan `owner.id` sebagai aktor. Untuk
  import admin (gateway dibuat untuk user lain), aktor harus admin →
  perlu parameter `actor_id` tambahan. Ini penting karena baris import
  bisa dimiliki user lain (lihat "Penentuan pemilik").
- Resolusi username → user butuh lookup ke tabel `users`. Username yang
  tidak dikenal **tidak** menggagalkan import — fallback ke admin + warning.

## Approaches

### A. Import/export di backend (DIPILIH)

File di-upload ke backend. Backend parse (JSON / CSV / XLSX), validasi
setiap baris dengan skema yang sama seperti create manual, lalu membuat
gateway. Export juga digenerate backend (XLSX butuh openpyxl).

**Trade-off:** backend butuh 2 dependency baru dan rebuild image.
Keuntungan: satu sumber validasi (backend), tidak ada batasan ukuran file
di browser, dan file bisa contienen secret tanpa pernah melewati halaman
user dalam bentuk plaintext yang panjang.

### B. Parse di frontend (SheetJS), backend hanya terima JSON

Browser parse file → kirim array JSON → backend validasi & buat.
Backend tidak butuh dependency baru.

**Trade-off:** bundle FE nambah ~200KB, logika parsing ada di dua tempat
harus sinkron dengan format yang dipakai backend, dan file besar terbatas
memori browser.

### C. Import = banyak request create biasa

Frontend memecah file jadi request per baris.

**Trade-off:** lambat untuk 200+ baris, tidak ada validasi massal, tidak
ada laporan per baris yang rapi. Ditolak.

**Dipilih: A.** Karena ini fitur admin yang jarang dipakai tapi dampaknya
besar, dan konsistensi validasi dengan jalur create manual itu penting.
Dependency baru hanya 2 dan backend sudah di-build lewat Docker.

### Struktur file

```
sinf-auth/backend/app/modules/gateways/
  type_fields.py        # BARU: definisi field khas per tipe (single source)
  bulk.py               # BARU: parse & serialise JSON/CSV/XLSX
  schemas.py            # + BulkImportRowOut, ExportFormat, dkk
  service.py            # + actor_id di create, + bulk_create
  router.py             # + rotate dengan secret opsional, + /export user
  admin_router.py       # + /import/preview, /import/commit, /export, /bulk/reset

sinf-auth/frontend/src/pages/gateways/
  GatewayTypePage.tsx           # BARU: shell list, dipakai 7 page
  SharedGatewayPage.tsx         # BARU: halaman "Dibagikan dengan Saya"
  types/                        # BARU: 7 file page tipis
    SshGatewayPage.tsx ... TunnelGatewayPage.tsx
  dialogs/                      # BARU: 7 dialog + bagian bersama
    shared.tsx
    SshGatewayDialog.tsx ... TunnelGatewayDialog.tsx
  GatewayCard.tsx               # (tidak berubah)
  GatewayShareDialog.tsx        # (tidak berubah)
  GatewayCredentialDialog.tsx   # (diubah: reset acak / tentukan sendiri)
  connection-hint.ts            # (diubah: pakai meta)

sinf-auth/frontend/src/pages/admin/
  AdminGatewayPage.tsx          # (diubah: tombol import/export, bulk select)
  GatewayImportDialog.tsx       # BARU
  GatewayBulkResetDialog.tsx    # BARU
```

### Routing

```
/gateways              → <Navigate to="/gateways/ssh" replace />
/gateways/ssh          → SshGatewayPage
/gateways/rdp          → RdpGatewayPage
/gateways/db           → DbGatewayPage
/gateways/compute      → ComputeGatewayPage
/gateways/containers   → ContainersGatewayPage
/gateways/storage      → StorageGatewayPage
/gateways/tunnel       → TunnelGatewayPage
/gateways/shared       → SharedGatewayPage
```

Rute eksplisit (bukan `:type` generik) → tipe tak dikenal jadi
`NotFoundPage`.

### `type_fields.py` — definisi field khas per tipe

Satu-satunya sumber kebenaran untuk field khas, dipakai backend (import &
export) dan dicerminkan di dialog frontend.

| Tipe | Kolom basis | Field khas (`meta`) | Kredensial |
|---|---|---|---|
| **ssh** | host, port(22), login_username, subtype="OS/Distro" | `fingerprint` | password \| private_key |
| **rdp** | host, port(3389), login_username, subtype="Windows/Versi" | `domain` | password |
| **db** | host, port, login_username, subtype="Versi engine" | `engine`, `database`, `ssl_mode` | password |
| **compute** | host, port, subtype="Versi", connection_uri="URL (opsional)" | `editor`, `path` | token |
| **containers** | host, port, subtype="Versi Docker" | `registry`, `namespace` | token \| none |
| **storage** | host, port, subtype="Provider/Versi" | `bucket`, `region`, `access_key_id` | token \| none |
| **tunnel** | host, port, subtype="Versi", connection_uri="URL publik (opsional)" | `target` | token \| none |

Nilai `meta`:
- **Create**: hanya field khas tipe tsb.
- **Update**: `{ ...editing.meta, ...newMeta }` — mempertahankan key yang
  tidak ada di form.

### Dialog per tipe

Contoh (Tunnel — perhatikan tidak ada Username, Fingerprint, atau
"URI Koneksi" generik):

```
Webhook Tunnel
  Nama Koneksi        [hook-webhook              ]
  Deskripsi           [Webhook untuk LMS         ]
  Versi               [1.4                       ]
  Host                [hooks.sinflab.my.id       ]
  Port                [8000                      ]
  URL Publik          [https://hooks.sinflab.my.id]
  Target Upstream     [http://10.24.10.11:8000   ]
  Token               [•••••••                   ]  (kosong → generate)

                                            [Batal] [Tambah Gateway]
```

```
SSH Gateway
  Nama Koneksi        [lab-linux-01.internal   ]
  Deskripsi           [Server Praktikum         ]
  OS / Distro         [Ubuntu 24.04             ]
  Host                [10.24.10.11              ]
  Port                [22                       ]
  Username            [aziz                    ]
  Jenis Kredensial    (•) Password  ( ) Private Key
  Kredensial          [•••••••                  ]  (kosong → generate)
  Host Key Fingerprint[                         ]  (opsional)
```

### Update gateway oleh user

Form Edit punya field **Kredensial** yang boleh diisi (berbeda dari
sekarang yang disabled). Kalau diisi:

1. FE memanggil `PUT /gateways/{id}` **tanpa** `credential_secret`
   (metadata saja).
2. Kalau secret diisi, FE memanggil `POST /gateways/{id}/rotate-credential`
   dengan body `{ "secret": "<nilai>" }`.

Dua langkah, dua endpoint — bukan satu, supaya "ganti secret" selalu punya
efek samping yang sama: `credential_version` naik dan sesi aktif mati.

Backend: `credential_secret` dihapus dari `GatewayUpdate` → PUT tidak
lagi bisa mengganti secret sama sekali.

### Reset kredensial (user & admin)

**User** — `POST /gateways/{id}/rotate-credential` body opsional
`{ "secret": string | null }`:
- `null`/absen → server generate acak (perilaku sekarang).
- `"secret": "..."` → pakai teks itu; `credential_version` naik, sesi aktif
  mati, secret dapat diambil owner lewat reveal seperti biasa.

**Admin** — `POST /admin/gateways/{id}/reset-credential` body opsional
`{ "secret": string | null }`:
- `null` → acak, secret **tidak** dikembalikan ke admin (perilaku sekarang).
- `"secret": "..."` → teks itu dipakai; response meng-echo secret (admin
  sudah mengetahuinya).

Dialog:

```
Reset Kredensial — lab-ssh-01

Secret baru:
  ( ) Acak (server generate)
      → owner ambil sendiri lewat halamannya
  ( ) Tentukan sendiri
      [_______________]
      ⚠ admin akan TAHU secret ini

⚠ Secret lama langsung tidak berlaku, semua sesi aktif dicabut.
                                        [Batal] [Reset Kredensial]
```

Dialog user (tombol "Putar Kredensial" yang sekarang) memakai bentuk yang
sama, tanpa peringatan "admin akan tahu".

### Import massal (admin)

Dua endpoint, supaya admin melihat error **sebelum** ada data yang ditulis:

**`POST /api/admin/gateways/import/preview`** — `multipart/form-data`,
field `file`.

```
name | type | owner | host | port | login_username | ...
-----+------+-------+------+------+---------------
ssh-l01 | ssh | (kosong) | 10.24.10.11 | 22 | aziz | ✓
ssh-l02 | ssh | aziz | 10.24.10.12 | 22 | aziz | ✓ → @aziz
ssh-l03 | ssh | budi | 10.24.10.13 | 22 | aziz | ⚠ 'budi' tidak dikenal → admin
ssh-l04 | ssh | | 10.24.10.14 | | | ✗ port bukan angka
```

Kolom `owner` pada preview menampilkan **pemilik hasil resolusi**
(kosong = admin; `aziz` = @aziz; `budi` = admin + warning).

Response: `{ rows: [...], total, valid, invalid, warnings[] }`. Tidak ada
yang ditulis ke DB.

**`POST /api/admin/gateways/import/commit`** — JSON body
`{ rows: [ {row: {...}, } ] }`, memakai baris yang sudah lolos preview
(tetap divalidasi ulang di server).

Response: `{ created: [...], failed: [...], summary: {...} }`.

#### Format file

**JSON** — array of objects, atau `{ "gateways": [...] }`.

**CSV** — header row, delimiter `,`, satu tabel.

**XLSX multi-tab** — tiap sheet adalah sekumpulan gateway.
- Nama sheet dipakai sebagai **petunjuk tipe**: dicocokkan case-insensitive
  ke kunci tipe (`ssh`, `rdp`, …) atau labelnya (`SSH Gateway`, …).
- Kalau baris punya kolom `type` sendiri, kolom itu yang menang.
- Sheet yang namanya tidak dikenali → semua barisnya wajib punya kolom
  `type`, kalau tidak → sheet itu dilaporkan error di preview.

#### Pemetaan kolom

Kolom dasar (dipakai di semua tipe):

| Kolom file | Field |
|---|---|
| `name` | `name` (wajib) |
| `type` | `gateway_type` (wajib, kecuali diambil dari nama sheet) |
| `subtype` | `subtype` |
| `description` | `description` |
| `host` | `host` (wajib) |
| `port` | `port` |
| `login_username` | `login_username` |
| `credential_type` | `credential_type` |
| `credential_secret` | `credential_secret` (opsional) |
| `connection_uri` | `connection_uri` |
| `owner` | username pemilik (lihat "Penentuan pemilik" di bawah) |
| `status`, `is_active` | opsional |

Kolom field khas per tipe dipetakan ke `meta` sesuai tabel di atas
(mis. `engine` → `meta.engine`). Kolom `meta` tambahan juga diterima
sebagai JSON mentah (kolom `meta`) dan digabung.

Baris tanpa `credential_secret` → server generate acak (dan hasilnya
**tidak** dikembalikan; owner ambil sendiri lewat reveal).

#### Penentuan pemilik

Kolom `owner` (nama kolom alternatif yang diterima: `owner_username`,
`username`) menentukan siapa pemilik gateway hasil import:

| Isi kolom `owner` | Pemilik | Perilaku |
|---|---|---|
| kosong | **Admin yang meng-import** | Gateway milik admin. Admin bisa membagikannya ke user lewat aksi "Bagikan" seperti gateway miliknya sendiri. |
| username yang **ada** di sistem | **User tersebut saja** | Sepenuhnya milik user itu — identik dengan gateway yang ia buat sendiri. Admin **bukan** pemilik: tidak bisa edit, hapus, maupun share dari sisi "pemilik". Admin tetap bisa reset kredensial dan cabut sesi (itu jalur admin, bukan jalur pemilik). |
| username yang **tidak ada** di sistem | **Admin** (fallback) | Baris tetap diimpor, dengan **warning** di laporan: "username tidak dikenal, fallback ke admin". Bukan error — import tidak gagal. |

Konsekuensi "murni milik user itu": baris yang diimpor untuk `@aziz` akan
tampil di halaman gateway miliknya dengan aksi owner penuh (edit, share,
hapus), dan **tidak** akan muncul sebagai "gateway milik admin" — meski
dibuat melalui akun admin.

Tidak ada konsep "dimiliki bersama" — satu gateway selalu punya tepat satu
owner. Kalau butuh akses untuk orang lain, owner itu yang melakukan share.

Di laporan hasil import (per baris) ada `owner_resolved`, plus warning
bila terjadi fallback ke admin.

#### Batas & keamanan

- Ukuran file maks **5 MB**, maks **5000 baris** per import.
- Import admin membuat gateway **untuk user lain** → `service.create()`
  perlu parameter `actor_id` supaya audit mencatat admin sebagai aktor,
  bukan owner.
- File import boleh berisi secret → UI diberi peringatan eksplisit,
  dan tidak pernah di-cache browser.
- Preview tidak menulis apa pun; commit menulis semua baris yang lolos.

### Export

**Admin** — `GET /api/admin/gateways/export?format=json|csv|xlsx&type=&owner=`
(metadata saja, **tanpa** secret — admin tidak punya jalur baca secret
gateway orang lain). Filter `type`/`owner` mengikuti filter tabel yang
sedang aktif.

**Owner** — `GET /api/gateways/export?format=json|csv|xlsx&type=&include_secret=true`
Hanya gateway milik caller. `include_secret=true` menyertakan kolom
`credential_secret` (plaintext hasil dekripsi) — hanya untuk gateway
sendiri.

Format:
- **JSON** — array of objects.
- **CSV** — satu tabel, kolom union dari seluruh tipe.
- **XLSX** — **multi-tab: satu sheet per tipe gateway** (nama sheet =
  label tipe), sesuai permintaan "excel multi tab".

Semua export mengembalikan `Content-Disposition: attachment` + filename
bertimestamp.

### Audit log

Aksi baru di `models.py`:
- `AUDIT_IMPORT = "import"` — detail: jumlah baris, admin sebagai aktor.
- `AUDIT_EXPORT = "export"` — detail: format, jumlah baris, apakah
  secret disertakan.
- `AUDIT_RESET_BY_ADMIN` (sudah ada) — detail diperluas: "random" atau
  "custom", plus `credential_reset_by` tetap diisi.

### Frontend — halaman admin

Tabel yang ada diberi checkbox per baris (bulk select) dan toolbar:

```
[☐ 3 dipilih]  [Reset Kredensial]  [Import Massal]  [Export ▾]
```

- **Import Massal** → `GatewayImportDialog`: pilih file → upload preview →
  tabel hasil preview dengan error per baris → tombol "Import N baris
  valid" → laporan hasil (created/failed).
- **Reset Kredensial** (bulk) → `GatewayBulkResetDialog`: pilih acak atau
  secret tertentu → konfirmasi → laporan per gateway.
- **Export** → menu JSON / CSV / XLSX.

### Frontend — halaman user

- Tiap tipe punya tombol **Export** di header → export gateway tipe itu
  (JSON/CSV/XLSX), dengan checkbox "Sertakan secret" (hanya gateway sendiri).
- Dialog Kredensial (user) → "Putar" membuka sub-dialog acak/tentukan
  sendiri.
- Dialog Edit (per tipe) → field Kredensial aktif; isian secret
  diteruskan ke rotate (lihat "Update gateway oleh user").

## Verifikasi

- `tsc -b` di `sinf-auth/frontend` — wajib (banyak tipe baru
  `Record<..., ...>`).
- `pytest` di `sinf-auth/backend` — test baru: parser JSON/CSV/XLSX,
  preview vs commit, validasi baris, pemetaan kolom → `meta`, reset
  dengan secret custom (user & admin), export owner dengan/tanpa secret,
  dan **regresi: PUT tidak lagi bisa mengubah secret** +
  `credential_version` naik saat rotate.
- Cek manual: 7 route tipe terbuka, tiap dialog hanya punya field
  relevan, import 200 baris XLSX multi-tab → preview benar → commit →
  gateway muncul, export JSON/CSV/XLSX sesuai format, reset acak vs
  custom dari user & admin, sesi lama mati setelah reset.

## Deploy

`requirements.txt` backend bertambah:

```
openpyxl==3.1.5
python-multipart==0.0.20
```

→ image backend **harus rebuild** (bukan restart container). Kalau image
dipakai bersama untuk FE (satu container), FE tidak terpengaruh — SheetJS
tidak dipakai sama sekali.
