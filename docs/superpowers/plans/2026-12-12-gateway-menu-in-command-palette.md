# Gateway Menu di Command Palette (Ctrl+K) - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tampilkan grup "Remote Gateway" (7 tipe koneksi + "Dibagikan dengan Saya") dan "Remote Gateway Admin" di command palette `Ctrl+K`, dengan gaya item aktif yang sama persis dengan menu aktif di sidebar.

**Architecture:** Satu file konstanta menu baru `src/lib/navigation.ts` jadi sumber kebenaran untuk daftar menu yang dipakai Sidebar *dan* GlobalSearchPalette. Sidebar di-refactor agar meng-import dari file itu (perilaku render tidak berubah); palette menambahkan dua grup baru dari konstanta yang sama, sehingga label/path/icon gateway tidak pernah menyimpang antar dua tempat.

Khusus gateway, `navigation.ts` **tidak menyalin** daftar tipe. Ia menurunkan dari `GATEWAY_TYPES` + `GATEWAY_TYPE_LABELS` yang sudah ada di `frontend/src/api/endpoints/gateway.service.ts`. Label, urutan, dan format path hanya ada di satu tempat.

**Tech Stack:** React 19, TypeScript 6, Vite 8, Tailwind 4, lucide-react, react-router-dom 7. Tidak ada test runner di repo ini - verifikasi memakai `tsc -b` + `eslint` + cek manual di browser (keputusan user, lihat Global Constraints).

**Spec:** `docs/superpowers/specs/2026-12-12-gateway-menu-in-command-palette-design.md`

## Global Constraints

- Tidak menambah dependency baru. Repo FE tidak punya test runner; user secara eksplisit memilih verifikasi lewat `tsc -b` + `eslint` + cek manual browser, bukan menambah vitest.
- Gate verifikasi kode = `npx tsc -b` harus keluar **exit 0**, dan `npx eslint <file yang disentuh>` tidak boleh menambah problem baru. Baseline lint saat ini: `Sidebar.tsx` = 4 problems (2 error, 2 warning), `GlobalSearchPalette.tsx` = 3 problems (3 error, 0 warning), total repo 61 problems. Lint repo tidak pernah bersih - jangan dipoles.
- Tidak mengubah route, tidak menambah tipe gateway, tidak menambah backend.
- Istilah UI memakai Bahasa Indonesia, mengikuti penamaan yang sudah ada ("Remote Gateway", "Dibagikan dengan Saya").
- `noUnusedLocals` dan `noUnusedParameters` = `true` di `tsconfig.app.json` -> **setiap import yang jadi tidak terpakai harus dihapus**, kalau tidak `tsc -b` gagal.
- `verbatimModuleSyntax` = `true` -> import type-only wajib `import type { ... }`.

## Temuan saat menyusun plan (sudah diverifikasi)

`GATEWAY_TYPES` dan `GATEWAY_TYPE_LABELS` **sudah ada** di `frontend/src/api/endpoints/gateway.service.ts:34-53`, dengan isi persis sama seperti daftar gateway di Sidebar:

| type | label di `GATEWAY_TYPE_LABELS` | label di Sidebar | sama? |
|---|---|---|---|
| `ssh` | SSH Gateway | SSH Gateway | ya |
| `rdp` | RDP / VNC Desktop | RDP / VNC Desktop | ya |
| `db` | Remote DB (SQL) | Remote DB (SQL) | ya |
| `compute` | Jupyter & Web IDE | Jupyter & Web IDE | ya |
| `containers` | Container & Logs | Container & Logs | ya |
| `storage` | Object Storage | Object Storage | ya |
| `tunnel` | Webhook Tunnel | Webhook Tunnel | ya |

Urutannya juga identik, dan `GatewayListPage` / `AdminGatewayPage` sudah memvalidasi `params.type` dengan `GATEWAY_TYPES.includes(typeParam)` - jadi `/gateways/<type>` yang valid adalah tepat 7 nilai itu.

Konsekuensinya: menyalin 7 label+path ke `navigation.ts` secara literal akan membuat **duplikasi ketiga** dari data yang sudah punya satu sumber resmi. Plan ini karena itu menurunkan (derive) dari `GATEWAY_TYPES` + `GATEWAY_TYPE_LABELS`, dan hanya menambahkan pemetaan ikon (yang belum ada di mana pun) di `navigation.ts`.

Pendekatan ini sudah diuji nyata: file `src/lib/__probe.ts` berisi struktur persis seperti Step 1 di bawah, lalu `npx tsc -b --force` -> **exit 0**. Jadi tipe ikon lucide ke `NavIcon`, dan `Record<GatewayType, NavIcon>` yang mengikat 7 tipe ke 7 ikon, keduanya valid. File probe sudah dihapus.

## Deviation dari Spec

Spec menyebut file bersama exporting `NAV_ITEMS`, `ADMIN_NAV_ITEMS`, `APPROVAL_NAV_ITEMS`, dan konstanta gateway, dengan palette memakai semuanya. Kenyataannya:

- `ADMIN_NAV_ITEMS` **berbeda** antara sidebar dan palette: sidebar memakai ikon `LayoutGrid` untuk "Admin Overview", palette memakai `ShieldCheck`.
- `APPROVAL_NAV_ITEMS` **berbeda** jumlah item: sidebar punya 2 ("Persetujuan Peran" + "Manajemen Pengguna"), palette cuma 1.

Memaksa keduanya ke satu konstanta akan mengubah tampilan grup Admin/Approval di palette - padahal spec menyatakan "Tidak mengubah perilaku palette lain" sebagai non-goal. Jadi file bersama **hanya** memuat konstanta yang memang harus identik di kedua tempat: `NAV_ITEMS` (isi & ikon persis sama) dan seluruh konstanta gateway. `ADMIN_NAV_ITEMS` + `APPROVAL_NAV_ITEMS` tetap lokal di masing-masing file.

## Review Focus

Lima kondisi yang paling mungkin menggigit user dan tidak otomatis tertangkap `tsc` / `eslint`:

1. **Path admin gateway salah** - `ADMIN_GATEWAY_NAV_ITEMS` harus menghasilkan `/admin/gateways/<type>` untuk 7 tipe. Kalau derivasi salah, user klik menu admin dan mendarat di halaman yang salah tanpa error. -> dicek di Task 1 Step 6.
2. **Item gateway tidak muncul untuk non-admin** - 7 item user gateway harus muncul untuk semua user, 8 item admin hanya untuk SysAdmin. Kalau filter role terbalik, user biasa melihat menu yang mengarah ke halaman terlarang. -> dicek di Task 2 Step 6.
3. **Perpindahan layout saat item dipilih** - item aktif dapat `border-l-2 border-primary`, item nonaktif harus dapat `border-l-2 border-transparent`; tanpa itu teks melompat 2px tiap kali navigasi atas/bawah. -> dicek di Task 2 Step 7.
4. **Duplikat label antar grup** - "SSH Gateway" muncul di grup "Remote Gateway" dan "Remote Gateway Admin". `id` item palette harus unik per path, kalau tidak React `key` bentrok dan `runningIndex` / `activeIndex` bisa menunjuk baris yang salah saat keyboard navigate. -> dicek di Task 2 Step 5.
5. **Ikon tidak cocok dengan sidebar** - kalau ikon di palette diisi ulang manual (mis. `Terminal` vs `Monitor` tertukar), user melihat menu yang sama tapi ikonnya beda dari sidebar. Karena itu ikon harus diambil dari konstanta bersama, bukan ditulis ulang di palette. -> dicek di Task 1 Step 6 dan Task 2 Step 5.

---

### Task 1: File konstanta menu bersama + migrasi Sidebar

**Files:**
- Create: `frontend/src/lib/navigation.ts`
- Modify: `frontend/src/components/navigation/Sidebar.tsx` (hapus blok konstanta baris 129-192, ganti import, sesuaikan import ikon)

**Interfaces:**
- Consumes: tidak ada (task pertama).
- Produces - dari `frontend/src/lib/navigation.ts`:
  ```ts
  export type NavIcon = ComponentType<{ className?: string }>
  export interface NavItem {
    label: string
    path: string
    icon: NavIcon
  }
  export const NAV_ITEMS: NavItem[]
  export const GATEWAY_NAV_ITEMS: NavItem[]        // 7 item, diturunkan dari GATEWAY_TYPES
  export const GATEWAY_SHARED_NAV_ITEM: NavItem
  export const ADMIN_GATEWAY_NAV_ITEMS: NavItem[]  // 8 item
  ```
  `GATEWAY_NAV_ITEMS` berisi 7 item dengan `path` = `/gateways/<type>` untuk `type` dari {ssh, rdp, db, compute, containers, storage, tunnel}, dan `label` = `GATEWAY_TYPE_LABELS[type]`.

  `ADMIN_GATEWAY_NAV_ITEMS` berisi 8 item: `Semua Gateway` -> `/admin/gateways`, lalu 7 item gateway dengan `path` = `/admin/gateways/<type>`.

- [ ] **Step 1: Buat `frontend/src/lib/navigation.ts`**

Isi file persis seperti berikut (sudah diuji kompilabel - probe `tsc -b --force` exit 0):

```ts
/**
 * @lib/navigation
 *
 * Sumber kebenaran tunggal untuk daftar menu navigasi yang dipakai BOTH
 * sidebar dan command palette (Ctrl+K). Label, path, dan ikon di sini
 * dirender identik di kedua tempat - kalau diisi dua kali, pasti akan
 * menyimpang.
 *
 * Daftar tipe gateway TIDAK ditulis ulang di sini: label, urutan, dan
 * path-nya diturunkan dari `GATEWAY_TYPES` + `GATEWAY_TYPE_LABELS`
 * (src/api/endpoints/gateway.service.ts) supaya hanya ada satu sumber
 * kebenaran untuk 7 kategori koneksi. Yang ditambahkan di sini hanya
 * pemetaan ikon per tipe - belum ada di mana pun.
 *
 * `ADMIN_NAV_ITEMS` dan `APPROVAL_NAV_ITEMS` sengaja TIDAK ada di sini:
 * isi & ikon keduanya berbeda antara sidebar dan palette, jadi masing-masing
 * file punya definisinya sendiri.
 */

import type { ComponentType } from "react"
import {
  LayoutDashboard,
  User,
  AppWindow,
  ShieldCheck,
  Terminal,
  Monitor,
  Database,
  Cpu,
  Box,
  HardDrive,
  Globe,
  Share2,
  LayoutGrid,
} from "lucide-react"
import {
  GATEWAY_TYPES,
  GATEWAY_TYPE_LABELS,
  type GatewayType,
} from "@/api/endpoints/gateway.service"

export type NavIcon = ComponentType<{ className?: string }>

export interface NavItem {
  label: string
  path: string
  icon: NavIcon
}

// Menu bawaan (route internal FE).
export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { label: "Profile", path: "/profile", icon: User },
  { label: "All Apps", path: "/apps", icon: AppWindow },
  { label: "Role", path: "/role", icon: ShieldCheck },
]

// Ikon per tipe gateway. `Record<GatewayType, NavIcon>` berarti TS akan
// error kalau ada tipe gateway baru yang belum punya ikon di sini.
const GATEWAY_ICONS: Record<GatewayType, NavIcon> = {
  ssh: Terminal,
  rdp: Monitor,
  db: Database,
  compute: Cpu,
  containers: Box,
  storage: HardDrive,
  tunnel: Globe,
}

// Menu Remote Gateway - 7 tipe koneksi, masing-masing submenu terpisah
// supaya user bisa melompat langsung ke kategori yang dikejar.
export const GATEWAY_NAV_ITEMS: NavItem[] = GATEWAY_TYPES.map((t) => ({
  label: GATEWAY_TYPE_LABELS[t],
  path: `/gateways/${t}`,
  icon: GATEWAY_ICONS[t],
}))

// Gateway yang dibagikan fellow member ke user ini.
export const GATEWAY_SHARED_NAV_ITEM: NavItem = {
  label: "Dibagikan dengan Saya",
  path: "/gateways/shared",
  icon: Share2,
}

// Menu Remote Gateway untuk admin - semua gateway milik semua user.
// Path diturunkan langsung dari GATEWAY_TYPES (bukan dari GATEWAY_NAV_ITEMS
// lewat string replace) supaya tidak ada keccocokan awalan path yang bisa
// luput kalau ada item baru.
export const ADMIN_GATEWAY_NAV_ITEMS: NavItem[] = [
  { label: "Semua Gateway", path: "/admin/gateways", icon: LayoutGrid },
  ...GATEWAY_TYPES.map((t) => ({
    label: GATEWAY_TYPE_LABELS[t],
    path: `/admin/gateways/${t}`,
    icon: GATEWAY_ICONS[t],
  })),
]
```

Catatan:
- Field `type: "link" as const` yang lama di Sidebar **dibuang** - tidak pernah dibaca di mana pun, dan `NavItem` yang seragam membuat file ini bisa dipakai palette tanpa field tambahan.
- `GATEWAY_SHARED_NAV_ITEM` ("Dibagikan dengan Saya", path `/gateways/shared`) **tidak** ikut diturunkan dari `GATEWAY_TYPES` - `shared` bukan tipe gateway, melainkan scope lain. Route-nya memang terpisah: `/gateways/shared` -> `GatewayListPage scope="shared"`.
- Penting: `GATEWAY_SHARED_NAV_ITEM` memakai path `/gateways/shared`. Kalau suatu saat `GATEWAY_TYPES` ditambah dengan nilai `shared`, path itu akan bentrok dengan route shared. Jangan sampai `GATEWAY_TYPES` diubah tanpa Implikasi ini.

- [ ] **Step 2: Tulis file lalu jalankan typecheck**

Run: `cd frontend && npx tsc -b`
Expected: exit 0 (file baru belum dipakai siapa-siapa, tapi memastikan sintaks + tipe ikon benar).

- [ ] **Step 3: Refactor `Sidebar.tsx` - hapus konstanta lokal dan import dari file baru**

Di `frontend/src/components/navigation/Sidebar.tsx`:

a) Hapus blok `NAV_ITEMS` (baris 129-135), `GATEWAY_NAV_ITEMS` (167-175), `GATEWAY_SHARED_NAV_ITEM` (178-183), `ADMIN_GATEWAY_NAV_ITEMS` (186-192). **Biarkan** `ADMIN_NAV_ITEMS` (138-145) dan `APPROVAL_NAV_ITEMS` (150-163) apa adanya.

b) Tambahkan import di bagian atas:

```ts
import {
  NAV_ITEMS,
  GATEWAY_NAV_ITEMS,
  GATEWAY_SHARED_NAV_ITEM,
  ADMIN_GATEWAY_NAV_ITEMS,
} from "@/lib/navigation"
```

c) Hapus dari import `lucide-react` (baris 4-32) ikon yang **hanya** dipakai oleh konstanta yang dihapus: `LayoutDashboard`, `Terminal`, `Monitor`, `Database`, `Cpu`, `Box`, `HardDrive`, `Globe`, `Share2`.

   **Tetap** `LayoutGrid` (masih dipakai `ADMIN_NAV_ITEMS` "Admin Overview"), `Network` (dipakai `GatewayNavGroup`), `ShieldCheck`, `AppWindow`, `User`, `Settings`, `CheckCircle2`, `Users`, dan semua ikon UI lain (`LogOut`, `UserPlus`, `PanelLeftClose`, `PanelLeftOpen`, `ChevronsUpDown`, `Check`, `X`, `Search`, `ChevronDown`, `ExternalLink`).

d) `type NavLink = (typeof NAV_ITEMS)[number]` (baris 197) **tidak perlu diubah**. Karena `NAV_ITEMS` sekarang di-import dari `@/lib/navigation` dan bertipe `NavItem[]`, tipe tersebut otomatis resolve menjadi `NavItem`. Alias `NavLink` tetap dipakai di `SidebarLink` dan `GatewayNavGroup` - biarkan apa adanya.

e) `ADMIN_NAV_ITEMS` dan `APPROVAL_NAV_ITEMS` lokal **biarkan apa adanya** - jangan dihapus field `type: "link" as const`-nya. Structurally tetap kompatibel dengan `NavItem` (excess property check hanya berlaku untuk object literal segar, sedangkan `entry` di sini sudah berupa variabel), jadi `SidebarLink` tetap bisa menerimanya. Field `type` memang tidak dibaca di mana pun, tapi membiarkannya membuat diff kecil dan tidak berisiko.

- [ ] **Step 4: Typecheck**

Run: `cd frontend && npx tsc -b`
Expected: exit 0. Kalau error `Property 'type' is missing` atau `type 'X' is not assignable to type 'NavItem'`, langkah 3e belum tuntas.

- [ ] **Step 5: Lint file yang disentuh**

Run: `cd frontend && npx eslint src/components/navigation/Sidebar.tsx`
Expected: **4 problems (2 errors, 2 warnings)** - sama persis dengan baseline. Kalau naik, biasanya import ikon yang belum dihapus atau `type NavLink` yang jadi unused.

- [ ] **Step 6: Verifikasi isi konstanta gateway terhadap sidebar**

Jalankan skrip bantu sekali jalan untuk membandingkan isi file baru dengan daftar yang harus ada (nilai literal, bukan implikasi):

```bash
cd frontend && node -e "
const src = require('fs').readFileSync('src/lib/navigation.ts','utf8');
const must = [
  'GATEWAY_TYPES','GATEWAY_TYPE_LABELS','GATEWAY_ICONS',
  '/gateways/\${t}','/admin/gateways/\${t}',
  'Dibagikan dengan Saya','/gateways/shared','Semua Gateway','/admin/gateways',
];
const bad = must.filter((s) => !src.includes(s));
if (bad.length) { console.error('HILANG:', bad); process.exit(1); }
console.log('ok: semua penanda konstanta gateway ada');
"
```

Expected: `ok: semua penanda konstanta gateway ada`, exit 0.

Lalu verifikasi derivasi path secara manual dari kode. `GATEWAY_TYPES` berisi tepat 7 nilai (lihat `gateway.service.ts:34-42`), dan `GATEWAY_TYPES.map((t) => ...)` dengan template `` `/gateways/${t}` `` menghasilkan:

`/gateways/ssh`, `/gateways/rdp`, `/gateways/db`, `/gateways/compute`, `/gateways/containers`, `/gateways/storage`, `/gateways/tunnel`

dan versi adminnya:

`/admin/gateways/ssh`, `/admin/gateways/rdp`, `/admin/gateways/db`, `/admin/gateways/compute`, `/admin/gateways/containers`, `/admin/gateways/storage`, `/admin/gateways/tunnel`

Terakhir, konfirmasi ke route yang benar-benar ada di `frontend/src/App.tsx`: `gateways` + `gateways/:type` di bawah `/admin`, serta `gateways/shared` + `gateways/:type` di root. Karena `GatewayListPage` memvalidasi `params.type` dengan `GATEWAY_TYPES.includes(typeParam)`, ketujuh path user dan ketujuh path admin valid.

- [ ] **Step 7: Build produksi**

Run: `cd frontend && npx vite build`
Expected: build sukses, output di `frontend/dist`.

- [ ] **Step 8: Commit**

```bash
cd /home/sinf10/deploy/prod/sinf-auth
git add frontend/src/lib/navigation.ts frontend/src/components/navigation/Sidebar.tsx
git commit -m "refactor(fe): pindahkan konstanta menu ke lib/navigation untuk dipakai sidebar & palette"
```

---

### Task 2: Grup Gateway di command palette + keseragaman gaya item aktif

**Files:**
- Modify: `frontend/src/components/command/GlobalSearchPalette.tsx`

**Interfaces:**
- Consumes: dari Task 1 - `NAV_ITEMS`, `GATEWAY_NAV_ITEMS`, `GATEWAY_SHARED_NAV_ITEM`, `ADMIN_GATEWAY_NAV_ITEMS`, dan tipe `NavItem` dari `@/lib/navigation`.
- Produces: tidak ada (task terakhir yang mengubah kode).

Konteks yang sudah diketahui implementer:
- `GlobalSearchPalette` di-mount di root untuk semua route, termasuk halaman publik tanpa token. `items` dibangun di `useMemo` (baris 122-179). `grouped` (baris 200-208) meng-grup item berdasarkan field `group`, urutan grup = urutan kemunculan pertama item di `items`.
- `CommandItem` (interface, baris 61-68) punya `id`, `label`, `group`, `icon`, `iconUrl?`, `action`.
- `filtered` (baris 194-198) memfilter berdasarkan `label.includes(query)` saja.
- Item dirender (baris 336-378) sebagai `<button>`; `idx = runningIndex++` menentukan `data-cmd-index` dan highlight.

- [ ] **Step 1: Hapus konstanta lokal palette yang jadi duplikat**

Di `GlobalSearchPalette.tsx`, hapus blok `const NAV_ITEMS: NavItem[] = [...]` (baris 70-75) dan import ikon `LayoutDashboard`, `User` dari `lucide-react` (hanya dipakai blok itu). **Tetap** `ShieldCheck`, `Settings`, `CheckCircle2`, `AppWindow`, `ExternalLink`, `Search`.

Tambahkan import:

```ts
import {
  NAV_ITEMS,
  GATEWAY_NAV_ITEMS,
  GATEWAY_SHARED_NAV_ITEM,
  ADMIN_GATEWAY_NAV_ITEMS,
} from "@/lib/navigation"
```

- [ ] **Step 2: Pakai tipe `NavItem` dari file bersama**

Hapus interface lokal:

```ts
interface NavItem {
  label: string
  icon: IconComponent
  path: string
}
```

Ganti dengan:

```ts
import type { NavItem } from "@/lib/navigation"
```

`ADMIN_NAV_ITEMS` dan `APPROVAL_NAV` lokal palette tetap lokal (lihat Deviation), dan keduanya conforms ke `NavItem` - field `label`, `path`, `icon` sama-sama ada dan bertipe sama. `IconComponent` lokal (baris 53) masih dipakai `CommandItem.icon` - **biarkan**.

- [ ] **Step 3: Tambahkan grup gateway ke `items`**

Di dalam `useMemo` `items`, setelah blok `for (const it of NAV_ITEMS) {...}` dan **sebelum** blok `if (isSysAdmin(userRoles))`, sisipkan:

```ts
    for (const it of GATEWAY_NAV_ITEMS) {
      out.push({
        id: `gateway:${it.path}`,
        label: it.label,
        group: "Remote Gateway",
        icon: it.icon,
        action: () => navigate(it.path),
      })
    }
    out.push({
      id: `gateway:${GATEWAY_SHARED_NAV_ITEM.path}`,
      label: GATEWAY_SHARED_NAV_ITEM.label,
      group: "Remote Gateway",
      icon: GATEWAY_SHARED_NAV_ITEM.icon,
      action: () => navigate(GATEWAY_SHARED_NAV_ITEM.path),
    })
```

Lalu di dalam blok `if (isSysAdmin(userRoles))`, **setelah** loop `ADMIN_NAV_ITEMS`, sisipkan:

```ts
      for (const it of ADMIN_GATEWAY_NAV_ITEMS) {
        out.push({
          id: `gateway-admin:${it.path}`,
          label: it.label,
          group: "Remote Gateway Admin",
          icon: it.icon,
          action: () => navigate(it.path),
        })
      }
```

Catatan `id`: `gateway:` untuk user, `gateway-admin:` untuk admin. Path user (`/gateways/ssh`) dan path admin (`/admin/gateways/ssh`) memang berbeda, jadi prefix `gateway:` saja sudah cukup unik - tapi prefix terpisah dipakai agar `key` React tidak pernah bentrok dan mudah dibaca saat debug.

- [ ] **Step 4: Typecheck**

Run: `cd frontend && npx tsc -b`
Expected: exit 0.

- [ ] **Step 5: Lint + cek keunikan id & label**

Run: `cd frontend && npx eslint src/components/command/GlobalSearchPalette.tsx`
Expected: **3 problems (3 errors, 0 warnings)** - sama dengan baseline.

Run:

```bash
cd frontend && node -e "
const src = require('fs').readFileSync('src/components/command/GlobalSearchPalette.tsx','utf8');
const must = ['Remote Gateway','Remote Gateway Admin','gateway:','gateway-admin:','GATEWAY_NAV_ITEMS','ADMIN_GATEWAY_NAV_ITEMS','GATEWAY_SHARED_NAV_ITEM'];
const bad = must.filter((s) => !src.includes(s));
if (bad.length) { console.error('HILANG:', bad); process.exit(1); }
console.log('ok: grup & prefix id ada');
"
```

Expected: `ok: grup & prefix id ada`, exit 0.

Cek manual keunikan `id`: 7 path user + 1 shared = 8 id berawalan `gateway:` (path unik semua), 8 path admin berawalan `gateway-admin:` (path unik semua). Tidak ada `id` kembar.

Cek label lintas grup: "SSH Gateway" muncul 2x (grup "Remote Gateway" dan "Remote Gateway Admin") - itu **disengaja** dan cerminan sidebar (sidebar juga punya "Remote Gateway" di grup Menu dan di grup Admin). Yang penting `id`-nya berbeda, dan itu terpenuhi.

- [ ] **Step 6: Samakan gaya item aktif dengan `SidebarLink`**

Di `GlobalSearchPalette.tsx`, ganti `className` pada `<button>` item (sekitar baris 346-350):

```tsx
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left transition-colors border-l-2 ${
                        idx === activeIndex
                          ? "bg-primary/10 text-primary font-semibold border-primary"
                          : "text-foreground hover:bg-muted border-transparent"
                      }`}
```

Perbandingan dengan `SidebarLink` aktif (`Sidebar.tsx:974`): `bg-primary/10 text-primary font-semibold border-l-2 border-primary` - sama persis. Dan `border-l-2 border-transparent` pada item nonaktif mencegah teks melompat 2px saat highlight berpindah.

Sekalian samakan opasitas ikon: pada cabang `Icon ? (<Icon className="h-4 w-4 shrink-0 opacity-70" />)`, ubah `opacity-70` menjadi `opacity-100` **hanya** kalau baris tersebut berada di dalam item aktif - lebih sederhana: hapus `opacity-70` dan pakai `className="h-4 w-4 shrink-0"`. Sidebar tidak memakai opacity pada ikon item, jadi ini menyamakan.

- [ ] **Step 7: Typecheck + lint lagi**

Run: `cd frontend && npx tsc -b && npx eslint src/components/command/GlobalSearchPalette.tsx`
Expected: typecheck exit 0; eslint 3 problems (baseline).

- [ ] **Step 8: Commit**

```bash
cd /home/sinf10/deploy/prod/sinf-auth
git add frontend/src/components/command/GlobalSearchPalette.tsx
git commit -m "feat(fe): tambahkan grup Remote Gateway di command palette Ctrl+K"
```

---

### Task 3: Verifikasi manual di browser + build produksi

**Files:**
- Tidak ada perubahan kode. Task ini verifikasi.

**Interfaces:**
- Consumes: hasil Task 1 + Task 2.
- Produces: tidak ada.

- [ ] **Step 1: Jalankan dev server di port bebas**

Port 3008 dipakai service FE yang sedang jalan di host ini - jangan dipakai. Backend yang hidup di host ini ada di **port 8001** (`http://127.0.0.1:8001/health` -> 200); port 8080 yang tertulis di `.env.development` **mati**, jadi harus dioverride. axios memakai `VITE_SINF_AUTH_API_URL` sebagai baseURL absolut, bukan proxy Vite - jadi env itu yang menentukan, bukan `VITE_API_TARGET`.

Jalankan:

```bash
cd /home/sinf10/deploy/prod/sinf-auth/frontend && \
  VITE_SINF_AUTH_API_URL=http://127.0.0.1:8001 \
  VITE_SINF_AUTH_API_PREFIX=/api \
  npx vite --port 5180 --host 127.0.0.1
```

`vite.config.ts` memakai `strictPort: true`, jadi kalau 5180 bentrok perintah gagal dengan error eksplisit (bukan diam-diam pindah port). `allowedHosts` sudah memuat `127.0.0.1`.

Expected: server berjalan, output `Local: http://127.0.0.1:5180/`.

- [ ] **Step 2: Cek palette di halaman publik (tanpa login)**

Buka `http://127.0.0.1:5180/` di browser, lalu tekan `Ctrl+K`.

Harapan:
- Palette terbuka di anchor atas (10vh), field input ter-fokus.
- Grup yang tampil berurutan: **Navigasi** (Dashboard, Profile, All Apps, Role) -> **Remote Gateway** (SSH Gateway, RDP / VNC Desktop, Remote DB (SQL), Jupyter & Web IDE, Container & Logs, Object Storage, Webhook Tunnel, Dibagikan dengan Saya) -> **Admin** (hanya bila SysAdmin) -> **Remote Gateway Admin** (hanya bila SysAdmin) -> **Approval** -> **Aplikasi**.
- **8 item** "Remote Gateway" untuk user non-admin. **Tidak ada** grup "Remote Gateway Admin" untuk user non-admin.

Item gateway **harus muncul tanpa login** - item itu route internal statis, tidak bergantung `usePortalApps` (yang hanya aktif kalau ada token). Ini konsisten dengan item Navigasi yang juga muncul tanpa login.

- [ ] **Step 3: Cek filter pencarian**

Ketik `ssh` di input palette.
Harapan: muncul "SSH Gateway" di grup "Remote Gateway" (dan "SSH Gateway" juga di "Remote Gateway Admin" **hanya** kalau SysAdmin). Ketik `tunnel` -> "Webhook Tunnel". Ketik `dibagikan` -> "Dibagikan dengan Saya".

- [ ] **Step 4: Cek keyboard navigation & gaya item aktif**

Tekan `↓` beberapa kali.
Harapan:
- Baris aktif hanya satu, bergeser tiap penekanan.
- Baris aktif: latar `bg-primary/10` (abu muda), teks `primary`, **tebal (font-semibold)**, dan ada **garis tipis 2px di sisi kiri berwarna primary**.
- **Teks tidak melompat** horizontal saat highlight berpindah (garis transparan pada baris nonaktif menjaga lebar baris konstan).
- Tekan `↵` -> navigasi ke route yang dipilih, palette tertutup, dan **menu sidebar yang aktif untuk route itu tampil dengan gaya aktif yang sama** (latar primary/10 + garis kiri primary + tebal) - ini bukti keseragaman yang diminta.

- [ ] **Step 5: Cek keseragaman dengan sidebar**

Bandingkan berpasangan, untuk 3 route: `/gateways/ssh`, `/admin/gateways`, `/dashboard`.
- Judul/label identik.
- Ikon identik (SSH = `Terminal`, Semua Gateway = `LayoutGrid`).
- Item aktif di palette dan item aktif di sidebar punya perlakuan visual sama: primary/10 + primary + semibold + border-left 2px primary.

Khusus SysAdmin, buka juga `/admin/gateways` di sidebar dan pastikan submenu "Remote Gateway" versi admin ada di sana dengan 8 item - persis yang muncul di palette.

- [ ] **Step 6: Cek mode gelap**

Toggle dark mode (tombol theme di footer sidebar) dan buka `Ctrl+K` lagi.
Harapan: item aktif tetap terbaca (primary/10 + teks primary), tidak berubah jadi putih di atas putih.

- [ ] **Step 7: Build produksi**

Run:

```bash
cd /home/sinf10/deploy/prod/sinf-auth/frontend && npx tsc -b && npx vite build
```

Expected: exit 0, `dist/` ter-generate tanpa error.

- [ ] **Step 8: Lint seluruh repo - pastikan tidak ada masalah baru**

Run: `cd /home/sinf10/deploy/prod/sinf-auth/frontend && npx eslint . 2>&1 | grep -E "^✖"`
Expected: `✖ 61 problems (53 errors, 8 warnings)` - sama dengan baseline repo. Kalau naik, cari file mana yang bertambah lalu perbaiki.

- [ ] **Step 9: Commit (bila ada file lain yang tersentuh)**

```bash
cd /home/sinf10/deploy/prod/sinf-auth
git status --short
```

Expected: `frontend/dist/` sudah gitignored, jadi tidak muncul. Kalau `docs/superpowers/` masih untracked, commit terpisah:

```bash
git add docs/superpowers
git commit -m "docs: tambah design & plan menu gateway di command palette"
```

---

## Deploy (opsional, terpisah dari plan)

Belum termasuk task di atas. Kalau perlu rilis ke FE produksi:

FE produksi berjalan di host `75.75.75.200` port **3008** (PM2 `frontend-onegate`) - bukan stack Portainer (3009/8002). Image dibangun lewat GitHub Actions -> GHCR, deploy manual. Urutan langkahnya: push branch -> trigger GHCR build -> `docker compose` pull & up di host. Detailnya mengikuti `DEPLOY.md` dan `scripts/deploy.sh` di root repo. Tidak dijalankan tanpa instruksi eksplisit.
