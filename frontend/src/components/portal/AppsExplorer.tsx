/**
 * @components/portal/AppsExplorer
 *
 * Komponen bersama untuk seksi "Aplikasi Tersedia".
 *
 * Dipakai oleh dua halaman:
 *   - `frontend/src/pages/AppsPage.tsx`
 *   - `frontend/src/pages/PortalAppsPage.tsx`
 *
 * Tanggung jawab:
 *   - memuat daftar aplikasi (`usePortalApps`) + status health
 *     (`usePortalAppsHealth`);
 *   - memisahkan dengan JELAS tiga kondisi kosong:
 *       1. `isError`         → request gagal (banner merah + "Coba Lagi")
 *       2. `hasNoAppsAtAll`  → server mengembalikan 0 aplikasi
 *       3. `isEmpty`         → ada aplikasi, tapi semua terfilter
 *     (tiga-tiga punya teks berbeda — ini inti fix bug "aplikasi hilang");
 *   - menyimpan preferensi tampilan (kategori, favorit, urutan, mode
 *     tampilan) DI SERVER lewat `useAppPreferences` / `useSaveAppPreferences`;
 *   - memfilter daftar aplikasi berdasarkan role user secara REAKTIF
 *     (`useAuthRoles`), bukan snapshot saat mount.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  AppWindow,
  ArrowUpDown,
  CircleAlert,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  Star,
  Tag,
  X,
} from "lucide-react"
import { cn } from "cn"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  qkUsers,
  useAppPreferences,
  usePortalApps,
  usePortalAppsHealth,
  useRefreshPortalAppsHealth,
  useSaveAppPreferences,
} from "@/api/hooks"
import { useQueryClient } from "@tanstack/react-query"
import { useAuthRoles } from "@/hooks/useAuthRoles"
import type { PortalAppHealth } from "@/api/endpoints/api.service"
import HealthBadge from "@/components/portal/HealthBadge"
import {
  filterAppsByUserAccess,
  iconContainerClass,
  iconImgClass,
  sortAppsByDisplayOrder,
} from "@/lib/apps"
import {
  DEFAULT_PREFERENCES,
  addCategory,
  clearLegacyPreferences,
  filterApps,
  readLegacyPreferences,
  removeCategory,
  setAppCategory,
  toggleFavorite,
  updateCategory,
  type AppPreferences,
  type CustomCategory,
  type SortMode,
} from "@/lib/appPreferences"

// ─── Types ───────────────────────────────────────────────────────────────────

/** Bentuk aplikasi portal yang dipakai renderer. */
interface PortalAppItem {
  id: string
  name: string
  slug: string
  app_url: string
  icon_url?: string | null
  display_order: number
  /** Belum dikirim backend saat ini; kept untuk kompatibilitas tampilan. */
  description?: string | null
  allowed_role_codes?: string[] | null
}

/** Penanda bahwa migrasi preferensi legacy → server sudah pernah terjadi. */
const MIGRATION_FLAG_KEY = "portal_prefs_migrated"

/** Palet warna untuk kategori baru (sama seperti versi lama). */
const DEFAULT_CATEGORY_COLORS = [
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

// ─── Main Component ──────────────────────────────────────────────────────────

export default function AppsExplorer() {
  const navigate = useNavigate()

  // ── Data ─────────────────────────────────────────────────────────────────
  const appsQ = usePortalApps()
  const healthQ = usePortalAppsHealth()
  const prefsQ = useAppPreferences()
  const savePrefs = useSaveAppPreferences()
  const refreshHealth = useRefreshPortalAppsHealth()
  const queryClient = useQueryClient()
  const userRoles = useAuthRoles()

  // ── UI state (hanya yang TIDAK disimpan ke server) ───────────────────────
  const [categoryFilter, setCategoryFilter] = useState<string>("all")
  const [query, setQuery] = useState("")
  const [showCategoryManager, setShowCategoryManager] = useState(false)

  const prefs = prefsQ.data ?? DEFAULT_PREFERENCES

  // ── Migrasi preferensi lama (localStorage) → server, SEKALI ─────────────
  const migrationDoneRef = useRef(false)

  useEffect(() => {
    if (!prefsQ.isSuccess) return
    if (migrationDoneRef.current) return
    // Kalau server sudah punya preferensi, tidak ada yang perlu dimigrasi.
    if (prefs.categories.length > 0 || prefs.favorites.length > 0) return

    let alreadyMigrated = false
    try {
      alreadyMigrated =
        window.localStorage.getItem(MIGRATION_FLAG_KEY) === "1"
    } catch {
      // localStorage tidak tersedia — anggap belum pernah dimigrasi.
    }
    if (alreadyMigrated) {
      migrationDoneRef.current = true
      return
    }

    const legacy = readLegacyPreferences()
    if (!legacy) return

    migrationDoneRef.current = true
    // Hanya section yang benar-benar ada di data lama yang dikirim —
    // section yang tidak ada dibiarkan apa adanya di server (merge partial).
    const next: Partial<AppPreferences> = {
      ...legacy,
      sortMode: prefs.sortMode,
      viewMode: prefs.viewMode,
    }
    savePrefs.mutate(next, {
      onSuccess: () => {
        clearLegacyPreferences()
        try {
          window.localStorage.setItem(MIGRATION_FLAG_KEY, "1")
        } catch {
          // localStorage tidak tersedia — abaikan.
        }
      },
    })
  }, [prefsQ.isSuccess, prefs, savePrefs])

  // ── Health ───────────────────────────────────────────────────────────────
  const healthByApp = useMemo(() => {
    const map = new Map<string, PortalAppHealth>()
    for (const r of healthQ.data?.results ?? []) map.set(r.appId, r)
    return map
  }, [healthQ.data])

  // ── Daftar aplikasi ─────────────────────────────────────────────────────
  const allApps = useMemo(() => {
    const raw = (appsQ.data ?? []) as PortalAppItem[]
    return sortAppsByDisplayOrder(filterAppsByUserAccess(raw, userRoles))
  }, [appsQ.data, userRoles])

  const visibleApps = useMemo(
    () =>
      filterApps(allApps, {
        query,
        categoryId: categoryFilter,
        sortMode: prefs.sortMode,
        favorites: prefs.favorites,
        appCategories: prefs.appCategories,
      }),
    [allApps, query, categoryFilter, prefs],
  )

  // ── Tiga kondisi yang HARUS terpisah ────────────────────────────────────
  const isLoading = appsQ.isLoading
  const isError = appsQ.isError
  const hasNoAppsAtAll = !isLoading && !isError && allApps.length === 0
  const isEmpty =
    !isLoading && !isError && allApps.length > 0 && visibleApps.length === 0

  const favoritesCount = useMemo(
    () => prefs.favorites.filter((id) => allApps.some((a) => a.id === id)).length,
    [prefs.favorites, allApps],
  )

  // ── Ringkasan health (hanya untuk app yang tampil) ──────────────────────
  const healthSummary = useMemo(() => {
    let up = 0
    let degraded = 0
    let down = 0
    for (const app of visibleApps) {
      const h = healthByApp.get(app.id)
      if (!h) continue
      if (h.status === "up") up += 1
      else if (h.status === "degraded") degraded += 1
      else if (h.status === "down") down += 1
    }
    return { up, degraded, down }
  }, [visibleApps, healthByApp])

  const healthSummaryText = useMemo(() => {
    const parts: string[] = []
    if (healthSummary.up > 0) parts.push(`${healthSummary.up} online`)
    if (healthSummary.degraded > 0)
      parts.push(`${healthSummary.degraded} gangguan`)
    if (healthSummary.down > 0) parts.push(`${healthSummary.down} mati`)
    return parts.join(" · ")
  }, [healthSummary])

  // ── Aksi preferensi (semua disimpan ke SERVER) ──────────────────────────
  // Cache ditulis duluan (optimistic) supaya UI terasa instan seperti
  // versi lama yang menyimpan di localStorage; kalau request ke server
  // gagal, cache dikembalikan ke nilai sebelumnya.
  const persist = useCallback(
    (next: AppPreferences) => {
      const previous = queryClient.getQueryData<AppPreferences>(
        qkUsers.appPreferences,
      )
      queryClient.setQueryData(qkUsers.appPreferences, next)
      savePrefs.mutate(next, {
        onError: () => {
          if (previous !== undefined) {
            queryClient.setQueryData(qkUsers.appPreferences, previous)
          }
        },
      })
    },
    [queryClient, savePrefs],
  )

  const handleToggleFavorite = useCallback(
    (appId: string) => persist(toggleFavorite(prefs, appId)),
    [persist, prefs],
  )

  const handleSetCategory = useCallback(
    (appId: string, categoryId: string) =>
      persist(setAppCategory(prefs, appId, categoryId)),
    [persist, prefs],
  )

  const handleAddCategory = useCallback(
    (label: string, color: string) => persist(addCategory(prefs, label, color)),
    [persist, prefs],
  )

  const handleUpdateCategory = useCallback(
    (id: string, label: string, color: string) =>
      persist(updateCategory(prefs, id, label, color)),
    [persist, prefs],
  )

  const handleRemoveCategory = useCallback(
    (id: string) => persist(removeCategory(prefs, id)),
    [persist, prefs],
  )

  const handleClearFilters = useCallback(() => {
    setQuery("")
    setCategoryFilter("all")
  }, [])

  const showToolbar = !isError && !hasNoAppsAtAll

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <AppWindow className="h-4 w-4" /> Aplikasi Tersedia
            </CardTitle>
            <CardDescription>
              {isLoading
                ? "Memuat daftar aplikasi..."
                : `${visibleApps.length} dari ${allApps.length} aplikasi ditemukan${
                    favoritesCount > 0 ? ` · ${favoritesCount} favorit` : ""
                  }.`}
            </CardDescription>

            {/* Ringkasan health + tombol Cek Ulang */}
            {!isLoading && !isError && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs text-muted-foreground">
                  {healthSummaryText || "Status kesehatan belum tersedia"}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs"
                  onClick={() => refreshHealth.mutate()}
                  disabled={refreshHealth.isPending}
                  title="Periksa ulang status kesehatan aplikasi"
                >
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      refreshHealth.isPending && "animate-spin",
                    )}
                  />
                  Cek Ulang
                </Button>
              </div>
            )}
          </div>

          {/* Toolbar */}
          {showToolbar && (
            <div className="flex items-center gap-2 flex-wrap">
              {/* Search */}
              <div className="relative flex-1 sm:flex-none min-w-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  id="portalSearchInput"
                  type="text"
                  placeholder="Cari aplikasi..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-8 pr-8 w-full sm:w-48"
                />
                {query && (
                  <button
                    onClick={() => setQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label="Bersihkan pencarian"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Category Manager */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCategoryManager(true)}
                className="h-9 gap-1.5 px-3"
                title="Kelola kategori"
              >
                <Tag className="h-4 w-4" />
                <span className="hidden sm:inline text-xs">Kategori</span>
              </Button>

              {/* Sort */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9 gap-1.5 px-3">
                    <ArrowUpDown className="h-4 w-4" />
                    <span className="hidden sm:inline text-xs">Urutkan</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup
                    value={prefs.sortMode}
                    onValueChange={(v) =>
                      persist({ ...prefs, sortMode: v as SortMode })
                    }
                  >
                    <DropdownMenuRadioItem value="default">
                      Urutan Default
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="name-asc">
                      Nama A–Z
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="favorites">
                      Favorit Dulu
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* View Mode Toggle */}
              <div className="flex gap-1 p-1 rounded-lg border bg-muted/40">
                <Button
                  variant={prefs.viewMode === "grid" ? "default" : "ghost"}
                  size="sm"
                  onClick={() => persist({ ...prefs, viewMode: "grid" })}
                  className="h-7 w-7 p-0"
                  title="Grid view"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant={prefs.viewMode === "list" ? "default" : "ghost"}
                  size="sm"
                  onClick={() => persist({ ...prefs, viewMode: "list" })}
                  className="h-7 w-7 p-0"
                  title="List view"
                >
                  <List className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Chip filter kategori */}
        {showToolbar && (prefs.categories.length > 0 || categoryFilter !== "all") && (
          <div className="flex flex-wrap items-center gap-1.5 pt-3">
            <CategoryChip
              label="Semua"
              active={categoryFilter === "all"}
              onClick={() => setCategoryFilter("all")}
            />
            {prefs.categories.map((cat) => (
              <CategoryChip
                key={cat.id}
                label={cat.label}
                color={cat.color}
                active={categoryFilter === cat.id}
                onClick={() => setCategoryFilter(cat.id)}
              />
            ))}
            <CategoryChip
              label="Tanpa kategori"
              active={categoryFilter === "none"}
              onClick={() => setCategoryFilter("none")}
            />
          </div>
        )}
      </CardHeader>

      <CardContent>
        {isError ? (
          <ErrorBanner
            message={appsQ.error?.message}
            onRetry={() => appsQ.refetch()}
            isRetrying={appsQ.isFetching}
          />
        ) : isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-36 rounded-lg border bg-muted/40 animate-pulse" />
            ))}
          </div>
        ) : hasNoAppsAtAll ? (
          <EmptyState
            icon={
              <CircleAlert className="h-8 w-8 mx-auto text-muted-foreground mb-3" />
            }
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
            title="Tidak ada aplikasi yang bisa diakses dengan role Anda"
            description="Daftar aplikasi ada, tetapi tidak ada yang cocok dengan filter/role aktif. Coba bersihkan pencarian atau ganti filter kategori."
            action={
              <Button variant="outline" size="sm" onClick={handleClearFilters}>
                Bersihkan Pencarian
              </Button>
            }
          />
        ) : prefs.viewMode === "grid" ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {visibleApps.map((app) => (
              <AppCard
                key={app.id}
                app={app}
                health={healthByApp.get(app.id)}
                isFavorite={prefs.favorites.includes(app.id)}
                categoryId={prefs.appCategories[app.id]}
                customCategories={prefs.categories}
                onToggleFavorite={handleToggleFavorite}
                onSetCategory={handleSetCategory}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {visibleApps.map((app) => (
              <AppRow
                key={app.id}
                app={app}
                health={healthByApp.get(app.id)}
                isFavorite={prefs.favorites.includes(app.id)}
                categoryId={prefs.appCategories[app.id]}
                customCategories={prefs.categories}
                onToggleFavorite={handleToggleFavorite}
                onSetCategory={handleSetCategory}
              />
            ))}
          </div>
        )}
      </CardContent>

      {/* Modal Kelola Kategori */}
      {showCategoryManager && (
        <CategoryManagerModal
          categories={prefs.categories}
          onAddCategory={handleAddCategory}
          onUpdateCategory={handleUpdateCategory}
          onDeleteCategory={handleRemoveCategory}
          onClose={() => setShowCategoryManager(false)}
        />
      )}
    </Card>
  )
}

// ─── Error Banner ────────────────────────────────────────────────────────────

function ErrorBanner({
  message,
  onRetry,
  isRetrying,
}: {
  message?: string
  onRetry: () => void
  isRetrying: boolean
}) {
  return (
    <div className="rounded-lg border border-red-300 bg-red-50 p-5 dark:bg-red-950/30 dark:border-red-900/70">
      <div className="flex items-start gap-3">
        <CircleAlert className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
        <div className="flex-1 min-w-0 space-y-1">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300">
            Gagal memuat daftar aplikasi
          </p>
          <p className="text-sm text-red-700/90 dark:text-red-300/80">
            Daftar aplikasi tidak bisa dimuat dari server. Ini bukan berarti
            Anda kehilangan akses ke aplikasi.
            {message ? ` (${message})` : ""}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={isRetrying}
            className="mt-2 h-8 gap-1.5 border-red-300 text-red-700 hover:bg-red-100 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-900/40"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isRetrying && "animate-spin")}
            />
            Coba Lagi
          </Button>
        </div>
      </div>
    </div>
  )
}

// ─── Empty State ─────────────────────────────────────────────────────────────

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
      <p className="text-sm text-muted-foreground mb-4 max-w-sm mx-auto">
        {description}
      </p>
      {action}
    </div>
  )
}

// ─── Category Chip ───────────────────────────────────────────────────────────

function CategoryChip({
  label,
  color,
  active,
  onClick,
}: {
  label: string
  color?: string
  active: boolean
  onClick: () => void
}) {
  const dotClass = color ? color.split(" ")[0] : undefined
  return (
    <Badge
      variant={active ? "default" : "outline"}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onClick()
        }
      }}
      className={cn(
        "cursor-pointer gap-1.5 transition-colors",
        !active && "hover:bg-accent",
      )}
    >
      {dotClass && (
        <span
          aria-hidden="true"
          className={cn("h-2 w-2 rounded-full shrink-0", dotClass)}
        />
      )}
      {label}
    </Badge>
  )
}

// ─── Category Badge (per aplikasi) ───────────────────────────────────────────

function CategoryBadge({
  appId,
  categoryId,
  customCategories,
  onSetCategory,
  onClick,
}: {
  appId: string
  categoryId?: string
  customCategories: CustomCategory[]
  onSetCategory: (id: string, catId: string) => void
  onClick: (e: React.MouseEvent) => void
}) {
  const cfg = categoryId
    ? (customCategories.find((c) => c.id === categoryId) ?? null)
    : null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          onClick={onClick}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors",
            cfg
              ? cfg.color
              : "bg-muted/50 text-muted-foreground hover:bg-muted",
          )}
          title="Atur kategori"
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
                  e.preventDefault()
                  e.stopPropagation()
                  onSetCategory(appId, cat.id)
                }}
                className={cn(
                  "w-full text-left px-3 py-1.5 text-xs rounded-sm flex items-center gap-2 hover:bg-accent transition-colors",
                  categoryId === cat.id && "font-semibold",
                )}
              >
                <span
                  className={cn("h-2 w-2 rounded-full", cat.color.split(" ")[0])}
                />
                {cat.label}
                {categoryId === cat.id && " ✓"}
              </button>
            ))}
            <div className="my-1 border-t" />
            <button
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (categoryId) onSetCategory(appId, "")
              }}
              className="w-full text-left px-3 py-1.5 text-xs rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            >
              Hapus kategori
            </button>
          </>
        ) : (
          <div className="px-3 py-2 text-xs text-muted-foreground">
            Belum ada kategori. Buat di menu Kategori.
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ─── Star Button ─────────────────────────────────────────────────────────────

function StarButton({
  isFavorite,
  onClick,
}: {
  isFavorite: boolean
  onClick: (e: React.MouseEvent) => void
}) {
  return (
    <button
      onClick={onClick}
      aria-label={isFavorite ? "Hapus dari favorit" : "Tambahkan ke favorit"}
      className={cn(
        "transition-all duration-150",
        isFavorite
          ? "text-amber-400 hover:text-amber-500 scale-110"
          : "text-muted-foreground/40 hover:text-amber-400",
      )}
    >
      <Star className={cn("h-4 w-4", isFavorite && "fill-current")} />
    </button>
  )
}

// ─── App Card (Grid View) ─────────────────────────────────────────────────────

function AppCard({
  app,
  health,
  isFavorite,
  categoryId,
  customCategories,
  onToggleFavorite,
  onSetCategory,
}: {
  app: PortalAppItem
  health?: PortalAppHealth
  isFavorite: boolean
  categoryId?: string
  customCategories: CustomCategory[]
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onSetCategory: (id: string, catId: string) => void
}) {
  const stopProp = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <a
      href={app.app_url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Buka ${app.name} di tab baru`}
      className="group relative flex flex-col items-center justify-start gap-2 rounded-xl border border-border/50 p-4 pb-3 hover:border-primary/50 hover:shadow-md hover:bg-accent/20 transition-all duration-200 cursor-pointer overflow-hidden"
    >
      {/* Favorite star — top right */}
      <div className="absolute top-2.5 right-2.5 z-10">
        <StarButton
          isFavorite={isFavorite}
          onClick={(e) => onToggleFavorite(app.id, e)}
        />
      </div>

      {/* Icon */}
      <div className="relative mt-1">
        {app.icon_url ? (
          <div
            className={`${iconContainerClass} h-14 w-14 rounded-lg bg-gradient-to-br from-muted/40 to-muted/20 p-2`}
          >
            <img src={app.icon_url} alt={app.name} className={`${iconImgClass} rounded-md`} />
          </div>
        ) : (
          <div className="h-14 w-14 rounded-lg bg-gradient-to-br from-primary/15 to-primary/5 flex items-center justify-center">
            <AppWindow className="h-7 w-7 text-primary/60" />
          </div>
        )}
      </div>

      {/* App name + slug */}
      <div className="text-center w-full px-1">
        <p className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors leading-tight line-clamp-2">
          {app.name}
        </p>
        {app.slug && (
          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{app.slug}</p>
        )}
      </div>

      {/* Hover description tooltip */}
      {app.description && (
        <div className="absolute inset-x-0 bottom-0 translate-y-full group-hover:translate-y-0 transition-transform duration-200 ease-out bg-popover/95 backdrop-blur-sm border-t border-border/50 px-3 py-2 z-20">
          <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-3">
            {app.description}
          </p>
        </div>
      )}

      {/* Status health */}
      <div className="mt-auto pt-1">
        <HealthBadge
          status={health?.status ?? "unknown"}
          latencyMs={health?.latencyMs ?? null}
          message={health?.message}
        />
      </div>

      {/* Category badge */}
      <div onClick={stopProp} className="pt-1">
        <CategoryBadge
          appId={app.id}
          categoryId={categoryId}
          customCategories={customCategories}
          onSetCategory={onSetCategory}
          onClick={stopProp}
        />
      </div>
    </a>
  )
}

// ─── App Row (List View) ──────────────────────────────────────────────────────

function AppRow({
  app,
  health,
  isFavorite,
  categoryId,
  customCategories,
  onToggleFavorite,
  onSetCategory,
}: {
  app: PortalAppItem
  health?: PortalAppHealth
  isFavorite: boolean
  categoryId?: string
  customCategories: CustomCategory[]
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onSetCategory: (id: string, catId: string) => void
}) {
  const [showDesc, setShowDesc] = useState(false)
  const stopProp = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <a
      href={app.app_url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Buka ${app.name} di tab baru`}
      onMouseEnter={() => setShowDesc(true)}
      onMouseLeave={() => setShowDesc(false)}
      className="flex items-center gap-4 p-4 rounded-lg border border-border/40 hover:border-primary/40 hover:bg-accent/10 transition-all duration-200 group cursor-pointer relative"
    >
      {/* Icon */}
      <div className="flex-shrink-0">
        {app.icon_url ? (
          <div className={`${iconContainerClass} h-11 w-11 rounded-md bg-muted/30 p-1.5`}>
            <img src={app.icon_url} alt={app.name} className={iconImgClass} />
          </div>
        ) : (
          <div className="h-11 w-11 rounded-md bg-primary/10 flex items-center justify-center">
            <AppWindow className="h-5 w-5 text-primary/60" />
          </div>
        )}
      </div>

      {/* Name + description (inline on hover) */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-medium text-foreground group-hover:text-primary transition-colors">
            {app.name}
          </p>
          <div onClick={stopProp}>
            <CategoryBadge
              appId={app.id}
              categoryId={categoryId}
              customCategories={customCategories}
              onSetCategory={onSetCategory}
              onClick={stopProp}
            />
          </div>
        </div>
        {app.slug && !showDesc && (
          <p className="text-sm text-muted-foreground truncate">{app.slug}</p>
        )}
        {/* Description on hover */}
        {app.description && showDesc && (
          <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5 transition-all">
            {app.description}
          </p>
        )}
      </div>

      {/* Health badge */}
      <div className="flex-shrink-0">
        <HealthBadge
          status={health?.status ?? "unknown"}
          latencyMs={health?.latencyMs ?? null}
          message={health?.message}
        />
      </div>

      {/* Star + open hint */}
      <div className="flex items-center gap-3 flex-shrink-0">
        <div onClick={stopProp}>
          <StarButton
            isFavorite={isFavorite}
            onClick={(e) => onToggleFavorite(app.id, e)}
          />
        </div>
        <span className="text-xs text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
          Buka →
        </span>
      </div>
    </a>
  )
}

// ─── Category Manager Modal ───────────────────────────────────────────────────

function CategoryManagerModal({
  categories,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onClose,
}: {
  categories: CustomCategory[]
  onAddCategory: (label: string, color: string) => void
  onUpdateCategory: (id: string, label: string, color: string) => void
  onDeleteCategory: (id: string) => void
  onClose: () => void
}) {
  const [newCatLabel, setNewCatLabel] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState("")

  const handleAddCategory = () => {
    if (!newCatLabel.trim()) return
    const color =
      DEFAULT_CATEGORY_COLORS[categories.length % DEFAULT_CATEGORY_COLORS.length]
    onAddCategory(newCatLabel.trim(), color)
    setNewCatLabel("")
  }

  const handleSaveEdit = (id: string) => {
    const color =
      categories.find((c) => c.id === id)?.color ?? DEFAULT_CATEGORY_COLORS[0]
    onUpdateCategory(id, editLabel.trim(), color)
    setEditingId(null)
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Kelola Kategori</CardTitle>
              <CardDescription>
                Buat, edit, atau hapus label kategori aplikasi
              </CardDescription>
            </div>
            <button
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Tutup"
            >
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
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddCategory()
                }}
                className="flex-1 h-9"
              />
              <Button
                onClick={handleAddCategory}
                disabled={!newCatLabel.trim()}
                size="sm"
                className="h-9"
              >
                Tambah
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold">
              Kategori Tersimpan ({categories.length})
            </label>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {categories.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  Belum ada kategori.
                </p>
              ) : (
                categories.map((cat) => (
                  <div
                    key={cat.id}
                    className={cn(
                      "flex items-center gap-2 p-2.5 rounded-lg border",
                      cat.color,
                    )}
                  >
                    {editingId === cat.id ? (
                      <div className="flex-1 flex gap-2">
                        <Input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="flex-1 h-7 text-xs bg-background"
                          autoFocus
                        />
                        <Button
                          size="sm"
                          onClick={() => handleSaveEdit(cat.id)}
                          className="h-7 px-2 text-xs"
                        >
                          Simpan
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                          className="h-7 px-2 text-xs"
                        >
                          Batal
                        </Button>
                      </div>
                    ) : (
                      <>
                        <span className="h-2 w-2 rounded-full bg-current flex-shrink-0" />
                        <span className="flex-1 font-medium text-xs truncate">
                          {cat.label}
                        </span>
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
