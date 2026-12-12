import { useState, useMemo, useEffect, useCallback } from "react"
import { useNavigate } from "react-router-dom"
import {
  AppWindow,
  CircleAlert,
  LayoutGrid,
  List,
  Search,
  Star,
  ArrowUpDown,
  X,
  Tag,
  ChevronDown,
  ArrowRight,
  User,
  Settings,
  LogOut,
  UserPlus,
  Check,
  Blocks,
  LayoutDashboard,
  ShieldCheck,
  Wrench,
  AlertTriangle,
  CheckCircle2,
  Lock,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ModeToggle } from "@/components/mode-toggle"
import { useAuthStore } from "@/stores/useAuthStore"
import { useLogout, usePortalApps } from "@/api/hooks"
import { useAppName, useAppLogo, useAppDescription, useAppVersion } from "@/components/providers/SettingsProvider"
import {
  iconContainerClass,
  iconImgClass,
  sortAppsByDisplayOrder,
  filterAppsByUserAccess,
} from "@/lib/apps"
import { readAuthRoles } from "@/lib/permissions"
import { markExplicitLogout } from "@/api/client"

// ─── Types ───────────────────────────────────────────────────────────────────

type ViewMode = "grid" | "list"
type SortMode = "default" | "name-asc" | "favorites"
type ModuleStatus = "online" | "maintenance" | "down"

type AccountItem = {
  id: string
  name: string
  username: string
  email: string
  role: string
  initials: string
}

interface CustomCategory {
  id: string
  label: string
  color: string
}

interface InternalModule {
  id: string
  name: string
  path: string
  version: string
  shortDesc: string
  fullDesc: string
  status: ModuleStatus
  statusMessage?: string
  icon: any
  isPrimary?: boolean
}

// ─── Mock Daftar Modul Internal ──────────────────────────────────────────────

const AVAILABLE_MODULES: InternalModule[] = [
  {
    id: "mod-dashboard",
    name: "Dashboard Utama",
    path: "/dashboard",
    version: "v2.4.0",
    shortDesc: "Pusat ringkasan metriks, notifikasi peran, dan aktivitas pengguna.",
    fullDesc:
      "Portal monitoring terpusat untuk melihat ringkasan hak akses, pengajuan izin aktif, log aktivitas akun, serta analitik integrasi SSO lintas aplikasi internal.",
    status: "online",
    icon: LayoutDashboard,
    isPrimary: true,
  },
  {
    id: "mod-role",
    name: "Role & Permission Center",
    path: "/role",
    version: "v1.8.2",
    shortDesc: "Manajemen hak akses, katalog role, dan pengajuan izin.",
    fullDesc:
      "Pengelolaan role dinamis berbasis Keycloak Authorization Services, permohonan delegasi hak akses ke pengelola lab atau prodi, dan audit trail perizinan akun.",
    status: "online",
    icon: ShieldCheck,
  },
  {
    id: "mod-approvals",
    name: "Persetujuan Peran (Approvals)",
    path: "/approvals",
    version: "v1.2.0-beta",
    shortDesc: "Panel persetujuan pengajuan peran bagi verifikator & approver.",
    fullDesc:
      "Modul sedang dalam optimalisasi skema sinkronisasi token otomatis. Beberapa fungsi peninjauan berkas ditunda sementara.",
    // status: "maintenance",
    status: "online",
    statusMessage: "Maintenance Terjadwal: Peningkatan performa verifikasi sinkronisasi SSO hingga 23:00 WIB.",
    icon: CheckCircle2,
  },
  {
    id: "mod-sysadmin",
    name: "Admin Configuration",
    path: "/admin/settings",
    version: "v2.0.1",
    shortDesc: "Konfigurasi terpusat gateway portal dan integrasi OAuth2/OIDC.",
    fullDesc:
      "Layanan konfigurasi server gateway mendeteksi anomali koneksi socket internal dan sedang dipulihkan oleh tim infrastruktur.",
    // status: "down",
    status: "online",
    statusMessage: "Layanan Offline: Gagal terhubung ke microservice gateway konfigurasi. Tim sedang menangani.",
    icon: Wrench,
  },
]

// ─── Storage & Helper Functions ──────────────────────────────────────────────

const LS_FAVORITES_KEY = "portal_app_favorites"
const LS_CATEGORIES_KEY = "portal_app_categories"
const LS_CUSTOM_CATEGORIES_KEY = "portal_app_custom_categories"

const DEFAULT_COLORS = [
  "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
  "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
  "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  "bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  "bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300",
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300",
]

function loadFromLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function saveToLS<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Silently ignore
  }
}

function generateId(): string {
  return Math.random().toString(36).slice(2, 9)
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

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function OneGatePortalPage() {
  const navigate = useNavigate()
  const { user, savedAccounts, removeSavedAccount, switchActiveAccount, updateUser } = useAuthStore()
  const logoutMutation = useLogout()
  const appName = useAppName()
  const appLogo = useAppLogo()
  const appsQ = usePortalApps()
  const appDescription = useAppDescription()
  const appVersion = useAppVersion()
  const userRoles = useMemo(() => readAuthRoles().all, [user?.id])

  const displayUser: AccountItem = user
    ? authUserToItem(user)
    : {
        id: "1",
        name: "Umar Abdul Aziz",
        username: "umar",
        email: "umar@example.com",
        role: "Super Admin",
        initials: "UA",
      }

  const knownAccounts: AccountItem[] =
    savedAccounts.length > 0
      ? savedAccounts.map(authUserToItem)
      : [displayUser]

  const [activeAccountId, setActiveAccountId] = useState<string>(displayUser.id)
  const [showLogoutDialog, setShowLogoutDialog] = useState(false)
  const [showForgetDialog, setShowForgetDialog] = useState(false)
  const [accountToForget, setAccountToForget] = useState<AccountItem | null>(null)

  useEffect(() => {
    if (user) setActiveAccountId(user.id)
  }, [user?.id])

  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>("grid")
  const [searchQuery, setSearchQuery] = useState("")
  const [sortMode, setSortMode] = useState<SortMode>("default")
  const [showCategoryManager, setShowCategoryManager] = useState(false)

  // Realtime Millisecond Clock
  const [currentTime, setCurrentTime] = useState("00:00:00")
const [currentDate, setCurrentDate] = useState({ dayName: "", fullDate: "" })

  useEffect(() => {
  const updateTime = () => {
    const now = new Date()

    // Jam: Menit: Detik (HH:mm:ss)
    const hours = String(now.getHours()).padStart(2, "0")
    const minutes = String(now.getMinutes()).padStart(2, "0")
    const seconds = String(now.getSeconds()).padStart(2, "0")
    setCurrentTime(`${hours}:${minutes}:${seconds}`)

    // Hari, Tanggal Bulan Tahun
    const dayName = now.toLocaleDateString("id-ID", { weekday: "long" })
    const fullDate = now.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
    setCurrentDate({ dayName, fullDate })
  }

  updateTime()
  const timer = setInterval(updateTime, 1000)
  return () => clearInterval(timer)
}, [])

  // LocalStorage sync
  const [favorites, setFavorites] = useState<Set<string>>(
    () => new Set(loadFromLS<string[]>(LS_FAVORITES_KEY, []))
  )
  const [appCategories, setAppCategories] = useState<Record<string, string>>(
    () => loadFromLS<Record<string, string>>(LS_CATEGORIES_KEY, {})
  )
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>(() =>
    loadFromLS<CustomCategory[]>(LS_CUSTOM_CATEGORIES_KEY, [
      { id: "keuangan", label: "Keuangan", color: DEFAULT_COLORS[0] },
      { id: "hr", label: "HR & People", color: DEFAULT_COLORS[1] },
      { id: "ops", label: "Operasional", color: DEFAULT_COLORS[2] },
    ])
  )

  useEffect(() => {
    saveToLS(LS_FAVORITES_KEY, Array.from(favorites))
  }, [favorites])

  useEffect(() => {
    saveToLS(LS_CATEGORIES_KEY, appCategories)
  }, [appCategories])

  useEffect(() => {
    saveToLS(LS_CUSTOM_CATEGORIES_KEY, customCategories)
  }, [customCategories])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        document.getElementById("portalSearchInput")?.focus()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  const toggleFavorite = useCallback((appId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setFavorites((prev) => {
      const next = new Set(prev)
      next.has(appId) ? next.delete(appId) : next.add(appId)
      return next
    })
  }, [])

  const setCategory = useCallback((appId: string, categoryId: string) => {
    setAppCategories((prev) => ({ ...prev, [appId]: categoryId }))
  }, [])

  function handleLogout() {
    markExplicitLogout()
    logoutMutation.mutate()
  }

  const handleLogoutClick = () => {
    if (knownAccounts.length > 1) {
      setShowLogoutDialog(true)
    } else {
      handleLogout()
    }
  }

  async function handleSwitchAccount(target: AccountItem) {
    if (target.id === activeAccountId) return
    switchActiveAccount(target.id)
    const targetUser = savedAccounts.find((a) => a.id === target.id)
    if (targetUser) {
      updateUser(targetUser)
      setActiveAccountId(target.id)
    }
    navigate(`/login?switchTo=${encodeURIComponent(target.username)}`, { replace: true })
  }

  const allApps = useMemo(
    () => sortAppsByDisplayOrder(filterAppsByUserAccess(appsQ.data ?? [], userRoles)),
    [appsQ.data, userRoles]
  )

  const filteredApps = useMemo(() => {
    const query = searchQuery.toLowerCase().trim()
    let result = allApps.filter((app) => {
      if (!query) return true
      return (
        app.name.toLowerCase().includes(query) ||
        (app.slug?.toLowerCase().includes(query) ?? false)
      )
    })

    if (sortMode === "name-asc") {
      result = [...result].sort((a, b) => a.name.localeCompare(b.name, "id"))
    } else if (sortMode === "favorites") {
      result = [...result].sort((a, b) => {
        const af = favorites.has(a.id) ? 0 : 1
        const bf = favorites.has(b.id) ? 0 : 1
        return af - bf || a.name.localeCompare(b.name, "id")
      })
    }

    return result
  }, [allApps, searchQuery, sortMode, favorites])

  const isLoading = appsQ.isLoading
  const isEmpty = !isLoading && filteredApps.length === 0
  const hasNoAppsAtAll = !isLoading && allApps.length === 0
  const favoriteCount = Array.from(favorites).filter((id) => allApps.some((a) => a.id === id)).length

  return (
    <main className="min-h-screen flex flex-col bg-background text-foreground antialiased selection:bg-primary selection:text-primary-foreground">
      {/* ─── Top Navbar ─── */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-white/80 dark:bg-zinc-950/80 border-b border-border">
        <div className="w-full px-3 h-14 flex items-center justify-between">
          {/* Logo Brand persis Sidebar */}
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
            className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-80 transition-opacity select-none"
            title="SINF One Gate Portal"
          >
            <img
              src={appLogo}
              alt={appName}
              className="h-8 w-auto max-w-[36px] object-contain shrink-0"
            />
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

          {/* Jam Realtime Milidetik, Theme, & Profile Dropdown */}
          <div className="flex items-center gap-3">
            {/* Jam & Tanggal Modern (Level Detik) */}
{/* Jam & Tanggal Lebih Lebar & Proporsional */}
<div className="hidden md:flex items-center gap-4 px-4 py-1.5 rounded-lg border border-border/60 bg-muted/30 dark:bg-zinc-900/40 select-none min-w-[220px] justify-between">
  {/* Jam HH:mm:ss */}
  <div className="flex items-center gap-2">
    <span className="font-mono text-sm font-bold tracking-tight text-foreground tabular-nums">
      {currentTime}
    </span>
  </div>

  {/* Divider Pemisah */}
  <div className="h-5 w-px bg-border/80" />

  {/* Area Hari & Tanggal (Lebih Lebar & Leluasa) */}
  <div className="flex flex-col text-right leading-tight min-w-[100px] whitespace-nowrap">
    <span className="text-xs font-semibold text-foreground">
      {currentDate.dayName}
    </span>
    <span className="text-[11px] text-muted-foreground mt-0.5">
      {currentDate.fullDate}
    </span>
  </div>
</div>

            <div className="h-5 w-px bg-border hidden md:block" />

            <ModeToggle isCollapsed={false} />

            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-2 pl-2 border-l border-border hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 rounded-md transition-colors outline-none cursor-pointer">
                <Avatar className="h-7 w-7 shrink-0">
                  <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
                    {displayUser.initials}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col text-left hidden sm:flex leading-tight max-w-[130px]">
                  <span className="text-xs font-semibold truncate">{displayUser.name}</span>
                  <span className="text-[10px] text-muted-foreground truncate">{displayUser.role}</span>
                </div>
                <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0 hidden sm:block" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-64 mt-1">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-xs">Profil Akun</DropdownMenuLabel>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate("/profile")}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && navigate("/profile")}
                    className="flex items-center w-full px-2 py-1.5 text-xs rounded-sm hover:bg-accent cursor-pointer transition-colors"
                  >
                    <User className="mr-2 h-3.5 w-3.5" /> Lihat Profil Lengkap
                  </div>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate("/settings")}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && navigate("/settings")}
                    className="flex items-center w-full px-2 py-1.5 text-xs rounded-sm hover:bg-accent cursor-pointer transition-colors"
                  >
                    <Settings className="mr-2 h-3.5 w-3.5" /> Settings
                  </div>
                </DropdownMenuGroup>

                <DropdownMenuSeparator />

                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-[11px] text-muted-foreground font-normal">
                    Ganti Akun Terdaftar
                  </DropdownMenuLabel>
                  {knownAccounts.map((acc) => {
                    const isActiveAcc = activeAccountId === acc.id
                    return (
                      <DropdownMenuItem
                        key={acc.id}
                        onClick={() => handleSwitchAccount(acc)}
                        disabled={isActiveAcc}
                        className="flex items-center justify-between cursor-pointer group text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar className="h-5 w-5 shrink-0">
                            <AvatarFallback className="text-[9px]">{acc.initials}</AvatarFallback>
                          </Avatar>
                          <div className="flex flex-col leading-tight min-w-0">
                            <span className="font-medium truncate">@{acc.username}</span>
                            <span className="text-[10px] text-muted-foreground truncate">{acc.email}</span>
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
                <DropdownMenuItem
                  className="cursor-pointer text-xs"
                  onClick={() => navigate("/login?addAccount=1", { replace: true })}
                >
                  <UserPlus className="mr-2 h-3.5 w-3.5" /> Tambah Akun Lain
                </DropdownMenuItem>

                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogoutClick}
                  className="cursor-pointer text-xs text-red-600 focus:text-red-600 focus:bg-red-50 dark:focus:bg-red-950/40"
                >
                  <LogOut className="mr-2 h-3.5 w-3.5" /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* ─── Main Content ─── */}
      <main className="flex-1 w-full p-6 md:p-8 space-y-8 bg-background text-foreground antialiased selection:bg-primary selection:text-primary-foreground">
        {/* Title Section */}
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">All Apps & Internal Modules</h1>
          <p className="text-sm text-muted-foreground">
            Daftar lengkap modul internal dan aplikasi eksternal yang terhubung dengan kredensial aktif Anda.
          </p>
        </div>

        {/* ─── BAGIAN 1: Modul Yang Tersedia ─── */}
        {/* ─── BAGIAN 1: Modul Yang Tersedia ─── */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800/80 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <Blocks className="h-3.5 w-3.5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Modul Sistem
                </h2>
              </div>
            </div>

            <span className="inline-flex items-center rounded-md border border-zinc-200/80 bg-zinc-100/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              {AVAILABLE_MODULES.length} modul terdaftar
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {AVAILABLE_MODULES.map((mod) => (
              <ModuleCard
                key={mod.id}
                module={mod}
                onNavigate={(path) => navigate(path)}
              />
            ))}
          </div>
        </section>

        {/* ─── BAGIAN 2: Aplikasi Yang Tersedia ─── */}
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <AppWindow className="h-4 w-4" /> Aplikasi Tersedia
                </CardTitle>
                <CardDescription>
                  {isLoading
                    ? "Memuat daftar aplikasi..."
                    : `${filteredApps.length} dari ${allApps.length} aplikasi ditemukan${
                        favoriteCount > 0 ? ` · ${favoriteCount} favorit` : ""
                      }.`}
                </CardDescription>
              </div>

              {!hasNoAppsAtAll && (
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Search bar */}
                  <div className="relative flex-1 sm:flex-none min-w-0">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                    <Input
                      id="portalSearchInput"
                      type="text"
                      placeholder="Cari aplikasi..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-8 pr-8 w-full sm:w-48"
                    />
                    {searchQuery ? (
                      <button
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : (
                      <kbd className="hidden sm:inline-flex absolute right-2.5 top-1/2 -translate-y-1/2 h-5 items-center gap-0.5 rounded border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground pointer-events-none">
                        ⌘K
                      </kbd>
                    )}
                  </div>

                  {/* Kelola Kategori */}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowCategoryManager(true)}
                    className="h-9 gap-1.5 px-3"
                  >
                    <Tag className="h-4 w-4" />
                    <span className="hidden sm:inline text-xs">Kategori</span>
                  </Button>

                  {/* Urutan */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9 gap-1.5 px-3">
                        <ArrowUpDown className="h-4 w-4" />
                        <span className="hidden sm:inline text-xs">Urutkan</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuRadioGroup
                        value={sortMode}
                        onValueChange={(v) => setSortMode(v as SortMode)}
                      >
                        <DropdownMenuRadioItem value="default">Urutan Default</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="name-asc">Nama A–Z</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="favorites">Favorit Dulu</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* View Mode Toggle */}
                  <div className="flex gap-1 p-1 rounded-lg border bg-muted/40">
                    <Button
                      variant={viewMode === "grid" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setViewMode("grid")}
                      className="h-7 w-7 p-0"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant={viewMode === "list" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setViewMode("list")}
                      className="h-7 w-7 p-0"
                    >
                      <List className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </CardHeader>

          <CardContent>
            {isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="h-36 rounded-lg border bg-muted/40 animate-pulse" />
                ))}
              </div>
            ) : hasNoAppsAtAll ? (
              <EmptyState
                icon={<CircleAlert className="h-8 w-8 mx-auto text-muted-foreground mb-3" />}
                title="Belum ada aplikasi yang dapat Anda akses"
                description="Ajukan peran baru di halaman Profile untuk membuka akses ke aplikasi."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/profile")}
                  >
                    Buka Profile
                  </Button>
                }
              />
            ) : isEmpty ? (
              <EmptyState
                icon={<Search className="h-8 w-8 mx-auto text-muted-foreground mb-3" />}
                title="Tidak ada aplikasi yang cocok"
                description="Coba gunakan kata kunci yang berbeda."
                action={
                  <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
                    Bersihkan Pencarian
                  </Button>
                }
              />
            ) : viewMode === "grid" ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {filteredApps.map((app) => (
                  <PortalAppCard
                    key={app.id}
                    app={app}
                    isFavorite={favorites.has(app.id)}
                    categoryId={appCategories[app.id]}
                    customCategories={customCategories}
                    onToggleFavorite={toggleFavorite}
                    onSetCategory={setCategory}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredApps.map((app) => (
                  <PortalAppRow
                    key={app.id}
                    app={app}
                    isFavorite={favorites.has(app.id)}
                    categoryId={appCategories[app.id]}
                    customCategories={customCategories}
                    onToggleFavorite={toggleFavorite}
                    onSetCategory={setCategory}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </main>

      {/* Dialog Konfirmasi Logout */}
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

      {/* Dialog Lupa Akun */}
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
                ? `Akun "${accountToForget.name}" akan dihapus dari daftar ganti akun di browser ini.`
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
              className="bg-red-600 text-white hover:bg-red-700"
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

      {/* Modal Kelola Kategori */}
      {showCategoryManager && (
        <CategoryManagerModal
          categories={customCategories}
          onAddCategory={(label) => {
            if (!label.trim()) return
            setCustomCategories((prev) => [
              ...prev,
              { id: generateId(), label: label.trim(), color: DEFAULT_COLORS[prev.length % DEFAULT_COLORS.length] },
            ])
          }}
          onUpdateCategory={(id, label, color) => {
            setCustomCategories((prev) =>
              prev.map((c) => (c.id === id ? { ...c, label: label.trim(), color } : c))
            )
          }}
          onDeleteCategory={(id) => {
            setCustomCategories((prev) => prev.filter((c) => c.id !== id))
            setAppCategories((prev) => {
              const next = { ...prev }
              Object.keys(next).forEach((key) => {
                if (next[key] === id) delete next[key]
              })
              return next
            })
          }}
          onClose={() => setShowCategoryManager(false)}
        />
      )}
    </main>
  )
}

// ─── Module Card Component (Dengan Banner Cerdas) ────────────────────────────

function ModuleCard({
  module,
  onNavigate,
}: {
  module: InternalModule
  onNavigate: (path: string) => void
}) {
  const Icon = module.icon
  const isOnline = module.status === "online"
  const isMaintenance = module.status === "maintenance"
  const isDown = module.status === "down"
  const isStaticBanner = isMaintenance || isDown

  const handleClick = () => {
    if (isDown) return
    onNavigate(module.path)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && handleClick()}
      className={`group relative flex flex-col justify-between rounded-xl border p-4 transition-all duration-200 overflow-hidden text-left select-none min-h-[195px] h-full ${
        isDown
          ? "border-red-300 dark:border-red-900/60 bg-red-50/30 dark:bg-red-950/20 cursor-not-allowed"
          : isMaintenance
          ? "border-amber-300 dark:border-amber-900/60 bg-amber-50/20 dark:bg-amber-950/20 hover:shadow-md cursor-pointer"
          : "border-border/60 bg-card hover:border-primary/50 hover:shadow-md hover:bg-accent/10 cursor-pointer"
      } ${module.isPrimary ? "ring-1 ring-primary/20 dark:ring-primary/30" : ""}`}
    >
      {/* Konten Atas Modul */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div
            className={`h-11 w-11 rounded-lg flex items-center justify-center shrink-0 ${
              isDown
                ? "bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400"
                : isMaintenance
                ? "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400"
                : module.isPrimary
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors"
            }`}
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="flex flex-col items-end gap-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide uppercase ${
                isOnline
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
                  : isMaintenance
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300"
                  : "bg-red-100 text-red-800 dark:bg-red-950/80 dark:text-red-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isOnline
                    ? "bg-emerald-500 animate-pulse"
                    : isMaintenance
                    ? "bg-amber-500"
                    : "bg-red-500"
                }`}
              />
              {module.status}
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">{module.version}</span>
          </div>
        </div>

        <div>
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">
              {module.name}
            </h3>
            {module.isPrimary && (
              <span className="text-[9px] px-1.5 py-0.2 rounded bg-primary/10 text-primary font-medium">
                Utama
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 mt-1 leading-relaxed">
            {module.shortDesc}
          </p>
        </div>
      </div>

      {/* Footer Bawah */}
      <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-between text-xs text-muted-foreground">
        <span className="text-[11px] font-mono truncate max-w-[170px]">{module.path}</span>
        {isDown ? (
          <span className="text-red-600 dark:text-red-400 font-medium flex items-center gap-1 text-[11px]">
            <Lock className="h-3 w-3" /> Terkunci
          </span>
        ) : (
          <span className="text-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 text-[11px]">
            Akses <ArrowRight className="h-3 w-3" />
          </span>
        )}
      </div>

      {/* ─── BANNER (Opak, Rapi, & Tidak Tembus Pandang) ─── */}
      <div
        className={`absolute inset-x-0 bottom-0 p-3.5 text-xs border-t transition-transform duration-200 ease-out z-20 shadow-md ${
          isStaticBanner
            ? "translate-y-0"
            : "translate-y-full group-hover:translate-y-0 bg-popover text-popover-foreground border-border/70"
        } ${
          isMaintenance
            ? "bg-amber-50 dark:bg-amber-950 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-100"
            : isDown
            ? "bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-900 text-red-950 dark:text-red-100"
            : ""
        }`}
      >
        <div className="flex items-start gap-2.5">
          {isMaintenance && <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />}
          {isDown && <CircleAlert className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />}
          {isOnline && <Blocks className="h-4 w-4 shrink-0 text-primary mt-0.5" />}

          <div className="min-w-0 flex-1">
            <p className="font-semibold text-xs leading-none mb-1">
              {isMaintenance ? "Perawatan Sistem" : isDown ? "Modul Tidak Tersedia" : "Deskripsi Lengkap"}
            </p>
            <p className="text-[11px] leading-relaxed line-clamp-3 text-muted-foreground dark:text-zinc-300">
              {isStaticBanner ? module.statusMessage : module.fullDesc}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-Components Aplikasi ──────────────────────────────────────────────────

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="rounded-md border border-dashed p-10 text-center">
      {icon}
      <p className="text-sm font-medium text-foreground mb-1">{title}</p>
      <p className="text-sm text-muted-foreground mb-4 max-w-sm mx-auto">{description}</p>
      {action}
    </div>
  )
}

function CategoryBadge({
  appId,
  categoryId,
  customCategories,
  onSetCategory,
}: {
  appId: string
  categoryId?: string
  customCategories: CustomCategory[]
  onSetCategory: (id: string, catId: string) => void
}) {
  const cfg = categoryId ? customCategories.find((c) => c.id === categoryId) : null
  const stopProp = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          onClick={stopProp}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
            cfg ? cfg.color : "bg-muted/50 text-muted-foreground hover:bg-muted"
          }`}
        >
          <Tag className="h-2.5 w-2.5" />
          {cfg ? cfg.label : "Kategori"}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        {customCategories.length > 0 ? (
          <>
            {customCategories.map((cat) => (
              <button
                key={cat.id}
                onClick={(e) => {
                  stopProp(e)
                  onSetCategory(appId, cat.id)
                }}
                className={`w-full text-left px-3 py-1.5 text-xs rounded-sm flex items-center gap-2 hover:bg-accent transition-colors ${
                  categoryId === cat.id ? "font-semibold" : ""
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${cat.color.split(" ")[0]}`} />
                {cat.label}
                {categoryId === cat.id && " ✓"}
              </button>
            ))}
            <div className="my-1 border-t" />
            <button
              onClick={(e) => {
                stopProp(e)
                if (categoryId) onSetCategory(appId, "")
              }}
              className="w-full text-left px-3 py-1.5 text-xs rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Hapus kategori
            </button>
          </>
        ) : (
          <div className="px-3 py-2 text-xs text-muted-foreground">Belum ada kategori.</div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PortalAppCard({
  app,
  isFavorite,
  categoryId,
  customCategories,
  onToggleFavorite,
  onSetCategory,
}: {
  app: any
  isFavorite: boolean
  categoryId?: string
  customCategories: CustomCategory[]
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onSetCategory: (id: string, catId: string) => void
}) {
  return (
    <a
      href={app.app_url}
      target="_blank"
      rel="noopener noreferrer"
      className="group relative flex flex-col items-center justify-start gap-2 rounded-xl border border-border/50 p-4 pb-3 hover:border-primary/50 hover:shadow-md hover:bg-accent/20 transition-all duration-200 cursor-pointer overflow-hidden bg-background"
    >
      <div className="absolute top-2.5 right-2.5 z-10">
        <button
          onClick={(e) => onToggleFavorite(app.id, e)}
          className={`transition-all duration-150 ${
            isFavorite ? "text-amber-400 hover:text-amber-500 scale-110" : "text-muted-foreground/40 hover:text-amber-400"
          }`}
        >
          <Star className={`h-4 w-4 ${isFavorite ? "fill-current" : ""}`} />
        </button>
      </div>

      <div className="relative mt-1">
        {app.icon_url ? (
          <div className={`${iconContainerClass} h-14 w-14 rounded-lg bg-gradient-to-br from-muted/40 to-muted/20 p-2`}>
            <img src={app.icon_url} alt={app.name} className={`${iconImgClass} rounded-md`} />
          </div>
        ) : (
          <div className="h-14 w-14 rounded-lg bg-gradient-to-br from-primary/15 to-primary/5 flex items-center justify-center">
            <AppWindow className="h-7 w-7 text-primary/60" />
          </div>
        )}
        <div className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full bg-emerald-500 border-2 border-background" />
      </div>

      <div className="text-center w-full px-1">
        <p className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors leading-tight line-clamp-2">
          {app.name}
        </p>
        {app.slug && <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{app.slug}</p>}
      </div>

      {app.description && (
        <div className="absolute inset-x-0 bottom-0 translate-y-full group-hover:translate-y-0 transition-transform duration-200 ease-out bg-popover/95 backdrop-blur-sm border-t border-border/50 px-3 py-2 z-20">
          <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-3">{app.description}</p>
        </div>
      )}

      <div className="mt-auto pt-1">
        <CategoryBadge
          appId={app.id}
          categoryId={categoryId}
          customCategories={customCategories}
          onSetCategory={onSetCategory}
        />
      </div>
    </a>
  )
}

function PortalAppRow({
  app,
  isFavorite,
  categoryId,
  customCategories,
  onToggleFavorite,
  onSetCategory,
}: {
  app: any
  isFavorite: boolean
  categoryId?: string
  customCategories: CustomCategory[]
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onSetCategory: (id: string, catId: string) => void
}) {
  const [showDesc, setShowDesc] = useState(false)

  return (
    <a
      href={app.app_url}
      target="_blank"
      rel="noopener noreferrer"
      onMouseEnter={() => setShowDesc(true)}
      onMouseLeave={() => setShowDesc(false)}
      className="flex items-center gap-4 p-4 rounded-lg border border-border/40 hover:border-primary/40 hover:bg-accent/10 transition-all duration-200 group cursor-pointer relative bg-background"
    >
      <div className="flex-shrink-0 relative">
        {app.icon_url ? (
          <div className={`${iconContainerClass} h-11 w-11 rounded-md bg-muted/30 p-1.5`}>
            <img src={app.icon_url} alt={app.name} className={iconImgClass} />
          </div>
        ) : (
          <div className="h-11 w-11 rounded-md bg-primary/10 flex items-center justify-center">
            <AppWindow className="h-5 w-5 text-primary/60" />
          </div>
        )}
        <div className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 border-2 border-background" />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-medium text-foreground group-hover:text-primary transition-colors">{app.name}</p>
          <CategoryBadge
            appId={app.id}
            categoryId={categoryId}
            customCategories={customCategories}
            onSetCategory={onSetCategory}
          />
        </div>
        {app.slug && !showDesc && <p className="text-sm text-muted-foreground truncate">{app.slug}</p>}
        {app.description && showDesc && (
          <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">{app.description}</p>
        )}
      </div>

      <div className="flex items-center gap-3 flex-shrink-0">
        <button
          onClick={(e) => onToggleFavorite(app.id, e)}
          className={`transition-all duration-150 ${
            isFavorite ? "text-amber-400 hover:text-amber-500 scale-110" : "text-muted-foreground/40 hover:text-amber-400"
          }`}
        >
          <Star className={`h-4 w-4 ${isFavorite ? "fill-current" : ""}`} />
        </button>
        <span className="text-xs text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
          Buka <ArrowRight className="h-3 w-3" />
        </span>
      </div>
    </a>
  )
}

function CategoryManagerModal({
  categories,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onClose,
}: {
  categories: CustomCategory[]
  onAddCategory: (label: string) => void
  onUpdateCategory: (id: string, label: string, color: string) => void
  onDeleteCategory: (id: string) => void
  onClose: () => void
}) {
  const [newCatLabel, setNewCatLabel] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState("")

  const handleAdd = () => {
    onAddCategory(newCatLabel)
    setNewCatLabel("")
  }

  const handleSaveEdit = (id: string) => {
    onUpdateCategory(id, editLabel, categories.find((c) => c.id === id)?.color || "")
    setEditingId(null)
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Kelola Kategori</CardTitle>
              <CardDescription>Buat, edit, atau hapus label kategori aplikasi</CardDescription>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-semibold">Tambah Kategori Baru</label>
            <div className="flex gap-2">
              <Input
                type="text"
                placeholder="Nama kategori..."
                value={newCatLabel}
                onChange={(e) => setNewCatLabel(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAdd()}
                className="flex-1 h-9"
              />
              <Button onClick={handleAdd} disabled={!newCatLabel.trim()} size="sm" className="h-9">
                Tambah
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold">Kategori Tersimpan ({categories.length})</label>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {categories.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">Belum ada kategori.</p>
              ) : (
                categories.map((cat) => (
                  <div key={cat.id} className={`flex items-center gap-2 p-2.5 rounded-lg border ${cat.color}`}>
                    {editingId === cat.id ? (
                      <div className="flex-1 flex gap-2">
                        <Input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="flex-1 h-7 text-xs bg-background"
                          autoFocus
                        />
                        <Button size="sm" onClick={() => handleSaveEdit(cat.id)} className="h-7 px-2 text-xs">
                          Simpan
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)} className="h-7 px-2 text-xs">
                          Batal
                        </Button>
                      </div>
                    ) : (
                      <>
                        <span className="h-2 w-2 rounded-full bg-current flex-shrink-0" />
                        <span className="flex-1 font-medium text-xs truncate">{cat.label}</span>
                        <button
                          onClick={() => {
                            setEditingId(cat.id)
                            setEditLabel(cat.label)
                          }}
                          className="text-[11px] px-2 py-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => onDeleteCategory(cat.id)}
                          className="text-[11px] px-2 py-0.5 rounded text-red-600 dark:text-red-400 hover:bg-black/10 dark:hover:bg-white/10"
                        >
                          Hapus
                        </button>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </CardContent>
        <div className="px-6 py-3 border-t bg-muted/20 flex justify-end">
          <Button variant="outline" size="sm" onClick={onClose}>
            Selesai
          </Button>
        </div>
      </Card>
    </div>
  )
}