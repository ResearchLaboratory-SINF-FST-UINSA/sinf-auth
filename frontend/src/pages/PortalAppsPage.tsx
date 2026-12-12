import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import type { LucideIcon } from "lucide-react"
import {
  ArrowRight,
  Blocks,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  LayoutDashboard,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  User,
  UserPlus,
  Wrench,
  AlertTriangle,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ModeToggle } from "@/components/mode-toggle"
import { useAuthStore } from "@/stores/useAuthStore"
import { useLogout } from "@/api/hooks"
import {
  useAppName,
  useAppLogo,
  useAppDescription,
  useAppVersion,
} from "@/components/providers/SettingsProvider"
import { markExplicitLogout } from "@/api/client"
import AppsExplorer from "@/components/portal/AppsExplorer"

// ─── Types ───────────────────────────────────────────────────────────────────

type ModuleStatus = "online" | "maintenance" | "down"

type AccountItem = {
  id: string
  name: string
  username: string
  email: string
  role: string
  initials: string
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
  icon: LucideIcon
  isPrimary?: boolean
}

// ─── Mock Daftar Modul Internal ──────────────────────────────────────────────

const AVAILABLE_MODULES: InternalModule[] = [
  {
    id: "mod-dashboard",
    name: "Dashboard Utama",
    path: "/dashboard",
    version: "v2.4.0",
    shortDesc: "Pusat ringkasan metrik, notifikasi peran, dan aktivitas pengguna.",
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
    statusMessage:
      "Maintenance Terjadwal: Peningkatan performa verifikasi sinkronisasi SSO hingga 23:00 WIB.",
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
    statusMessage:
      "Layanan Offline: Gagal terhubung ke microservice gateway konfigurasi. Tim sedang menangani.",
    icon: Wrench,
  },
]

// ─── Helper Functions ────────────────────────────────────────────────────────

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
  const { user, savedAccounts, removeSavedAccount, switchActiveAccount, updateUser } =
    useAuthStore()
  const logoutMutation = useLogout()
  const appName = useAppName()
  const appLogo = useAppLogo()
  const appDescription = useAppDescription()
  const appVersion = useAppVersion()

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

  const [showLogoutDialog, setShowLogoutDialog] = useState(false)
  const [showForgetDialog, setShowForgetDialog] = useState(false)
  const [accountToForget, setAccountToForget] = useState<AccountItem | null>(null)

  // Akun aktif mengikuti user yang sedang login (sumber kebenaran tunggal).
  const activeAccountId = user?.id ?? displayUser.id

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

  // Shortcut Ctrl/Cmd+K untuk fokus ke kolom pencarian aplikasi.
  // Input-nya ada di dalam `AppsExplorer` (id="portalSearchInput").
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
    }
    navigate(`/login?switchTo=${encodeURIComponent(target.username)}`, { replace: true })
  }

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
            <div className="hidden md:flex items-center gap-4 px-4 py-1.5 rounded-lg border border-border/60 bg-muted/30 dark:bg-zinc-900/40 select-none min-w-[220px] justify-between">
              {/* Jam HH:mm:ss */}
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold tracking-tight text-foreground tabular-nums">
                  {currentTime}
                </span>
              </div>

              {/* Divider Pemisah */}
              <div className="h-5 w-px bg-border/80" />

              {/* Area Hari & Tanggal (Lebih Lebar & Eluasa) */}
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
                    onKeyDown={(e) =>
                      (e.key === "Enter" || e.key === " ") && navigate("/profile")
                    }
                    className="flex items-center w-full px-2 py-1.5 text-xs rounded-sm hover:bg-accent cursor-pointer transition-colors"
                  >
                    <User className="mr-2 h-3.5 w-3.5" /> Lihat Profil Lengkap
                  </div>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate("/settings")}
                    onKeyDown={(e) =>
                      (e.key === "Enter" || e.key === " ") && navigate("/settings")
                    }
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
                            <AvatarFallback className="text-[9px]">
                              {acc.initials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex flex-col leading-tight min-w-0">
                            <span className="font-medium truncate">@{acc.username}</span>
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
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            All Apps & Internal Modules
          </h1>
          <p className="text-sm text-muted-foreground">
            Daftar lengkap modul internal dan aplikasi eksternal yang terhubung dengan kredensial aktif Anda.
          </p>
        </div>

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
        <AppsExplorer />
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
          {isMaintenance && (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          )}
          {isDown && (
            <CircleAlert className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
          )}
          {isOnline && (
            <Blocks className="h-4 w-4 shrink-0 text-primary mt-0.5" />
          )}

          <div className="min-w-0 flex-1">
            <p className="font-semibold text-xs leading-none mb-1">
              {isMaintenance
                ? "Perawatan Sistem"
                : isDown
                ? "Modul Tidak Tersedia"
                : "Deskripsi Lengkap"}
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
