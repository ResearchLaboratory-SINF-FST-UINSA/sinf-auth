/**
 * @components/command/palette-items
 *
 * Builder item untuk command palette (Ctrl+K). Dipisah dari komponen
 * `GlobalSearchPalette` supaya logika pembentukan item (termasuk
 * role-gating admin/approval) bisa diuji tanpa merender komponen.
 *
 * Sumber menu navigasi & gateway: `@/lib/navigation`.
 */

import type { ComponentType } from "react"
import { ShieldCheck, Settings, AppWindow, CheckCircle2, Sun, Moon, Laptop, Power } from "lucide-react"
import {
  NAV_ITEMS,
  GATEWAY_NAV_ITEMS,
  GATEWAY_SHARED_NAV_ITEM,
  ADMIN_GATEWAY_NAV_ITEMS,
  type NavItem,
} from "@/lib/navigation"
import { isSysAdmin, canAccessApprovals } from "@/lib/permissions"

type IconComponent = ComponentType<{ className?: string }>

/** Preferensi tema yang dikelola ThemeProvider: `light` | `dark` | `system`. */
export type ThemeMode = "light" | "dark" | "system"

export interface CommandItem {
  id: string
  label: string
  group: string
  icon: IconComponent
  iconUrl?: string | null
  /** Tandai item yang sedang aktif (mis. mode tema yang berlaku). */
  checked?: boolean
  /**
   * Kata kunci tambahan untuk pencarian. Item tetap cocok kalau label-nya
   * mengandung query ATAU salah satu keyword ini mengandung query.
   * Contoh: "Mode Gelap" punya keyword "dark" & "gelap".
   */
  keywords?: string[]
  action: () => void
}

// Menu admin versi palette. Ikon "Admin Overview" di sini `ShieldCheck`,
// beda dari sidebar yang memakai `LayoutGrid` — keduanya disengaja.
const ADMIN_NAV_ITEMS: NavItem[] = [
  { label: "Admin Overview", icon: ShieldCheck, path: "/admin" },
  { label: "Admin Roles", icon: ShieldCheck, path: "/admin/roles" },
  { label: "Admin Apps", icon: AppWindow, path: "/admin/apps" },
  { label: "Admin Configuration", icon: Settings, path: "/admin/settings" },
  { label: "Admin WOL", icon: Power, path: "/admin/wol" },
]

const APPROVAL_NAV: NavItem = {
  label: "Persetujuan Peran",
  icon: CheckCircle2,
  path: "/approvals",
}

// Pilihan tema. Label & ikon sama dengan yang dipakai di
// GeneralSettingsPage ("Tema Portal") supaya konsisten.
const THEME_MODES: Array<{
  mode: ThemeMode
  label: string
  Icon: IconComponent
  keywords: string[]
}> = [
  {
    mode: "light",
    label: "Mode Terang",
    Icon: Sun,
    keywords: ["terang", "light", "cerah", "putih"],
  },
  {
    mode: "dark",
    label: "Mode Gelap",
    Icon: Moon,
    keywords: ["gelap", "dark", "gelap malam", "night"],
  },
  {
    mode: "system",
    label: "Mode Sistem",
    Icon: Laptop,
    keywords: ["sistem", "system", "otomatis", "auto", "default"],
  },
]

export type PortalApp = {
  id: string
  name: string
  slug: string
  app_url: string
  icon_url?: string | null
  display_order: number
  category?: string | null
  allowed_role_codes?: string[]
}

/**
 * Susun seluruh item palette untuk role tertentu.
 *
 * `filterApps` sudah difilter di luar (portal apps + pembatasan role),
 * jadi fungsi ini tidak perlu tahu soal akses app.
 */
export function buildCommandItems(options: {
  userRoles: string[]
  apps: PortalApp[]
  filterApps: (apps: PortalApp[], roles: string[]) => PortalApp[]
  navigate: (path: string) => void
  openExternal: (url: string) => void
  theme: ThemeMode
  setTheme: (theme: ThemeMode) => void
}): CommandItem[] {
  const { userRoles, apps, filterApps, navigate, openExternal, theme, setTheme } = options
  const out: CommandItem[] = []

  for (const it of NAV_ITEMS) {
    out.push({
      id: `nav:${it.path}`,
      label: it.label,
      group: "Navigasi",
      icon: it.icon,
      action: () => navigate(it.path),
    })
  }

  // Remote Gateway — 7 tipe koneksi + "Dibagikan dengan Saya".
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

  if (isSysAdmin(userRoles)) {
    for (const it of ADMIN_NAV_ITEMS) {
      out.push({
        id: `admin:${it.path}`,
        label: it.label,
        group: "Admin",
        icon: it.icon,
        action: () => navigate(it.path),
      })
    }

    // Remote Gateway versi admin — semua gateway milik semua user.
    for (const it of ADMIN_GATEWAY_NAV_ITEMS) {
      out.push({
        id: `gateway-admin:${it.path}`,
        label: it.label,
        group: "Remote Gateway Admin",
        icon: it.icon,
        action: () => navigate(it.path),
      })
    }
  }

  if (canAccessApprovals(userRoles)) {
    out.push({
      id: `approval:${APPROVAL_NAV.path}`,
      label: APPROVAL_NAV.label,
      group: "Approval",
      icon: APPROVAL_NAV.icon,
      action: () => navigate(APPROVAL_NAV.path),
    })
  }

  // Tampilan — preferensi tema light / dark / system.
  for (const { mode, label, Icon, keywords } of THEME_MODES) {
    out.push({
      id: `theme:${mode}`,
      label,
      group: "Tampilan",
      icon: Icon,
      checked: theme === mode,
      keywords,
      action: () => setTheme(mode),
    })
  }

  const allowedApps = filterApps(apps, userRoles)
  for (const app of allowedApps) {
    out.push({
      id: `app:${app.id}`,
      label: app.name,
      group: "Aplikasi",
      icon: AppWindow,
      iconUrl: app.icon_url,
      action: () => openExternal(app.app_url),
    })
  }

  return out
}

/**
 * Filter item palette berdasarkan query.
 *
 * Item cocok kalau label-nya mengandung query ATAU salah satu keyword-nya
 * mengandung query (case-insensitive). Query kosong mengembalikan semua
 * item apa adanya.
 */
export function filterCommandItems(items: CommandItem[], query: string): CommandItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter(
    (it) =>
      it.label.toLowerCase().includes(q) ||
      (it.keywords?.some((k) => k.toLowerCase().includes(q)) ?? false),
  )
}
