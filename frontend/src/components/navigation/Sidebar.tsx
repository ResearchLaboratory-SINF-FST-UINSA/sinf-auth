import { useState, useRef, useEffect, useMemo } from "react"
import { LanguageToggle } from "@/components/language-toggle"
import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  LayoutDashboard,
  User,
  AppWindow,
  ShieldCheck,
  LogOut,
  UserPlus,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronsUpDown,
  Check,
  X,
  Search,
  LayoutGrid,
  ChevronDown,
  ExternalLink,
  CheckCircle2,
  Users,
  Network,
  Terminal,
  Monitor,
  Database,
  Cpu,
  Box,
  HardDrive,
  Globe,
  Share2,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { ModeToggle } from "@/components/mode-toggle"
import { Spinner } from "@/components/Spinner"
import { useAuthStore } from "@/stores/useAuthStore"
import { useLogout, usePortalApps } from "@/api/hooks"
import { useAppName, useAppLogo, useAppDescription, useAppVersion } from "@/components/providers/SettingsProvider"
import { markExplicitLogout } from "@/api/client"
import { isSysAdmin, readAuthRoles, canAccessApprovals } from "@/lib/permissions"
import {
  filterAppsByUserAccess,
  iconContainerClass,
  iconImgClass,
  iconPlaceholderClass,
  sortAppsByDisplayOrder,
} from "@/lib/apps"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

const SIDEBAR_WIDTH_KEY = "sidebar-width"
const SIDEBAR_COLLAPSED_KEY = "sidebar-collapsed"
const APP_GROUP_PREFIX = "sidebar-app-group-" // localStorage key per klaster app

const MIN_WIDTH = 240
const MAX_WIDTH = 420
const DEFAULT_WIDTH = 260

const ACCOUNTS_FALLBACK: AccountItem[] = [
  {
    id: "1",
    name: "Umar Abdul Aziz",
    username: "umar",
    email: "umar@example.com",
    role: "Super Admin",
    initials: "UA",
  },
]

type AccountItem = {
  id: string
  name: string
  username: string
  email: string
  role: string
  initials: string
}

function initialsFromName(name: string) {
  return (
    name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

function authUserToItem(u: {
  id: string
  full_name: string
  username: string
  email: string
  user_type: string
}): AccountItem {
  const name = u.full_name || u.username
  return {
    id: u.id,
    name,
    username: u.username,
    email: u.email,
    role: u.user_type,
    initials: initialsFromName(name),
  }
}

// Menu bawaan (route internal FE). 4 menu setelah Role ditambahkan.
const NAV_ITEMS = [
  { type: "link" as const, label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { type: "link" as const, label: "Profile", path: "/profile", icon: User },
  { type: "link" as const, label: "All Apps", path: "/apps", icon: AppWindow },
  { type: "link" as const, label: "Role", path: "/role", icon: ShieldCheck },
]

// Menu admin — hanya ditampilkan untuk MAIN_Role_SysAdmin / admin / sinf-admin.
const ADMIN_NAV_ITEMS = [
  // Item pertama mengarah ke /admin (overview) yang menampilkan ringkasan
  // tab + warning otorisasi. Item sisanya langsung ke child route.
  { type: "link" as const, label: "Admin Overview", path: "/admin", icon: LayoutGrid },
  { type: "link" as const, label: "Admin Roles", path: "/admin/roles", icon: ShieldCheck },
  { type: "link" as const, label: "Admin Apps", path: "/admin/apps", icon: AppWindow },
  { type: "link" as const, label: "Admin Configuration", path: "/admin/settings", icon: Settings }
]

// Menu approval — ditampilkan untuk approver manapun (SysAdmin, KetuaProdi,
// KetuaLab). Masing-masing approver hanya melihat role request yang
// sesuai scope-nya (disaring FE; backend tetap authoritative).
const APPROVAL_NAV_ITEMS = [
  {
    type: "link" as const,
    label: "Persetujuan Peran",
    path: "/approvals",
    icon: CheckCircle2,
  },
  {
    type: "link" as const,
    label: "Manajemen Pengguna",
    path: "/manage/users",
    icon: Users,
  },
]

// Menu Remote Gateway — 7 tipe koneksi, masing-masing submenu terpisah
// supaya user bisa melompat langsung ke kategori yang dikejar.
const GATEWAY_NAV_ITEMS = [
  { type: "link" as const, label: "SSH Gateway", path: "/gateways/ssh", icon: Terminal },
  { type: "link" as const, label: "RDP / VNC Desktop", path: "/gateways/rdp", icon: Monitor },
  { type: "link" as const, label: "Remote DB (SQL)", path: "/gateways/db", icon: Database },
  { type: "link" as const, label: "Jupyter & Web IDE", path: "/gateways/compute", icon: Cpu },
  { type: "link" as const, label: "Container & Logs", path: "/gateways/containers", icon: Box },
  { type: "link" as const, label: "Object Storage", path: "/gateways/storage", icon: HardDrive },
  { type: "link" as const, label: "Webhook Tunnel", path: "/gateways/tunnel", icon: Globe },
]

// Gateway yang dibagikan fellow member ke user ini.
const GATEWAY_SHARED_NAV_ITEM = {
  type: "link" as const,
  label: "Dibagikan dengan Saya",
  path: "/gateways/shared",
  icon: Share2,
}

// Menu Remote Gateway untuk admin — semua gateway milik semua user.
const ADMIN_GATEWAY_NAV_ITEMS = [
  { type: "link" as const, label: "Semua Gateway", path: "/admin/gateways", icon: LayoutGrid },
  ...GATEWAY_NAV_ITEMS.map((item) => ({
    ...item,
    path: item.path.replace("/gateways/", "/admin/gateways/"),
  })),
]

const GATEWAY_GROUP_KEY = "sidebar-gateway-group-open"
const ADMIN_GATEWAY_GROUP_KEY = "sidebar-admin-gateway-group-open"

type NavLink = (typeof NAV_ITEMS)[number]

type AppEntry = {
  id: string
  name: string
  slug?: string
  app_url: string
  icon_url?: string | null
  category?: string | null
  display_order?: number
  allowed_role_codes?: string[] | null
}

export default function Sidebar() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, savedAccounts, removeSavedAccount, switchActiveAccount, updateUser } =
    useAuthStore()
  const logoutMutation = useLogout()
  const appName = useAppName()
  const appDescription = useAppDescription()
  const appVersion = useAppVersion()
  const appLogo = useAppLogo()
  const appsQ = usePortalApps()

  const displayUser: AccountItem = user ? authUserToItem(user) : ACCOUNTS_FALLBACK[0]

  const knownAccounts: AccountItem[] =
    savedAccounts.length > 0
      ? savedAccounts.map(authUserToItem)
      : user
        ? [authUserToItem(user)]
        : ACCOUNTS_FALLBACK

  const [activeAccountId, setActiveAccountId] = useState<string>(displayUser.id)
  const [showLogoutDialog, setShowLogoutDialog] = useState(false)
  const [showForgetDialog, setShowForgetDialog] = useState(false)
  const [accountToForget, setAccountToForget] = useState<AccountItem | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (user) setActiveAccountId(user.id)
  }, [user?.id])

  function handleLogout() {
    // Set flag supaya interceptor axios tidak trigger refresh-loop saat
    // token sudah di-clear. State lokal (user, cookies) DI-BIARKAN dulu —
    // akan dibersihkan oleh /sso/logout-callback setelah Keycloak
    // end-session selesai, sehingga flow konsisten baik logout dari
    // session password maupun SSO.
    markExplicitLogout()
    logoutMutation.mutate()
  }

  async function handleSwitchAccount(target: AccountItem) {
    if (target.id === activeAccountId) return
    switchActiveAccount(target.id)
    const targetUser = savedAccounts.find((a) => a.id === target.id)
    if (targetUser) {
      updateUser(targetUser)
      setActiveAccountId(target.id)
    }
    // Prefill identifier dengan username akun target — lebih ramah
    // ketik dibanding nama lengkap. Backend /auth/login menerima
    // username ATAU email di kolom `identifier`.
    navigate(`/login?switchTo=${encodeURIComponent(target.username)}`, { replace: true })
  }

  async function handleAddAnotherAccount() {
    navigate("/login?addAccount=1", { replace: true })
  }

  const [isCollapsed, setIsCollapsed] = useState(
    () => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true"
  )
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY)
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH
  })
  const [isResizing, setIsResizing] = useState(false)
  const sidebarRef = useRef<HTMLElement>(null)

  // Group aplikasi di-cluster berdasarkan `category`. Backend belum
  // mengembalikan field ini → fallback ke "Lainnya".
  const appGroups = useMemo(() => {
    // Defensive filter: drop app yang `allowed_role_codes` tidak cocok
    // dengan role user (kalau backend mengirim field ini).
    const userRoles = readAuthRoles().all
    const apps = filterAppsByUserAccess(
      (appsQ.data ?? []) as AppEntry[],
      userRoles,
    )
    // Sortir global sebelum pengelompokan sehingga display_order
    // konsisten lintas group. App dengan display_order=0/null dianggap
    // tanpa urutan dan disisipkan di akhir (alfabetis).
    const sorted = sortAppsByDisplayOrder(apps)
    const map = new Map<string, AppEntry[]>()
    for (const app of sorted) {
      const key = (app.category && app.category.trim()) || "Lainnya"
      const arr = map.get(key) ?? []
      arr.push(app)
      map.set(key, arr)
    }
    // Urutkan tiap grup berdasarkan display_order (default 0 → akhir).
    for (const arr of map.values()) {
      arr.sort((a, b) => {
        const ao = (a as { display_order?: number }).display_order ?? 0
        const bo = (b as { display_order?: number }).display_order ?? 0
        if (ao <= 0 && bo <= 0) return (a.name ?? "").localeCompare(b.name ?? "")
        if (ao <= 0) return 1
        if (bo <= 0) return -1
        return ao - bo
      })
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b))
  }, [appsQ.data])

  // State buka/tutup tiap klaster aplikasi.
  const [openAppGroups, setOpenAppGroups] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {}
    // Inisialisasi dari localStorage kalau sudah ada (akan di-resolve
    // ulang setelah appGroups tersedia di effect berikutnya).
    if (typeof window !== "undefined") {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i)
        if (k && k.startsWith(APP_GROUP_PREFIX)) {
          out[k.slice(APP_GROUP_PREFIX.length)] =
            window.localStorage.getItem(k) === "true"
        }
      }
    }
    return out
  })

  // Setiap kali appGroups berubah, pastikan ada entry untuk default.
  useEffect(() => {
    setOpenAppGroups((prev) => {
      const next = { ...prev }
      let changed = false
      for (const [key] of appGroups) {
        if (!(key in next)) {
          next[key] = true // default terbuka
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [appGroups])

  const toggleAppGroup = (key: string, open: boolean) => {
    setOpenAppGroups((prev) => ({ ...prev, [key]: open }))
    localStorage.setItem(`${APP_GROUP_PREFIX}${key}`, String(open))
  }

  // Filter search: mencakup semua menu + aplikasi per group.
  const userRoles = useMemo(() => readAuthRoles().all, [user?.id])
  const showAdminMenu = useMemo(() => isSysAdmin(userRoles), [userRoles])
  // Approval menu muncul bila user punya role approver (SysAdmin,
  // KetuaProdi, atau KetuaLaboratorium). Pengaruh per-request tetap
  // disaring FE sesuai scope masing-masing approver.
  const showApprovalMenu = useMemo(() => canAccessApprovals(userRoles), [userRoles])

  const filteredNavItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return NAV_ITEMS
    return NAV_ITEMS.filter((n) => n.label.toLowerCase().includes(q))
  }, [searchQuery])

  const filteredAdminNavItems = useMemo(() => {
    if (!showAdminMenu) return []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return ADMIN_NAV_ITEMS
    return ADMIN_NAV_ITEMS.filter((n) => n.label.toLowerCase().includes(q))
  }, [showAdminMenu, searchQuery])

  const filteredApprovalNavItems = useMemo(() => {
    if (!showApprovalMenu) return []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return APPROVAL_NAV_ITEMS
    return APPROVAL_NAV_ITEMS.filter((n) => n.label.toLowerCase().includes(q))
  }, [showApprovalMenu, searchQuery])

  const filteredGatewayNavItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const all = [...GATEWAY_NAV_ITEMS, GATEWAY_SHARED_NAV_ITEM]
    if (!q) return all
    return all.filter((n) => n.label.toLowerCase().includes(q))
  }, [searchQuery])

  const filteredAdminGatewayNavItems = useMemo(() => {
    if (!showAdminMenu) return []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return ADMIN_GATEWAY_NAV_ITEMS
    return ADMIN_GATEWAY_NAV_ITEMS.filter((n) => n.label.toLowerCase().includes(q))
  }, [showAdminMenu, searchQuery])

  const filteredAppGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return appGroups
    const out: Array<[string, AppEntry[]]> = []
    for (const [cat, apps] of appGroups) {
      const matchedApps = apps.filter((a) => {
        if (a.name.toLowerCase().includes(q)) return true
        if (a.slug && a.slug.toLowerCase().includes(q)) return true
        if (cat.toLowerCase().includes(q)) return true
        return false
      })
      const groupMatches = cat.toLowerCase().includes(q)
      if (groupMatches || matchedApps.length > 0) {
        out.push([cat, matchedApps.length > 0 ? matchedApps : apps])
      }
    }
    return out
  }, [searchQuery, appGroups])

  const searchActive = searchQuery.trim().length > 0

  const isActive = (path: string) => location.pathname === path

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return
      const newWidth = e.clientX
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth)
        localStorage.setItem(SIDEBAR_WIDTH_KEY, newWidth.toString())
      }
    }

    const handleMouseUp = () => setIsResizing(false)

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove)
      document.addEventListener("mouseup", handleMouseUp)
      document.body.style.cursor = "col-resize"
      document.body.style.userSelect = "none"
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove)
      document.removeEventListener("mouseup", handleMouseUp)
      document.body.style.cursor = "default"
      document.body.style.userSelect = "auto"
    }
  }, [isResizing])

  useEffect(() => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, isCollapsed.toString())
  }, [isCollapsed])

  // Dengarkan event "sidebar-toggle" dari GeneralSettingsPage.
  // Pakai CustomEvent ber-detail agar tidak ada round-trip localStorage
  // (lambat & rentan race condition saat React batch update).
  useEffect(() => {
    const handleSidebarEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ collapsed?: boolean }>).detail
      if (detail && typeof detail.collapsed === "boolean") {
        setIsCollapsed(detail.collapsed)
      } else {
        const savedState = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true"
        setIsCollapsed(savedState)
      }
    }

    window.addEventListener("sidebar-toggle", handleSidebarEvent as EventListener)
    return () => window.removeEventListener("sidebar-toggle", handleSidebarEvent as EventListener)
  }, [])

  const handleLogoutClick = () => {
    if (knownAccounts.length > 1) {
      setShowLogoutDialog(true)
    } else {
      handleLogout()
    }
  }

  return (
    <>
      <aside
        ref={sidebarRef}
        className={`border-r bg-white dark:bg-zinc-950 flex flex-col justify-between h-screen sticky top-0 transition-[width] duration-200 ease-out z-20 select-none ${
          isCollapsed ? "w-16" : ""
        }`}
        style={{ width: isCollapsed ? "68px" : `${sidebarWidth}px` }}
      >
{/* Header Logo & Expand/Collapse */}
        <div className="h-14 border-b flex items-center justify-between px-3 gap-2 shrink-0">
          {!isCollapsed ? (
            <>
              <div
                role="button"
                tabIndex={0}
                onClick={() => navigate("/portal")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    navigate("/portal")
                  }
                }}
                className="flex items-center gap-2.5 min-w-0 hover:opacity-80 transition-opacity cursor-pointer select-none"
                title="Kembali ke Portal"
              >
                <img
                  src={appLogo}
                  alt={appName}
                  className="h-8 w-auto max-w-[32px] object-contain shrink-0"
                />
                {/* Bungkus teks nama & deskripsi secara vertikal */}
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm tracking-tight text-foreground truncate leading-tight">
                      {appName || "One-Auth by Azizlab"}
                    </span>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground">
                      {appVersion || "v0.2.0"}
                    </span>
                  </div>
                  <span className="text-[10px] text-muted-foreground leading-tight truncate">
                    {appDescription || "Portal Layanan & Aplikasi"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-muted-foreground transition-colors shrink-0"
                onClick={() => setIsCollapsed(true)}
                title="Tutup sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </>
          ) : (
            <div className="w-full flex justify-center items-center">
              <button
                type="button"
                className="group relative h-9 w-9 flex items-center justify-center rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                onClick={() => setIsCollapsed(false)}
                title="Buka sidebar"
              >
                <img
                  src={appLogo}
                  alt={appName}
                  className="h-6 w-auto max-w-[26px] object-contain transition-opacity duration-150 group-hover:opacity-0"
                />
                <PanelLeftOpen className="h-4 w-4 absolute text-primary opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
              </button>
            </div>
          )}
        </div>

        {/* Search Bar */}
        <div className="p-2 border-b border-zinc-100 dark:border-zinc-800/60 shrink-0">
          {!isCollapsed ? (
            <div className="relative flex items-center">
              <Search className="absolute left-2.5 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Cari menu & aplikasi..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-8 pl-8 pr-7 text-xs rounded-md bg-zinc-100/80 dark:bg-zinc-900 border border-transparent focus:border-primary/40 focus:bg-background focus:outline-none transition-all placeholder:text-muted-foreground/70"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setIsCollapsed(false)
                  setTimeout(() => searchInputRef.current?.focus(), 150)
                }}
                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-muted-foreground transition-colors"
                title="Cari"
              >
                <Search className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* List Menu + Group Aplikasi */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 space-y-4">
          {/* Menu bawaan */}
          <div className="space-y-1">
            {!isCollapsed && (
              <p className="px-2.5 py-1 text-[10px] font-semibold text-primary uppercase tracking-wider flex items-center gap-1">
                Menu
              </p>
            )}
            {filteredNavItems.length === 0 && filteredGatewayNavItems.length === 0 ? (
              !isCollapsed && (
                <p className="px-2.5 py-1 text-xs text-muted-foreground">Tidak ada menu.</p>
              )
            ) : (
              filteredNavItems.map((entry) => (
                <SidebarLink
                  key={entry.path}
                  entry={entry}
                  isActive={isActive}
                  isCollapsed={isCollapsed}
                />
              ))
            )}

            {/* Submenu Remote Gateway — 7 tipe koneksi + "Dibagikan dengan Saya".
                Collapsible, state buka/tutup disimpan di localStorage. */}
            {filteredGatewayNavItems.length > 0 && (
              <GatewayNavGroup
                label="Remote Gateway"
                icon={Network}
                items={filteredGatewayNavItems}
                storageKey={GATEWAY_GROUP_KEY}
                isCollapsed={isCollapsed}
                isActive={isActive}
              />
            )}
          </div>

          {/* Group Approval (SysAdmin, KetuaProdi, KetuaLab). Approver
              melihat pengajuan sesuai scope-nya. Pemisah visual halus dengan
              border-t agar tidak tercampur menu user biasa. */}
          {showApprovalMenu && filteredApprovalNavItems.length > 0 && (
            <div className="space-y-1 pt-3 border-t border-border/60">
              {!isCollapsed && (
                <p className="px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Approval
                </p>
              )}
              {filteredApprovalNavItems.map((entry) => (
                <SidebarLink
                  key={entry.path}
                  entry={entry}
                  isActive={isActive}
                  isCollapsed={isCollapsed}
                />
              ))}
            </div>
          )}

          {/* Group Admin (hanya SysAdmin). Pemisah visual halus dengan border-t
              agar menu admin tidak tercampur dengan menu user biasa. */}
          {showAdminMenu && filteredAdminNavItems.length > 0 && (
            <div className="space-y-1 pt-3 border-t border-border/60">
              {!isCollapsed && (
                <p className="px-2.5 py-1 text-[10px] font-semibold text-primary uppercase tracking-wider flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3" /> Admin
                </p>
              )}
              {filteredAdminNavItems.map((entry) => (
                <SidebarLink
                  key={entry.path}
                  entry={entry}
                  isActive={isActive}
                  isCollapsed={isCollapsed}
                />
              ))}

              {/* Submenu Remote Gateway versi admin — semua gateway milik
                  semua user, dengan aksi reset kredensial. */}
              {filteredAdminGatewayNavItems.length > 0 && (
                <GatewayNavGroup
                  label="Remote Gateway"
                  icon={Network}
                  items={filteredAdminGatewayNavItems}
                  storageKey={ADMIN_GATEWAY_GROUP_KEY}
                  isCollapsed={isCollapsed}
                  isActive={isActive}
                />
              )}
            </div>
          )}

          {/* Group aplikasi dinamis (short cut) */}
          {filteredAppGroups.length > 0 && (
            <div className="space-y-1">
              {!isCollapsed && (
                <p className="px-2.5 py-1 text-[10px] font-semibold text-primary uppercase tracking-wider flex items-center gap-1">
                  Aplikasi Saya
                </p>
              )}
              {filteredAppGroups.map(([category, apps]) => {
                const isOpen = searchActive || (openAppGroups[category] ?? true)
                return (
                  <AppGroup
                    key={category}
                    category={category}
                    apps={apps}
                    isOpen={isOpen}
                    onOpenChange={(open) => toggleAppGroup(category, open)}
                    isCollapsed={isCollapsed}
                  />
                )
              })}
            </div>
          )}

          {/* State search kosong total */}
          {searchActive &&
            filteredNavItems.length === 0 &&
            filteredGatewayNavItems.length === 0 &&
            filteredAdminGatewayNavItems.length === 0 &&
            filteredAppGroups.length === 0 && (
              <div className="text-center py-6 px-2 text-xs text-muted-foreground">
                Tidak ada hasil untuk "{searchQuery}"
              </div>
            )}
        </div>

        {/* Footer Profil, Switch Theme, Settings & Logout */}
        <div className="p-2 border-t bg-zinc-50/75 dark:bg-zinc-900/50 space-y-1.5 shrink-0 flex flex-col">
          {isCollapsed ? (
            <div className="flex flex-col gap-1 justify-center">
              <LanguageToggle isCollapsed={isCollapsed} />
              <ModeToggle isCollapsed={isCollapsed} />
              <Link
                to="/settings"
                className="h-8 w-8 flex items-center justify-center rounded-md text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 transition-colors mx-auto"
                title="Settings"
                aria-label="Settings"
              >
                <Settings className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              <LanguageToggle isCollapsed={false} />
              <ModeToggle isCollapsed={false} />
              <Link
                to="/settings"
                className="h-8 flex items-center justify-center gap-1.5 rounded-md text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 transition-colors"
                title="Settings"
                aria-label="Settings"
              >
                <Settings className="h-4 w-4" />
                <span>Settings</span>
              </Link>
            </div>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              className={`w-full h-12 flex items-center rounded-lg ${
                isCollapsed ? "justify-center px-0" : "justify-between px-2"
              } hover:bg-white dark:hover:bg-zinc-800 border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700 transition-colors`}
              title={isCollapsed ? displayUser.name : undefined}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Avatar className="h-7 w-7 shrink-0">
                  <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
                    {displayUser.initials}
                  </AvatarFallback>
                </Avatar>
                {!isCollapsed && (
                  <div className="flex flex-col text-left truncate leading-tight">
                    <span className="text-xs font-semibold truncate">{displayUser.name}</span>
                    <span className="text-[10px] text-muted-foreground truncate">
                      {displayUser.role}
                    </span>
                  </div>
                )}
              </div>
              {!isCollapsed && (
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              )}
            </DropdownMenuTrigger>

            <DropdownMenuContent side={isCollapsed ? "right" : "top"} align="start" className="w-64 mb-2">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-xs">Profil Akun</DropdownMenuLabel>
                <DropdownMenuItem className="cursor-pointer" asChild>
                  <Link to="/profile" className="flex items-center w-full">
                    <User className="mr-2 h-4 w-4" /> Lihat Profil Lengkap
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuGroup>

              <DropdownMenuSeparator />

              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[11px] text-muted-foreground font-normal">
                  Ganti Akun Terdaftar
                </DropdownMenuLabel>
                {knownAccounts.length === 0 && (
                  <p className="px-2 py-2 text-[11px] text-muted-foreground">
                    Belum ada akun tersimpan di browser ini.
                  </p>
                )}
                {knownAccounts.map((acc) => {
                  const isActiveAcc = activeAccountId === acc.id
                  return (
                    <DropdownMenuItem
                      key={acc.id}
                      onClick={() => handleSwitchAccount(acc)}
                      disabled={isActiveAcc}
                      className="flex items-center justify-between cursor-pointer group"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar className="h-5 w-5 shrink-0">
                          <AvatarFallback className="text-[9px]">{acc.initials}</AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col leading-tight min-w-0">
                          <span className="text-xs font-medium truncate">@{acc.username}</span>
                          <span className="text-[10px] text-muted-foreground truncate">
                            {acc.email}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isActiveAcc ? (
                          <Check className="h-3.5 w-3.5 text-primary" />
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setAccountToForget(acc)
                              setShowForgetDialog(true)
                            }}
                            className="opacity-0 group-hover:opacity-100 h-5 w-5 inline-flex items-center justify-center rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-all"
                            title={`Logout akun ${acc.name}`}
                            aria-label={`Logout akun ${acc.name}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuGroup>

              <DropdownMenuSeparator />
              <DropdownMenuItem className="cursor-pointer text-xs" onClick={handleAddAnotherAccount}>
                <UserPlus className="mr-2 h-3.5 w-3.5" /> Tambah Akun Lain
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onClick={handleLogoutClick}
            disabled={logoutMutation.isPending}
            className={`w-full h-8 flex items-center rounded-md text-xs font-medium text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200/60 dark:border-red-900/40 transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
              isCollapsed ? "justify-center px-0" : "justify-start px-2.5 gap-2"
            }`}
            title={isCollapsed ? "Logout" : undefined}
          >
            {logoutMutation.isPending ? (
              <Spinner size="sm" showDots={false} />
            ) : (
              <LogOut className="h-3.5 w-3.5 shrink-0" />
            )}
            {!isCollapsed && (
              <span>{logoutMutation.isPending ? "Memproses..." : "Logout"}</span>
            )}
          </button>
        </div>
      </aside>

      {/* Resize Handle Strip */}
      <div
        className="w-1 bg-transparent hover:bg-primary/20 cursor-col-resize active:bg-primary/40 transition-colors z-20"
        onMouseDown={() => setIsResizing(true)}
      />

      {/* Logout Confirmation Dialog */}
      <Dialog open={showLogoutDialog} onOpenChange={setShowLogoutDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Logout</DialogTitle>
            <DialogDescription>
              Anda memiliki beberapa akun yang terdaftar. Pilih bagaimana cara logout:
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Button
              onClick={() => {
                setShowLogoutDialog(false)
                handleLogout()
              }}
              className="w-full"
              variant="outline"
            >
              Logout Akun Aktif Saja
            </Button>
            <Button
              onClick={() => {
                setShowLogoutDialog(false)
                localStorage.removeItem("onegate_saved_accounts")
                handleLogout()
              }}
              className="w-full bg-red-600 hover:bg-red-700 text-white"
            >
              Logout Semua Akun
            </Button>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowLogoutDialog(false)}>
              Batal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi lupa akun */}
      <Dialog
        open={showForgetDialog}
        onOpenChange={(open) => {
          setShowForgetDialog(open)
          if (!open) setAccountToForget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Logout Akun?</DialogTitle>
            <DialogDescription>
              {accountToForget
                ? `Akun "${accountToForget.name}" akan dihapus dari daftar ganti akun di browser ini. Anda harus login kembali untuk mengaksesnya.`
                : "Akun ini akan dihapus dari daftar ganti akun di browser ini."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setShowForgetDialog(false)
                setAccountToForget(null)
              }}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              className="bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700"
              onClick={() => {
                if (accountToForget) removeSavedAccount(accountToForget.id)
                setShowForgetDialog(false)
                setAccountToForget(null)
              }}
            >
              Logout
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function SidebarLink({
  entry,
  isActive,
  isCollapsed,
}: {
  entry: NavLink
  isActive: (path: string) => boolean
  isCollapsed: boolean
}) {
  const Icon = entry.icon
  const active = isActive(entry.path)

  return (
    <Link
      to={entry.path}
      className={`w-full h-9 flex items-center rounded-md text-sm font-medium transition-all ${
        active
          ? "bg-primary/10 text-primary font-semibold border-l-2 border-primary"
          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
      } ${isCollapsed ? "justify-center px-0" : "justify-start px-2.5 gap-2.5"}`}
      title={isCollapsed ? entry.label : undefined}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {!isCollapsed && <span className="truncate">{entry.label}</span>}
    </Link>
  )
}

function GatewayNavGroup({
  label,
  icon: GroupIcon,
  items,
  storageKey,
  isCollapsed,
  isActive,
}: {
  label: string
  icon: React.ComponentType<{ className?: string }>
  items: NavLink[]
  storageKey: string
  isCollapsed: boolean
  isActive: (path: string) => boolean
}) {
  const [isOpen, setIsOpen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== "false"
    } catch {
      return true
    }
  })

  function toggle(open: boolean) {
    setIsOpen(open)
    try {
      localStorage.setItem(storageKey, String(open))
    } catch {
      // localStorage tidak tersedia (mode privat) — abaikan.
    }
  }

  if (isCollapsed) {
    return (
      <div className="space-y-1" title={label}>
        {items.map((entry) => {
          const Icon = entry.icon
          return (
            <Link
              key={entry.path}
              to={entry.path}
              className={`w-full h-9 flex items-center justify-center rounded-md transition-all ${
                isActive(entry.path)
                  ? "bg-primary/10 text-primary"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
              }`}
              title={entry.label}
              aria-label={entry.label}
            >
              <Icon className="h-4 w-4 shrink-0" />
            </Link>
          )
        })}
      </div>
    )
  }

  return (
    <Collapsible open={isOpen} onOpenChange={toggle}>
      <CollapsibleTrigger className="group/trigger w-full h-9 flex items-center justify-between px-2.5 rounded-md text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 transition-all">
        <div className="flex items-center gap-2.5 min-w-0">
          <GroupIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{label}</span>
          <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-muted px-1 text-[10px] font-medium text-muted-foreground tabular-nums">
            {items.length}
          </span>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 text-muted-foreground group-hover/trigger:text-foreground ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-0.5 pt-1.5">
        {items.map((entry) => {
          const Icon = entry.icon
          const active = isActive(entry.path)
          return (
            <Link
              key={entry.path}
              to={entry.path}
              className={`relative w-full h-8 flex items-center rounded-md pl-3 pr-2.5 gap-2.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-primary/10 text-primary"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
              }`}
              title={entry.label}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate flex-1">{entry.label}</span>
            </Link>
          )
        })}
      </CollapsibleContent>
    </Collapsible>
  )
}

function AppGroup({
  category,
  apps,
  isOpen,
  onOpenChange,
  isCollapsed,
}: {
  category: string
  apps: AppEntry[]
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  isCollapsed: boolean
}) {
  // Saat sidebar di-tutup: render SETIAP app sebagai tombol icon terpisah
  // (1 klik langsung buka app). Tambahkan separator halus antar-kategori
  // bila ada >1 kategori supaya konteks tetap jelas tanpa makan ruang.
  if (isCollapsed) {
    return (
      <div className="space-y-1" title={category}>
        {apps.map((app) => (
          <a
            key={app.id}
            href={app.app_url}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-9 flex items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 transition-colors"
            title={`Buka ${app.name} di tab baru`}
            aria-label={`Buka ${app.name} di tab baru`}
          >
            {app.icon_url ? (
              <span className={`${iconContainerClass} h-6 w-6 rounded-sm`}>
                <img
                  src={app.icon_url}
                  alt={app.name}
                  className={iconImgClass}
                />
              </span>
            ) : (
              <AppWindow className={`h-5 w-5 ${iconPlaceholderClass}`} />
            )}
          </a>
        ))}
      </div>
    )
  }

  // Saat sidebar terbuka: collapsible dengan header kategori + daftar app.
  // Layout dibersihkan: header lebih ringkas, item pakai indent konsisten,
  // border kiri tipis sebagai accent ketika di-hover.
  return (
    <Collapsible open={isOpen} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="group/trigger w-full h-9 flex items-center justify-between px-2.5 rounded-md text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 transition-all">
        <div className="flex items-center gap-2.5 min-w-0">
          <AppWindow className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{category}</span>
          <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-muted px-1 text-[10px] font-medium text-muted-foreground tabular-nums">
            {apps.length}
          </span>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 text-muted-foreground group-hover/trigger:text-foreground ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-0.5 pt-1.5">
        {apps.map((app) => (
          <a
            key={app.id}
            href={app.app_url}
            target="_blank"
            rel="noopener noreferrer"
            className="relative w-full h-8 flex items-center rounded-md pl-3 pr-2.5 gap-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 transition-colors group/app"
            title={`Buka ${app.name} di tab baru`}
          >
            {/* Accent bar kiri saat hover — penanda visual "row aktif". */}
            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-primary opacity-0 group-hover/app:opacity-100 transition-opacity" />
            {app.icon_url ? (
              <span className={`${iconContainerClass} h-6 w-6 rounded-sm shrink-0`}>
                <img
                  src={app.icon_url}
                  alt={app.name}
                  className={iconImgClass}
                />
              </span>
            ) : (
              <AppWindow className={`h-5 w-5 shrink-0 ${iconPlaceholderClass}`} />
            )}
            <span className="truncate flex-1">{app.name}</span>
            <ExternalLink className="h-3 w-3 text-muted-foreground opacity-0 group-hover/app:opacity-100 transition-opacity shrink-0" />
          </a>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}
