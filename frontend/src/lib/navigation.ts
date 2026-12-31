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
  Rocket,
  Power,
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
  { label: "App Deployment", path: "/forms/app-deployment", icon: Rocket },
  { label: "Wake-on-LAN", path: "/wol", icon: Power },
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
// lewat string replace) supaya tidak ada ketidakcocokan awalan path yang
// bisa luput kalau ada item baru.
export const ADMIN_GATEWAY_NAV_ITEMS: NavItem[] = [
  { label: "Semua Gateway", path: "/admin/gateways", icon: LayoutGrid },
  ...GATEWAY_TYPES.map((t) => ({
    label: GATEWAY_TYPE_LABELS[t],
    path: `/admin/gateways/${t}`,
    icon: GATEWAY_ICONS[t],
  })),
]
