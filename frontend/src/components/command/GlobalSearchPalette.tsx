/**
 * @components/command/GlobalSearchPalette
 *
 * Command palette / global search. Dibuka dengan `Ctrl+K` (atau `Cmd+K`
 * di macOS) dari mana saja di aplikasi. Berfungsi independen dari
 * state collapse/expand sidebar — saat sidebar tertutup, klik `Ctrl+K`
 * tetap membuka palette tanpa mengubah layout.
 *
 * Sumber data:
 *   - Nav items (Dashboard, Profile, Role, All Apps, dll.)
 *   - Admin nav (Roles, Apps, Settings) — difilter sesuai role user
 *   - Approval nav (untuk approver)
 *   - Portal apps (dari `/api/portal/apps`) — link eksternal
 *
 * Posisi dialog: top-anchor `sm:top-[10vh]` dengan override translate-y
 * supaya dialog memanjang ke BAWAH dari anchor (bukan center seperti
 * default base-ui). List di-scroll internal bila melebihi max-height.
 *
 * Aksi:
 *   - Enter / klik → navigasi ke route atau buka URL eksternal di tab baru
 *   - ↑/↓ → navigasi item
 *   - Esc / klik backdrop → tutup palette
 */

import { useEffect, useMemo, useRef, useState } from "react"
import type { ComponentType } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import {
  Search,
  LayoutDashboard,
  User,
  AppWindow,
  ShieldCheck,
  Settings,
  CheckCircle2,
  ExternalLink,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog"
import { usePortalApps } from "@/api/hooks"
import { isSysAdmin, canAccessApprovals, readAuthRoles } from "@/lib/permissions"
import {
  filterAppsByUserAccess,
  iconContainerClass,
  iconImgClass,
  iconPlaceholderClass,
} from "@/lib/apps"
import { AUTH_COOKIE, readCookie } from "@/lib/cookies"

type IconComponent = ComponentType<{ className?: string }>

interface NavItem {
  label: string
  icon: IconComponent
  path: string
}

interface CommandItem {
  id: string
  label: string
  group: string
  icon: IconComponent
  iconUrl?: string | null
  action: () => void
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, path: "/dashboard" },
  { label: "Profile", icon: User, path: "/profile" },
  { label: "All Apps", icon: AppWindow, path: "/apps" },
  { label: "Role", icon: ShieldCheck, path: "/role" },
]

const ADMIN_NAV_ITEMS: NavItem[] = [
  { label: "Admin Overview", icon: ShieldCheck, path: "/admin" },
  { label: "Admin Roles", icon: ShieldCheck, path: "/admin/roles" },
  { label: "Admin Apps", icon: AppWindow, path: "/admin/apps" },
  { label: "Admin Configuration", icon: Settings, path: "/admin/settings" },
]

const APPROVAL_NAV: NavItem = {
  label: "Persetujuan Peran",
  icon: CheckCircle2,
  path: "/approvals",
}

type PortalApp = {
  id: string
  name: string
  slug: string
  app_url: string
  icon_url?: string | null
  display_order: number
  category?: string | null
  allowed_role_codes?: string[]
}

export function GlobalSearchPalette() {
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Tentukan apakah user ter-autentikasi. GlobalSearchPalette di-mount di
  // root untuk SEMUA route — termasuk landing page publik `/` di mana
  // user belum login. Penting: kita TIDAK boleh fire `usePortalApps` kalau
  // tidak ada token, karena endpoint `/api/portal/apps` butuh auth dan 401
  // akan trigger axios interceptor untuk redirect ke /login (lihat
  // `AuthSessionBridge` + `client.ts` interceptor).
  const hasToken = Boolean(readCookie(AUTH_COOKIE.accessToken))

  // Hanya fetch portal apps kalau user sudah login (punya token). Saat
  // token tidak ada, query di-skip sehingga tidak ada request yang 401.
  const appsQ = usePortalApps({ enabled: hasToken })

  const items: CommandItem[] = useMemo(() => {
    const out: CommandItem[] = []
    const userRoles = readAuthRoles().all

    for (const it of NAV_ITEMS) {
      out.push({
        id: `nav:${it.path}`,
        label: it.label,
        group: "Navigasi",
        icon: it.icon,
        action: () => navigate(it.path),
      })
    }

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

    const apps = filterAppsByUserAccess(
      (appsQ.data ?? []) as PortalApp[],
      userRoles,
    )
    for (const app of apps) {
      out.push({
        id: `app:${app.id}`,
        label: app.name,
        group: "Aplikasi",
        icon: AppWindow,
        iconUrl: app.icon_url,
        action: () => {
          const win = window.open(app.app_url, "_blank")
          if (win) {
            win.opener = null
          }
        },
      })
    }

    return out
  }, [navigate, appsQ.data])

  // Reset saat dibuka/tutup.
  useEffect(() => {
    if (open) {
      setQuery("")
      setActiveIndex(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((it) => it.label.toLowerCase().includes(q))
  }, [items, query])

  const grouped = useMemo(() => {
    const map = new Map<string, CommandItem[]>()
    for (const it of filtered) {
      const arr = map.get(it.group) ?? []
      arr.push(it)
      map.set(it.group, arr)
    }
    return Array.from(map.entries())
  }, [filtered])

  const flatList = useMemo(() => grouped.flatMap(([, arr]) => arr), [grouped])

  // Global Ctrl+K / Cmd+K listener. Suppress default browser behavior
  // (Chrome: focus address bar).
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isShortcut = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"
      if (isShortcut) {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    document.addEventListener("keydown", handler)
    return () => document.removeEventListener("keydown", handler)
  }, [])

  // Tutup palette saat route berubah (user klik item → navigate).
  useEffect(() => {
    setOpen(false)
  }, [location.pathname])

  // Scroll active item into view saat keyboard navigation.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-cmd-index="${activeIndex}"]`,
    )
    el?.scrollIntoView({ block: "nearest" })
  }, [activeIndex])

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault()
      setOpen(false)
      return
    }
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActiveIndex((i) => Math.min(i + 1, Math.max(flatList.length - 1, 0)))
      return
    }
    if (e.key === "ArrowUp") {
      e.preventDefault()
      setActiveIndex((i) => Math.max(i - 1, 0))
      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      const it = flatList[activeIndex]
      if (it) it.action()
    }
  }

  let runningIndex = 0

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        // Override default base-ui centering:
        //   `top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2`
        // menjadi top-anchor 10vh dari atas, tanpa vertical centering,
        // supaya dialog memanjang ke BAWAH (bukan naik ke atas dan
        // tertutup header saat konten panjang).
        className="p-0 gap-0 !max-w-3xl sm:top-[10vh] sm:translate-y-0 sm:max-h-[80vh] flex flex-col [&>button]:hidden"
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">Pencarian global</DialogTitle>
        <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0 justify-between">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik untuk mencari halaman, peran, atau aplikasi…"
              className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground min-w-0"
              autoComplete="off"
              spellCheck={false}
              onKeyDown={(e) => {
                // Handle khusus untuk input
                if (e.key === "Escape") {
                  e.preventDefault()
                  e.stopPropagation()
                  setOpen(false)
                  return
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  e.stopPropagation()
                  setActiveIndex((i) => Math.min(i + 1, Math.max(flatList.length - 1, 0)))
                  return
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault()
                  e.stopPropagation()
                  setActiveIndex((i) => Math.max(i - 1, 0))
                  return
                }
                if (e.key === "Enter") {
                  e.preventDefault()
                  e.stopPropagation()
                  const it = flatList[activeIndex]
                  if (it) it.action()
                }
              }}
            />
          </div>
          
          <kbd className="hidden sm:inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 text-[10px] font-medium text-muted-foreground shrink-0 ml-2">
            ESC
          </kbd>
        </div>
        

        <div ref={listRef} className="flex-1 overflow-y-auto p-1 min-h-0">
          {flatList.length === 0 ? (
            <div className="px-3 py-10 text-center text-sm text-muted-foreground">
              {query
                ? `Tidak ada hasil untuk "${query}".`
                : "Ketik untuk mencari."}
            </div>
          ) : (
            grouped.map(([group, items]) => (
              <div key={group} className="pb-1">
                <p className="px-3 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  {group}
                </p>
                {items.map((it) => {
                  const idx = runningIndex++
                  const Icon = it.icon
                  return (
                    <button
                      type="button"
                      key={it.id}
                      data-cmd-index={idx}
                      onClick={() => it.action()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left transition-colors ${
                        idx === activeIndex
                          ? "bg-primary/10 text-primary"
                          : "text-foreground hover:bg-muted"
                      }`}
                    >
                      {/* Render Icon sama persis dengan Sidebar */}
                      {it.iconUrl ? (
                        <span className={`${iconContainerClass} h-5 w-5 rounded-sm shrink-0`}>
                          <img
                            src={it.iconUrl}
                            alt={it.label}
                            className={iconImgClass}
                          />
                        </span>
                      ) : Icon ? (
                        <Icon className="h-4 w-4 shrink-0 opacity-70" />
                      ) : (
                        <AppWindow className={`h-4 w-4 shrink-0 ${iconPlaceholderClass}`} />
                      )}

                      <span className="flex-1 truncate">{it.label}</span>
                      {it.id.startsWith("app:") && (
                        <ExternalLink className="h-3 w-3 text-muted-foreground opacity-60" />
                      )}
                      {idx === activeIndex && (
                        <span className="text-[10px] text-muted-foreground">
                          ↵
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div className="border-t px-3 py-2 flex items-center justify-between text-[10px] text-muted-foreground shrink-0">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="rounded border bg-background px-1.5 py-0.5">↑</kbd>
              <kbd className="rounded border bg-background px-1.5 py-0.5">↓</kbd>
              navigasi
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border bg-background px-1.5 py-0.5">↵</kbd>
              buka
            </span>
          </div>
          <span>{flatList.length} hasil</span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
