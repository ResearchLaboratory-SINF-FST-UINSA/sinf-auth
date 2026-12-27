# PRD Final v1.0: Modul Service Form, App Deployment

**Produk:** SINF Gate, modul `service_form`
**Halaman:** `/forms/app-deployment`
**Status:** Final v1.0, siap implementasi
**Riwayat:** v0.1 (draft awal), v0.2 (revisi standar health check dan kebijakan), v1.0 (keputusan final)

---

## 1. Ringkasan

Form App Deployment adalah satu record untuk setiap aplikasi, dari proyek dimulai sampai aplikasi di-suspend dan diarsipkan. Record ini menghubungkan GitHub organisasi `labsifst`, database, Silo, Portainer, Cloudflare Tunnel, Vault, dan Keycloak.

Sistem mencatat asal proyek, menyiapkan repo dan resource, mengalokasikan port dan subdomain otomatis, memantau kesehatan frontend dan backend, serta mengatur masa aktif aplikasi.

**Prinsip utama:**
1. Satu record, dua tahap: inisiasi lalu pengajuan deploy.
2. Sistem tidak menghapus resource secara otomatis. Penghapusan selalu manual oleh admin.
3. Semua rahasia (kunci enkripsi, token, dan kredensial admin database) disimpan di Vault, bukan di database aplikasi.
4. Setiap perubahan penting tercatat dan dapat dilacak.

---

## 2. Tujuan dan Non-Tujuan

**Tujuan**
1. Mencatat proyek dari awal sampai aplikasi selesai dalam satu record.
2. Nama repo menunjukkan kategori, kode MK, dan tahun proyek.
3. Alokasi host port dan subdomain otomatis, termasuk record Cloudflare Tunnel.
4. Database dan bucket Silo dibuat per proyek dengan kredensial terpisah.
5. Env private terenkripsi dan tidak terlihat admin.
6. Masa aktif diatur lewat notifikasi, perpanjangan, dan suspend.
7. Pemantauan kesehatan frontend dan backend sesuai standar health check.
8. Versioning untuk record, env, dan deployment.

**Non-tujuan**
- Penghapusan resource otomatis oleh sistem.
- Pengujian formal sebagai bagian scope. Lihat bagian 23.
- Pengelolaan SMTP server atau layanan eksternal lain. Sistem hanya menyimpan kredensialnya.
- Monitoring performa detail. Cukup status kesehatan dan notifikasi.

---

## 3. Stakeholder dan Peran

| Peran | Hak utama |
|---|---|
| Pemohon | Membuat dan melengkapi proyek, mengajukan perpanjangan. Default sebagai ketua kelompok |
| Ketua kelompok | Sama dengan pemohon untuk urusan kelompok, termasuk mengeluarkan anggota |
| Anggota kelompok | Melihat proyek dan menerima notifikasi |
| Dosen pembimbing | Persetujuan tahap pertama untuk Tugas Mata Kuliah dan perpanjangan tahap pertama |
| Aslab | Memakai akun demo untuk QC |
| Admin (2 orang) | Konfigurasi sistem, persetujuan tahap kedua, eksekusi deploy, always-active, penghapusan manual, input data lama, rollback |
| Ketua Lab, Sekretaris Prodi, Ketua Prodi | Melihat rekap dan laporan |
| Auditor | Melihat riwayat dan audit log |

Role dikelola di Keycloak.

---

## 4. Kategori, Skema, dan Kepemilikan

- **Kategori:** Tugas Mata Kuliah, Penelitian, Praktikum, Proyek Mandiri.
- **Skema:** Individu atau Kelompok.
- **Pemohon:** pemilik record. Untuk kelompok, pemohon menjadi ketua kelompok secara default. Admin dapat mengganti ketua kelompok.
- **Batas anggota kelompok:** 20 orang, termasuk ketua kelompok.
- **Kode MK:** wajib untuk Tugas, Penelitian, dan Praktikum. Tidak tampil untuk Proyek Mandiri.

---

## 5. Pemetaan Role

**Internal Kampus:** Mahasiswa, Dosen, Dosen Mata Kuliah, Asisten Dosen, Asisten Laboratorium, Laboran, Staff Laboratorium, Ketua Laboratorium, Sekretaris Prodi, Ketua Prodi, Auditor, Asesor, Admin.

**Eksternal:** Alumni, Peserta Eksternal, Laboran Eksternal, Tamu Umum.

Pilihan target pengguna pada form menggunakan dua kelompok ini.

---

## 6. Penamaan Repo

Format untuk semua kategori:

```
[kategori]-[kodemk]-[nama_aplikasi]-[team|individual]-[tahun]
```

| Kategori | Prefix | Contoh |
|---|---|---|
| Tugas Mata Kuliah | `tugas` | `tugas-if2301-inventaris-lab-team-2026` |
| Penelitian | `penelitian` | `penelitian-if2301-edutrack-individual-2026` |
| Praktikum | `praktikum` | `praktikum-if2301-simlab-team-2026` |
| Proyek Mandiri | `mandiri` (tanpa kodemk) | `mandiri-edutrack-individual-2026` |

**Aturan:**
- Slug huruf kecil. Spasi menjadi tanda hubung. Karakter khusus dibuang.
- Nama aplikasi dibatasi 30 karakter pada slug.
- Jika nama bentrok di organisasi `labsifst`, tambahkan suffix `-2`, `-3`, dan seterusnya.
- Proyek Mandiri tidak memakai bagian kodemk.

---

## 7. Form Tahap 1: Inisiasi Proyek

### 7.1 Identitas dan asal

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Kategori | Radio | Ya | Lihat bagian 4 |
| Skema | Radio | Ya | Individu / Kelompok |
| Kode MK | Searchable dropdown | Kondisional | Dari tabel `course_codes` (bagian 27). Wajib untuk Tugas, Penelitian, Praktikum |
| Anggota kelompok | Multi-select akun SINF Gate | Kondisional | Wajib jika Kelompok. Minimal 2, maksimal 20 termasuk pemohon |
| Dosen pembimbing | Select | Kondisional | Wajib untuk Tugas Mata Kuliah |
| Tahun proyek | Number | Ya | Otomatis tahun berjalan |

### 7.2 Informasi dasar

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Nama aplikasi | Text | Ya | Maksimal 100 karakter |
| Tujuan utama | Textarea | Ya | 2–3 kalimat |
| Target pengguna | Multi-select | Ya | Internal Kampus / Eksternal sesuai bagian 5 |
| Estimasi pengguna aktif | Radio | Ya | < 50 / 50–200 / > 200. Menentukan preset resource |
| Manfaat | Daftar poin | Ya | Minimal 1 poin |
| Fitur utama | Daftar poin | Ya | 3–5 poin |
| Tanggal mulai deploy | Datetime WIB | Ya | Lihat aturan tanggal di bawah |
| Tanggal selesai deploy | Datetime WIB | Ya | Harus setelah tanggal mulai, maksimal 12 bulan dari tanggal mulai |
| Deadline | Datetime WIB | Ya | Tampil WIB, disimpan UTC |

**Aturan tanggal mulai:**
- Pemohon: boleh mundur maksimal 1 bulan dari hari ini.
- Admin: boleh mundur maksimal 2 tahun (untuk input data lama).
- Semua pengguna: boleh maju maksimal 3 bulan dari hari ini.

**Aturan tanggal selesai:** maksimal 12 bulan dari tanggal mulai, kecuali aplikasi ditandai always-active oleh admin.

### 7.3 Repository

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Sumber repo | Radio | Ya | Buat repo baru di `labsifst` / Fork repo pribadi |
| Username GitHub pemohon | Text | Kondisional | Wajib untuk buat repo baru, untuk undangan collaborator |
| Link repo | URL | Kondisional | Wajib untuk fork. Sistem mengecek akses collaborator `labsifst` |
| Branch deployment | Text | Ya | Default `main` |
| Nama repo | Read-only | Otomatis | Preview sesuai bagian 6 |

### 7.4 Database dan storage

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Database | Multi-select | Tidak | PostgreSQL / MySQL / MariaDB |
| Storage | Multi-select | Tidak | Silo (direkomendasikan) / MinIO |
| Nama database dan user | Read-only | Kondisional | Prefix `db-[namarepo]` |
| Nama bucket | Read-only | Kondisional | Muncul jika Silo atau MinIO dipilih |

**Output tahap 1:** status berpindah sesuai bagian 9. Setelah persetujuan selesai, sistem membuat repo, database, dan bucket.

---

## 8. Persetujuan

**Kondisi saat ini:** persetujuan aktif hanya untuk Tugas Mata Kuliah.

**Alur:**
1. Pemohon mengajukan tahap 1.
2. Dosen pembimbing menerima notifikasi dan menyetujui atau menolak.
3. Jika disetujui, permintaan diteruskan ke admin.
4. Admin menyetujui. Sistem membuat repo, database, dan bucket.
5. Penolakan di tahap mana pun menghasilkan status `Ditolak` dengan alasan. Pemohon dapat mengajukan ulang.

**Pengaturan per kategori di UI admin:**

| Parameter | Pilihan | Default |
|---|---|---|
| Persetujuan aktif | Ya / Tidak | Ya untuk Tugas, Tidak untuk lainnya |
| Tahap persetujuan | Dosen pembimbing → Admin / Admin saja / Dosen pembimbing saja | Dosen pembimbing → Admin |
| Batas respons | Hari | 7 hari |
| Pengingat | Jumlah dan interval | 1 pengingat pada hari ke-3 |
| Jika tidak direspons | Eskalasi ke admin / Lewati / Batalkan | Eskalasi ke admin |
| Penolakan | Alasan wajib | Ya |
| Ajukan ulang setelah ditolak | Ya / Tidak | Ya |

---

## 9. Status dan Siklus Hidup

```
Draft
  → Menunggu Persetujuan → Ditolak (bisa diajukan ulang)
  → Repo Ready (repo, database, dan bucket siap)
  → Ready to Deploy (tahap 2 lengkap, sudah diajukan)
  → Deploying → Deployed
                  → Suspended (otomatis setelah masa aktif habis)
                  → Archived (ditandai admin)
```

| Status | Arti | Pemicu |
|---|---|---|
| Draft | Record disimpan, belum diajukan | Simpan manual |
| Menunggu Persetujuan | Menunggu dosen pembimbing atau admin | Submit tahap 1 |
| Ditolak | Ditolak dengan alasan | Penolakan |
| Repo Ready | Repo dan resource siap | Persetujuan selesai |
| Ready to Deploy | Tahap 2 lengkap | Ajukan deploy |
| Deploying | Eksekusi ke Portainer | Admin atau sistem |
| Deployed | Container berjalan | Deploy sukses |
| Suspended | Container dihentikan, subdomain nonaktif | Otomatis setelah masa aktif habis |
| Archived | Data tetap ada, container dan tunnel tidak aktif | Admin |

Status kesehatan dipisah dari status deployment (lihat bagian 11).

**Kegagalan deploy:**
- Sistem mencoba ulang otomatis 3 kali dengan jeda 1, 5, dan 15 menit.
- Jika tetap gagal, status kembali ke `Ready to Deploy`.
- Admin, pemohon, dan seluruh anggota kelompok menerima notifikasi berisi penyebab kegagalan.

**Perubahan setelah Deployed:** perubahan tahap 2 atau env mengembalikan status ke `Ready to Deploy` dan membutuhkan persetujuan admin.

---

## 10. Form Tahap 2: Lengkapi dan Ajukan Deploy

### 10.1 Spesifikasi teknis

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Arsitektur | Radio | Ya | Single app / Frontend + backend / Tambah worker atau cron |
| Metode build | Radio | Ya | Dockerfile / docker-compose.yml / Nixpacks / Static |
| Lokasi file build | Text | Ya | Contoh `./Dockerfile`. Dicek keberadaannya di branch |
| Internal container port | Number | Ya | 1–65535. Diisi per service |
| Health URL dan path | Lihat bagian 11 | Ya | Diisi per service |
| Persistent volume | Toggle + path + kapasitas | Tidak | Untuk upload file lokal |
| Preset resource | Otomatis | Ya | Dari estimasi pengguna, bagian 12 |

### 10.2 Subdomain dan domain

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Subdomain | Text | Ya | Huruf kecil, angka, tanda hubung. Preview `https://[subdomain].sinflab.my.id` |
| Custom domain | Text | Tidak | Lihat bagian 14 |
| Host port | Read-only | Otomatis | Dialokasikan sistem, bagian 13 |
| Status tunnel | Read-only | Otomatis | Record Cloudflare dibuat via API |

### 10.3 Environment

Lihat bagian 15.

### 10.4 Kredensial demo

| Field | Tipe | Wajib | Aturan |
|---|---|---|---|
| Username / email demo | Text | Ya | Untuk QC |
| Password demo | Password | Ya | Disimpan terenkripsi dengan mekanisme yang sama dengan env private |
| Catatan demo | Textarea | Tidak | Data uji dan langkah pengujian |

### 10.5 Catatan admin

Catatan khusus, cronjob, folder upload, dan port tambahan. Tidak wajib.

### 10.6 Kepatuhan

Checkbox wajib sebelum submit:
1. Repo dibuat atau di-fork di `labsifst`.
2. Tidak ada kredensial hardcode di Git.
3. Aplikasi di-suspend setelah masa aktif habis, kecuali ditandai always-active oleh admin.
4. Data demo di-reset setelah 1 hari.
5. Endpoint health tidak memerlukan login dan tidak melakukan redirect.
6. Aplikasi memakai SSO SINF Gate via Keycloak.

**Output tahap 2:** status `Ready to Deploy`. Setelah deploy berhasil, status `Deployed`.

---

## 11. Standar Health Check

Mengikuti dokumen Standar Health Check SINF Gate. Setiap service memiliki health check sendiri.

**Data per service:**

| Field | Contoh | Aturan |
|---|---|---|
| Health URL | `http://app-frontend:3000` | Harus dapat dijangkau dari container backend |
| Health path | `/health` | Path lengkap |
| Timeout | 5000 ms | Rentang 500–120000 ms |

**Pemetaan hasil probe:**

| Hasil | Label |
|---|---|
| TCP gagal | Mati |
| HTTP 200–399 | Online |
| HTTP 400–599 atau timeout | Gangguan |
| Belum pernah dicek | Belum dicek |
| Diatur admin | Maintenance (menang atas probe) |
| Diatur admin | Info (tidak memengaruhi status) |

**Agregasi untuk aplikasi multi-service:**
- Status utama aplikasi ditentukan dari **backend**.
- Frontend Gangguan atau Mati sementara backend Online: aplikasi ditampilkan **Gangguan**, dengan keterangan frontend.
- Backend Mati: aplikasi ditampilkan **Mati**, terlepas dari frontend.
- Setiap service tetap ditampilkan terpisah di halaman detail.

**Interval probe:** setiap 5 menit, dapat diubah admin.

**Aturan tambahan:**
- Perubahan dari Online ke Gangguan atau Mati memicu notifikasi ke admin dan pemohon.
- Maintenance hanya diatur admin dengan pesan dan jadwal. Aplikasi tidak boleh memicunya.

---

## 12. Preset Resource

Nilai default yang dapat diubah admin:

| Estimasi pengguna | RAM | CPU |
|---|---|---|
| < 50 | 512 MB | 0.5 |
| 50–200 | 1 GB | 1 |
| > 200 | 2 GB | 2 |

Preset berlaku untuk setiap container (frontend, backend, worker). Admin dapat menyesuaikan nilai ini di UI konfigurasi.

---

## 13. Port, Subdomain, dan Jaringan

- **Range host port:** 20000–49151, dapat diubah admin. Setiap alokasi dicatat di tabel `port_allocations`.
- **Port tetap terikat** saat status Suspended, agar reaktivasi cepat dan subdomain tidak berpindah.
- **Port dilepas** saat status Archived.
- **Subdomain** dicek ketersediaannya real-time di database dan Cloudflare API. Subdomain yang sudah dipakai tidak bisa dipakai proyek lain, termasuk saat Suspended.
- **Record Cloudflare Tunnel** dibuat saat deploy dan dihapus saat suspend, sehingga subdomain tidak aktif. Penghapusan resource lain tetap manual.
- **Health URL** harus dapat dijangkau dari container backend. Validasi dilakukan saat tahap 2. Jika gagal, deploy tidak dilanjutkan.
- Aplikasi berjalan di satu host Docker standalone yang dikelola Portainer.

---

## 14. Domain dan CORS

**Domain default:** `*.sinflab.my.id`.

**Custom domain:**
- Pemohon mengisi domain. Admin menyetujui.
- Kepemilikan diverifikasi dengan record DNS TXT.
- Domain diarahkan ke tunnel dengan CNAME.
- Domain tidak boleh bentrok dengan domain lain di sistem.

**CORS:**
- Default menolak lintas origin.
- Pemohon mendaftarkan daftar origin yang diizinkan.
- Origin di luar `sinflab.my.id` harus termasuk custom domain yang disetujui.
- Wildcard `*` tidak diizinkan jika aplikasi memakai kredensial.
- Perubahan CORS membutuhkan redeploy.

---

## 15. Environment Variables

### 15.1 Blok 1: Terkelola sistem (terlihat admin)

`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `APP_URL`, `HOST_PORT`, `S3_ENDPOINT`, `S3_BUCKET`.

### 15.2 Blok 2: Private (terenkripsi, tidak terlihat admin)

- Input KEY dan VALUE, dapat diimpor dari `.env`. File impor dihapus setelah diproses.
- Nilai dienkripsi sebelum disimpan (lihat bagian 16).
- Admin hanya melihat KEY dan status `••••••••`.
- Pemohon dan anggota kelompok dapat mengganti atau menghapus nilai, tetapi tidak dapat melihat nilai lama.
- Nilai di-inject ke Portainer saat deploy atau restart. Nilai tidak pernah dikirim balik ke frontend.

### 15.3 Versioning env

Setiap perubahan KEY membuat versi baru. Versi menyimpan waktu, pelaku, dan daftar KEY yang berubah. Admin hanya melihat metadata versi.

---

## 16. Manajemen Rahasia dengan Vault

**Keputusan:** kunci enkripsi dan seluruh rahasia disimpan di HashiCorp Vault, terpisah dari database aplikasi.

**Yang disimpan di Vault:**
- Master key untuk envelope encryption.
- Token GitHub App.
- Token Portainer.
- Token Cloudflare API.
- Kredensial SMTP sistem.
- Kredensial admin untuk koneksi ke server database dan Silo.
- Kredensial database dan S3 per proyek (dibuat sistem, dicatat referensinya di database aplikasi).

**Mekanisme enkripsi:**
- Envelope encryption: setiap nilai env private dienkripsi dengan data key. Data key dienkripsi dengan master key di Vault.
- Ciphertext menyimpan `key_id` dan versi kunci, sehingga rotasi tidak merusak data lama.
- Rotasi master key dilakukan admin dengan proses re-encrypt terjadwal.
- Algoritma: AES-256-GCM.

**Akses:**
- Hanya service backend yang memiliki policy untuk membaca master key dan secret yang diperlukan.
- Admin tidak mendapat akses baca ke master key atau nilai env private.
- Setiap akses ke Vault dicatat di audit log Vault.
- Autentikasi backend ke Vault memakai AppRole dengan secret ID yang dirotasi berkala.

**Database aplikasi** hanya menyimpan ciphertext, `key_id`, dan referensi ke path Vault. Tidak ada nilai rahasia dalam bentuk plaintext.

---

## 17. Koneksi Database dan Storage

### 17.1 Pengaturan koneksi oleh admin

Admin dapat memasukkan pengaturan koneksi server database melalui UI konfigurasi:
- Host (dapat berada di host yang sama atau berbeda dengan host Docker).
- Port.
- Nama user admin database.
- Password admin database, disimpan di Vault.
- Opsi SSL.

Sistem melakukan uji koneksi sebelum pengaturan disimpan. Perubahan koneksi dicatat di audit log.

### 17.2 Provisioning per proyek

- Satu server database untuk semua proyek.
- Setiap proyek mendapat user baru dengan hak hanya pada database miliknya.
- Tidak ada akses root atau akses ke database proyek lain.
- Nama user dan database dengan prefix `db-[namarepo]`.
- Password dibuat otomatis, disimpan di Vault, dan tidak pernah ditampilkan di UI admin.

### 17.3 Silo

- Silo berada di VM terpisah dan dikonfigurasi admin dengan pola yang sama seperti database.
- Satu bucket per proyek.
- Kredensial dengan prefix `s3-[namarepo]`, hanya dapat mengakses bucket miliknya.

---

## 18. Manajemen Anggota dan Kredensial

**Pemicu:** admin atau ketua kelompok mengeluarkan anggota.

**Alur:**
1. Anggota dihapus dari record.
2. Akses collaborator GitHub anggota dicabut otomatis melalui API.
3. Sistem membuat ulang kredensial database dan S3 untuk proyek.
4. Kredensial lama dicabut.
5. Env terkelola dan private yang memuat kredensial diperbarui sebagai versi baru.
6. Aplikasi di-restart atau di-redeploy otomatis agar memakai kredensial baru.
7. Health check diverifikasi setelah restart.
8. Notifikasi dikirim ke anggota yang masih terdaftar, admin, dan pemohon.

**Batasan:**
- Sistem tidak menghapus resource.
- Anggota yang dikeluarkan tidak menerima kredensial baru.
- Jika ketua kelompok dikeluarkan, admin menetapkan ketua baru sebelum proses dilanjutkan.

---

## 19. Environment Demo

- Wajib untuk setiap proyek.
- Data demo di-reset setiap 1 hari ke data awal sistem.
- **Seed:** pada tahap 1, sistem membuat database demo terpisah dari database utama. Pada tahap 2, pemohon dapat mengunggah file SQL seed (opsional). Reset menjalankan ulang seed. Jika tidak ada seed, reset menghapus data lalu menjalankan migrasi awal.
- Reset dijadwalkan setiap 24 jam sejak perubahan data demo terakhir.
- Reset tidak menyentuh database produksi dan dicatat di audit log.
- Kredensial demo terlihat oleh admin, aslab, dan dosen pembimbing untuk keperluan QC.

---

## 20. Masa Aktif, Perpanjangan, dan Always-Active

**Notifikasi sebelum suspend:** dikirim H-3 sebelum tanggal selesai, ke email pemohon atau seluruh anggota kelompok. Waktu dapat diatur admin.

**Perpanjangan:**
- Bersifat **kumulatif**. Total perpanjangan untuk satu proyek maksimal 14 hari.
- Pemohon atau ketua kelompok mengajukan jumlah hari dan alasan.
- Persetujuan berurutan: **dosen pembimbing**, lalu **admin**.
- Jika salah satu menolak, permintaan ditutup. Pemohon dapat mengajukan ulang selama total belum melebihi 14 hari.
- Sisa perpanjangan ditampilkan di record.

**Suspend:**
- Terjadi otomatis setelah tanggal selesai dan perpanjangan yang disetujui habis.
- Container dihentikan dan record Cloudflare Tunnel dihapus.
- Repo, database, bucket, env, dan port tetap ada.

**Always-active:**
- Hanya admin yang dapat menandai aplikasi.
- Aplikasi tidak di-suspend selama status ini aktif.
- Perubahan dicatat di audit log beserta alasannya.

---

## 21. Versioning

| Entitas | Yang diversi | Tampilan |
|---|---|---|
| Record proyek | Setiap perubahan tahap 1 dan 2 | Riwayat dengan pelaku dan waktu. Diff untuk field non-rahasia |
| Env | Setiap perubahan KEY | Metadata versi. Nilai tetap terenkripsi |
| Deployment | Branch, commit SHA, waktu, hasil, log ringkas | Riwayat deploy |
| Kredensial | Setiap rotasi | Tanggal dan pemicu rotasi. Tanpa nilai |

**Rollback:**
- Hanya admin yang dapat melakukan rollback.
- Rollback tidak menghapus riwayat. Sistem membuat versi baru yang isinya sama dengan versi tujuan.
- Rollback env membutuhkan redeploy.

---

## 22. Penghapusan Resource

- Sistem tidak menghapus resource secara otomatis.
- Admin memilih resource tertentu (repo, database, bucket, subdomain, container, record Cloudflare) dan menghapusnya melalui UI atau endpoint.
- Penghapusan memerlukan konfirmasi dua langkah dan dicatat di audit log.

---

## 23. Pengujian

Pengujian formal tidak termasuk dalam scope sesuai keputusan. Sebagai minimum sebelum rilis, admin melakukan pemeriksaan manual:
- Alur deploy dari tahap 1 sampai Deployed dengan satu proyek uji.
- Enkripsi dan dekripsi env private, serta rotasi kredensial setelah anggota dikeluarkan.

---

## 24. Data Form Lama

- Admin memasukkan data lama melalui UI yang sama dengan validasi yang sama.
- Tanggal mulai boleh mundur sampai 2 tahun.
- Record diberi penanda `imported`.
- Tidak ada pembuatan repo atau resource otomatis untuk data lama, kecuali admin memintanya.

---

## 25. Notifikasi

| Event | Penerima |
|---|---|
| Draft pertama dibuat | Pemohon, admin |
| Menunggu persetujuan | Dosen pembimbing, lalu admin |
| Disetujui atau ditolak | Pemohon, anggota (jika kelompok), admin |
| Ajukan deploy | Admin |
| Deploy sukses | Pemohon, anggota, admin |
| Deploy gagal | Pemohon, anggota, admin |
| Health Gangguan atau Mati | Admin, pemohon |
| Sebelum suspend (H-3) | Pemohon atau seluruh anggota |
| Perpanjangan diajukan, disetujui, ditolak | Pemohon, anggota, pemberi persetujuan |
| Suspend | Pemohon, anggota, admin |
| Archive | Pemohon, anggota, admin |
| Anggota dikeluarkan | Anggota yang masih terdaftar |
| Kredensial diperbarui | Anggota yang masih terdaftar, admin |
| Rollback | Pemohon, admin |

Semua email dikirim ke alamat yang terdaftar di SINF Gate.

---

## 26. Hak Akses

| Aksi | Pemohon | Ketua kelompok | Anggota | Dosen pembimbing | Aslab | Admin |
|---|---|---|---|---|---|---|
| Buat proyek | Ya | Ya | Tidak | Ya | Ya | Ya |
| Edit tahap 1 dan 2 | Ya | Ya | Tidak | Tidak | Tidak | Ya |
| Setujui tahap pertama | Tidak | Tidak | Tidak | Ya | Tidak | Ya |
| Setujui tahap kedua | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
| Lihat env terkelola | Ya | Ya | Ya | Tidak | Tidak | Ya |
| Lihat nilai env private | Tidak | Tidak | Tidak | Tidak | Tidak | Tidak |
| Lihat kredensial demo | Ya | Ya | Ya | Ya | Ya | Ya |
| Keluarkan anggota | Tidak | Ya | Tidak | Tidak | Tidak | Ya |
| Ajukan perpanjangan | Ya | Ya | Tidak | Tidak | Tidak | Ya |
| Setujui perpanjangan | Tidak | Tidak | Tidak | Ya (tahap 1) | Tidak | Ya (tahap 2) |
| Set always-active | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
| Eksekusi deploy | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
| Hapus resource | Tidak | Tidak | Tidak | Tidak | Tidak | Ya (manual) |
| Rollback | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
| Konfigurasi koneksi DB dan Silo | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
| Input data lama | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |

Permission dasar berasal dari role di Keycloak. Aturan kepemilikan dan status ditegakkan di backend.

---

## 27. Sumber Data dan Kebijakan Lain

**Kode MK:** tabel `course_codes` diisi admin melalui impor CSV. Setiap perubahan dicatat.

**Lisensi dan kepemilikan kode:**
- Kode tetap milik pemohon atau tim.
- Organisasi `labsifst` menyediakan hosting dan pemeliharaan.
- Pemohon memberikan izin non-eksklusif kepada lab untuk menyimpan, men-deploy, dan menampilkan aplikasi selama masa aktif.
- Publikasi hasil penelitian mengikuti aturan masing-masing.

**Fork repo private:** GitHub App membutuhkan akses baca ke repo private. Hasil fork tetap private. Sistem memvalidasi akses sebelum fork dan menampilkan pesan jelas jika gagal.

**Ketersediaan admin:**
- Dua admin dengan akses penuh.
- Target respons admin 2 hari kerja.
- Notifikasi yang belum dibaca dalam 2 hari kerja dikirim ulang ke admin kedua.

---

## 28. Persyaratan Non-Fungsional

- **Keamanan:** TLS untuk semua komunikasi. Enkripsi at rest untuk env dan kredensial. Audit log untuk aksi penting. Rate limit pada pengecekan subdomain.
- **Zona waktu:** tampilan WIB (Asia/Jakarta), penyimpanan UTC.
- **Idempotensi:** pembuatan repo, database, bucket, dan record Cloudflare tidak boleh duplikat jika permintaan diulang.
- **Retry:** backoff untuk API eksternal (GitHub, Portainer, Cloudflare, Vault).
- **Kapasitas:** minimal 50 proyek aktif secara bersamaan.
- **Responsif:** form dapat dipakai di mobile.

---

## 29. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Kebocoran rahasia dari Vault | Tinggi | Policy minimal, AppRole dengan secret ID dirotasi, audit log Vault |
| Kredensial baru tidak sampai ke container | Tinggi | Restart otomatis dan verifikasi health setelah rotasi |
| Tidak ada pengujian formal | Tinggi | Pemeriksaan manual minimal (bagian 23) |
| Port habis | Sedang | Range 20000–49151 dengan monitoring penggunaan |
| Aplikasi lupa dimatikan | Sedang | Notifikasi H-3 dan suspend otomatis |
| Ketergantungan pada Vault | Sedang | Backup dan prosedur unseal terdokumentasi |
| Admin bottleneck | Sedang | Dua admin dan eskalasi |
| Health URL tidak terjangkau | Sedang | Validasi tahap 2 dan status Gangguan |

---

## 30. Asumsi

- Frontend dan backend berjalan di satu host Docker standalone yang dikelola Portainer.
- Server database dan Silo dapat berada di host yang sama atau di VM terpisah, dan admin mengatur koneksinya.
- Cloudflare Tunnel sudah berjalan dan dapat dikelola lewat API.
- Keycloak sudah tersedia dan role SINF Gate sudah tersinkron.
- Vault sudah tersedia atau akan disiapkan sebelum implementasi dimulai.
- Mahasiswa memiliki akun GitHub yang dapat diundang.

---

## 31. Metrik Keberhasilan

- Waktu dari tahap 2 diajukan sampai Deployed di bawah 1 hari kerja.
- Tidak ada port atau subdomain yang dialokasikan manual.
- Tidak ada kebocoran nilai env private atau kredensial di database aplikasi.
- Seluruh aplikasi yang melewati masa aktif berstatus Suspended.
- Pencabutan akses GitHub dan rotasi kredensial berhasil untuk setiap anggota yang dikeluarkan.

---

## 32. Hal yang Masih Perlu Ditentukan Saat Implementasi

Hal-hal berikut tidak mengubah arsitektur, tetapi perlu diisi sebelum rilis:

1. Nilai final preset resource (bagian 12) setelah admin mengecek kapasitas host.
2. Daftar `course_codes` pertama untuk diimpor.
3. Prosedur unseal dan backup Vault.
4. Pemilihan GitHub App atau token fine-grained untuk integrasi GitHub.
5. Template email untuk setiap notifikasi di bagian 25.



CREATE TABLE "course_codes" (
    "code"	VARCHAR(512),
    "name"	VARCHAR(512)
);

INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121101', 'Pemrograman Dasar');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121102', 'Manajemen dan Organisasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121103', 'Matematika Diskrit');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121104', 'Konsep Sistem Informasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN121101', 'Bahasa Indonesia');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN121102', 'Pancasila');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN121103', 'Kewarganegaraan');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN121104', 'Pengantar Studi Islam');
INSERT INTO "course_codes" ("code", "name") VALUES ('FST121101', 'Integrasi Keilmuan Twin Tower');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121105', 'Basis Data');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121106', 'Aljabar Linear');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121107', 'Statistika');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121108', 'Algoritma dan Struktur Data');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN121105', 'Studi Al-Qur''an');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN121106', 'Studi Al-Hadis');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121109', 'Pemrograman Berorientasi Obyek');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121110', 'Basis Data Lanjut');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121111', 'Manajemen Sains');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121112', 'Rekayasa Perangkat Lunak');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121113', 'Arsitektur dan Organisasi Komputer');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121114', 'UI/UX Design');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121115', 'Technopreneurship');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121116', 'Manajemen Proses Bisnis');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121117', 'Mobile and Web Programming');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121118', 'Artificial Intelligent');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121119', 'Visualisasi Data');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121120', 'e-Business');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121121', 'Tata Kelola dan Audit TI');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121122', 'Keamanan Informasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121123', 'Software Quality Assurance');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121124', 'Enterprise Architect');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121125', 'Metodologi Penelitian');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121126', 'Manajemen Resiko');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121127', 'Big Data Analytics');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121128', 'Manajemen Layanan TI');
INSERT INTO "course_codes" ("code", "name") VALUES ('FST121201', 'Pemasaran Digital (Digital Marketing)');
INSERT INTO "course_codes" ("code", "name") VALUES ('FST121202', 'Manajemen Proyek (Project Management)');
INSERT INTO "course_codes" ("code", "name") VALUES ('FST121203', 'Keterampilan Komunikasi (Communication Skill)');
INSERT INTO "course_codes" ("code", "name") VALUES ('FST121204', 'Keterampilan Analitis (Analytical Skill)');
INSERT INTO "course_codes" ("code", "name") VALUES ('FST121205', 'Etika Profesional (Professional Ethics)');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121129', 'Etika Profesional');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121130', 'Manajemen Proyek');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121131', 'Knowledge Management');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121132', 'System Analysis and Design');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121233', 'Sociopreneurship');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121234', 'Teknologi Virtual Reality');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121235', 'Digital Creative');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121236', 'E Government');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121237', 'Socio Informatics');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121238', 'Deep Learning');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121239', 'Sistem Temu Kembali Informasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121240', 'Digital Forensik');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121241', 'Business Intelligence');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121242', 'Smart Village');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121243', 'Komunikasi Interpersonal');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121144', 'Internet of Things');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121145', 'Cloud Computing');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121146', 'Text Analytics');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121147', 'Publikasi Ilmiah');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121148', 'Kuliah Kerja Nyata (KKN)');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121150', 'IS Capstone Project');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121149', 'Skripsi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF121299', 'Data Mining');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125101', 'Pemrograman Dasar');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125102', 'Manajemen dan Organisasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125103', 'Matematika untuk Sistem Informasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125104', 'Konsep Sistem Informasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125105', 'Literasi Digital untuk Sistem Informasi');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125113', 'Pemrograman Mobile');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125114', 'Basis Data Lanjut');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125115', 'Rekayasa Kebutuhan Perangkat Lunak');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125116', 'Desain Antarmuka dan Pengalaman Pengguna');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125118', 'Sains Data');
INSERT INTO "course_codes" ("code", "name") VALUES ('SIF125119', 'Bisnis Digital');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN125101', 'Bahasa Indonesia');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN125102', 'Pancasila');
INSERT INTO "course_codes" ("code", "name") VALUES ('UIN125104', 'Pengantar Studi Islam');

saran tabel sesuaikan dengan kolom yang sudah ada
-- 1. Master mata kuliah
CREATE TABLE courses (
    id           BIGSERIAL PRIMARY KEY,
    course_code  VARCHAR(20)  NOT NULL UNIQUE,      -- kodemk, dipakai di nama repo
    name         VARCHAR(150) NOT NULL,
    credits      SMALLINT     CHECK (credits BETWEEN 0 AND 12),
    is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by   BIGINT       REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 2. Periode akademik
CREATE TABLE academic_terms (
    id             BIGSERIAL PRIMARY KEY,
    academic_year  VARCHAR(9) NOT NULL,              -- contoh: 2026/2027
    semester       SMALLINT   NOT NULL CHECK (semester IN (1, 2, 3)), -- 1 ganjil, 2 genap, 3 antara
    is_active      BOOLEAN    NOT NULL DEFAULT FALSE,
    UNIQUE (academic_year, semester)
);

-- 3. Mata kuliah yang dibuka pada periode tertentu
CREATE TABLE course_offerings (
    id          BIGSERIAL PRIMARY KEY,
    course_id   BIGINT      NOT NULL REFERENCES courses(id)        ON DELETE RESTRICT,
    term_id     BIGINT      NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
    class_name  VARCHAR(10) NOT NULL DEFAULT 'A',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, term_id, class_name)
);

-- 4. Dosen pengampu per offering
CREATE TABLE course_lecturers (
    id            BIGSERIAL PRIMARY KEY,
    offering_id   BIGINT      NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
    user_id       BIGINT      NOT NULL REFERENCES users(id)            ON DELETE RESTRICT,
    lecturer_role VARCHAR(20) NOT NULL CHECK (lecturer_role IN ('pengampu', 'koordinator')),
    assigned_by   BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    assigned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (offering_id, user_id)
);

-- 5. (Opsional) Catatan impor CSV
CREATE TABLE course_import_batches (
    id            BIGSERIAL PRIMARY KEY,
    file_name     VARCHAR(255) NOT NULL,
    total_rows    INTEGER      NOT NULL DEFAULT 0,
    success_rows  INTEGER      NOT NULL DEFAULT 0,
    failed_rows   INTEGER      NOT NULL DEFAULT 0,
    error_report  JSONB,
    imported_by   BIGINT       REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 6. Audit log khusus modul mata kuliah
CREATE TABLE course_audit_logs (
    id           BIGSERIAL PRIMARY KEY,
    entity       VARCHAR(30) NOT NULL,               -- course / offering / lecturer
    entity_id    BIGINT      NOT NULL,
    action       VARCHAR(20) NOT NULL,               -- create / update / delete / import
    actor_id     BIGINT      REFERENCES users(id) ON DELETE SET NULL,
    changes      JSONB,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_course_offerings_term   ON course_offerings(term_id);
CREATE INDEX idx_course_lecturers_user   ON course_lecturers(user_id);
CREATE INDEX idx_course_audit_entity     ON course_audit_logs(entity, entity_id);


Dwi Rolliawati, S.T., M.T.	197909272014032001	dwi_roll@uinsa.ac.id
Dr.Eng. Anang Kunaefi, S.Kom., M.Kom.	197911132014031001	akunaefi@uinsa.ac.id
Dr. Yusuf Amrozi, S.T., M.MT.	197607032008011014	yusuf.amrozi@uinsa.ac.id
Prof. Imas Maesaroh, M.Lib., Ph.D.	196605141992032001	""
Bayu Adhi Nugroho, Ph.D.	197905182014031001	bayu@uinsa.ac.id
Dr. Moch Yasin, S.Kom., M.Kom., M.B.A.	198808302014031001	moch.yasin@uinsa.ac.id
Dr. M. Khusnu Milad, S.T., M.MT.	197901292014031002	m.milad@uinsa.ac.id
Noor Wahyudi, S.Kom., M.Kom.	198403232014031002	n.wahyudi@uinsa.ac.id
Mujib Ridwan, S.Kom., M.T.	198604272014031004	mujibrw@uinsa.ac.id
Ahmad Yusuf, S.Kom., M.Kom.	199001202014031003	ahmadyusuf@uinsa.ac.id
Khalid, S.Kom., M.Kom.	197906092014031002	khalid@uinsa.ac.id
Dr. Achmad Teguh Wibowo, M.T.	198810262014031003	atw@uinsa.ac.id
Muhammad Andik Izzuddin, M.T.	198403072014031001	andik@uinsa.ac.id
Faris Mushlihul Amin, S.Kom., M.Kom.	198808132014031001	faris@uinsa.ac.id
Indri Sudanawati Rozas, S.Kom., M.Kom.	198207212014032001	indrisrozas@uinsa.ac.id
Dr. Ilham, S.Kom, M.Kom	198011082014031002	ilham@uinsa.ac.id
Subhan Nooriansyah, S.Kom., M.Kom.	199012282020121010	subhan.nooriansyah@uinsa.ac.id
Nita Yalina, S.Kom., M.MT, Ph.D.	198702082014032003	nitayalina@uinsa.ac.id
Yunita Ardilla, S.Kom., M.MT.	199206042020122015	yunita.ardilla@uinsa.ac.id
Andhy Permadi, S.T., M.Kom.	198110142014031002	andhy@uinsa.ac.id