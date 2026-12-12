# Design: Menu Gateway di Command Palette (Ctrl+K)

Tanggal: 2026-12-12

## Intent & Why

Sidebar sudah punya group "Remote Gateway" (7 tipe koneksi + "Dibagikan dengan Saya",
plus versi admin untuk SysAdmin). Command palette `Ctrl+K` — yang jadi cara tercepat
user navigasi dari mana saja — belum punya entri gateway sama sekali. User harus
tahu persis halaman mana yang dicari sebelum bisa mengetik, padahal 8 submenu itu
justru yang paling sering dituju.

Target: `Ctrl+K` → ketik "ssh"/"rdp"/"tunnel" → langsung bisa loncat ke gateway
yang benar, tanpa menyentuh mouse.

## Goals

- Grup "Remote Gateway" muncul di palette `Ctrl+K` dengan isi yang persis cerminan sidebar.
- Admin (SysAdmin) juga melihat versi admin gateway di palette, sama seperti di sidebar.
- Item yang sedang dipilih di palette tampil dengan gaya aktif yang sama dengan
  menu aktif di sidebar (`bg-primary/10 text-primary font-semibold border-l-2 border-primary`),
  sehingga transisi sidebar → palette terasa nyambung.
- Sumber data tunggal: daftar menu gateway didefinisikan sekali, dipakai sidebar
  dan palette.

## Non-goals

- Tidak mengubah struktur/urutan/route di sidebar.
- Tidak menambah route backend atau tipe gateway baru.
- Tidak mengubah perilaku palette lain (group Navigasi/Admin/Approval/Aplikasi).
- Tidak menambah nested/collapsible group di palette — palette tetap flat per group
  seperti sekarang.

## Constraints

- Palette adalah flat list: item dikelompokkan lewat field `group`, dirender per
  header uppercase. Grup baru harus mengikuti pola itu, tidak membuat UI baru.
- `GlobalSearchPalette` di-mount di root untuk semua route, termasuk halaman publik
  tanpa token. Gateway item adalah route internal yang butuh auth, jadi harus
  konsisten dengan default: nav item lain (Dashboard/Profile) juga sudah muncul
  tanpa token, jadi gatewaypun tidak perlu gating tambahan.
- Urutan `items` menentukan urutan grup di palette, karena `grouped` dibangun
  dari urutan iterasi `items`.

## Approaches

### A. Konstanta menu di satu file bersama (DIPILIH)

Buat `src/lib/navigation.ts` yang exporting:
- `NAV_ITEMS`, `ADMIN_NAV_ITEMS`, `APPROVAL_NAV_ITEMS`
- `GATEWAY_NAV_ITEMS` (7 tipe), `GATEWAY_SHARED_NAV_ITEM`
- `ADMIN_GATEWAY_NAV_ITEMS` (Semua Gateway + 7 tipe versi admin)

`Sidebar.tsx` dan `GlobalSearchPalette.tsx` sama-sama meng-import dari sana.

**Trade-off:** file baru + satu sentuhan edit di dua file yang sudah ada.
**Alasan:** kalau gateway diduplikasi lagi di palette, tiap perubahan nama/label/path
harus di dua tempat dan pasti akan menyimpang. Ini sumber bug, bukan sekadar
kode berulang.

### B. Salin konstanta gateway ke dalam palette

Tambah array gateway di `GlobalSearchPalette.tsx` tanpa menyentuh sidebar.

**Trade-off:** cepat, tapi menduplikasi sumber kebenaran. Ditolak.

### C. Palette membaca daftar menu dari Sidebar via context/prop

**Trade-off:** mengikat palette ke komponen sidebar, dan palette di-mount di root
sedangkan sidebar tidak — perlu plumbing. Terlalu besar untuk kebutuhan ini.
Ditolak.

## Detail Implementasi

### 1. `src/lib/navigation.ts` (baru)

Berisi konstanta menu yang sekarang tersebar di `Sidebar.tsx`, lengkap dengan
ikon `lucide-react` yang sama persis (Terminal, Monitor, Database, Cpu, Box,
HardDrive, Globe, Share2, Network, LayoutGrid, LayoutDashboard, User,
AppWindow, ShieldCheck, Settings, CheckCircle2, Users).

`Sidebar.tsx` menghapus definisi lokal (`NAV_ITEMS`, `ADMIN_NAV_ITEMS`,
`APPROVAL_NAV_ITEMS`, `GATEWAY_NAV_ITEMS`, `GATEWAY_SHARED_NAV_ITEM`,
`ADMIN_GATEWAY_NAV_ITEMS`) dan meng-import dari file baru — perilakunya
harus identik, tanpa perubahan render.

### 2. `GlobalSearchPalette.tsx`

Tambah dua blok item setelah blok Navigasi:

```
Navigasi
  Dashboard
  Profile
  All Apps
  Role
Remote Gateway            ← grup baru
  SSH Gateway
  RDP / VNC Desktop
  Remote DB (SQL)
  Jupyter & Web IDE
  Container & Logs
  Object Storage
  Webhook Tunnel
  Dibagikan dengan Saya
```

Untuk SysAdmin, setelah grup "Admin", ditambahkan grup "Remote Gateway Admin":
Semua Gateway, SSH Gateway, RDP / VNC Desktop, Remote DB (SQL),
Jupyter & Web IDE, Container & Logs, Object Storage, Webhook Tunnel.

Path gateway item mengikuti `ADMIN_GATEWAY_NAV_ITEMS` yang sudah ada
(`/admin/gateways`, `/admin/gateways/<type>`).

`group` untuk item user = `"Remote Gateway"`, item admin = `"Remote Gateway Admin"`.

### 3. Gaya item aktif di palette

`GlobalSearchPalette.tsx:346-350` — class item aktif diubah dari
`"bg-primary/10 text-primary"` menjadi
`"bg-primary/10 text-primary font-semibold border-l-2 border-primary"`,
menyamakan dengan `SidebarLink` ([Sidebar.tsx:974](sinf-auth/frontend/src/components/navigation/Sidebar.tsx#L974)).

Konsekuensi: item non-aktif butuh kompensasi padding agar teks tidak bergeser
saat item aktif muncul — item non-aktif diberi `border-l-2 border-transparent`
supaya lebar baris konstan dan tidak ada layout shift saat keyboard navigasi.

### 4. Ikon

`CommandItem.icon` sudah mendukung komponen lucide, dan `it.iconUrl` untuk app
eksternal. Gateway memakai ikon lucide → otomatis ter-render di baris yang sama
dengan item lain, tidak perlu kode render baru.

## Remaining Work

- Tidak ada. Setelah implementasi: jalankan `npm run build` (tsc + vite) untuk
  memastikan tipe OK, dan `npm run lint`.
- Verifikasi manual: buka `Ctrl+K`, ketik "ssh" → harus muncul "SSH Gateway";
  sebagai SysAdmin ketik "admin" → harus muncul "Semua Gateway"; navigasi
  ↑/↓ dan cek item aktif punya border kiri + bold.
