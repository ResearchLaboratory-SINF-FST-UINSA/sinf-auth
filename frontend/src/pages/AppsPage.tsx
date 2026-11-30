import { useState, useMemo, useEffect, useCallback } from "react"
import { Link } from "react-router-dom"
import {
  AppWindow,
  CircleAlert,
  LayoutGrid,
  List,
  Search,
  Star,
  SortAsc,
  X,
  Tag,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { PageHeader } from "@/components/PageHeader"
import { usePortalApps } from "@/api/hooks"
import { useAppName } from "@/components/providers/SettingsProvider"
import {
  iconContainerClass,
  iconImgClass,
  sortAppsByDisplayOrder,
  filterAppsByUserAccess,
} from "@/lib/apps"
import { readAuthRoles } from "@/lib/permissions"

// ─── Types ───────────────────────────────────────────────────────────────────

type ViewMode = "grid" | "list"
type SortMode = "default" | "name-asc" | "favorites"

// ─── LocalStorage Helpers ─────────────────────────────────────────────────────

const LS_FAVORITES_KEY = "portal_app_favorites"
const LS_CATEGORIES_KEY = "portal_app_categories"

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
    // Storage might be full or disabled — silently ignore
  }
}

// ─── Category Config ──────────────────────────────────────────────────────────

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

interface CustomCategory {
  id: string
  label: string
  color: string
}

function loadCustomCategories(): CustomCategory[] {
  return loadFromLS<CustomCategory[]>(LS_CUSTOM_CATEGORIES_KEY, [
    { id: "keuangan", label: "Keuangan", color: DEFAULT_COLORS[0] },
    { id: "hr", label: "HR & People", color: DEFAULT_COLORS[1] },
    { id: "ops", label: "Operasional", color: DEFAULT_COLORS[2] },
  ])
}

function getCategoryConfig(categories: CustomCategory[], value?: string): CustomCategory | null {
  if (!value) return null
  return categories.find((c) => c.id === value) ?? null
}

function generateId(): string {
  return Math.random().toString(36).slice(2, 9)
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function AppsPage() {
  const appsQ = usePortalApps()
  const appName = useAppName()
  const userRoles = readAuthRoles().all

  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>("grid")
  const [searchQuery, setSearchQuery] = useState("")
  const [sortMode, setSortMode] = useState<SortMode>("default")
  const [showCategoryManager, setShowCategoryManager] = useState(false)

  // Persistent user preferences (localStorage)
  const [favorites, setFavorites] = useState<Set<string>>(
    () => new Set(loadFromLS<string[]>(LS_FAVORITES_KEY, []))
  )
  const [appCategories, setAppCategories] = useState<Record<string, string>>(
    () => loadFromLS<Record<string, string>>(LS_CATEGORIES_KEY, {})
  )
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>(
    () => loadCustomCategories()
  )

  // Sync favorites to localStorage whenever they change
  useEffect(() => {
    saveToLS(LS_FAVORITES_KEY, Array.from(favorites))
  }, [favorites])

  // Sync app-to-category mapping to localStorage
  useEffect(() => {
    saveToLS(LS_CATEGORIES_KEY, appCategories)
  }, [appCategories])

  // Sync custom categories to localStorage
  useEffect(() => {
    saveToLS(LS_CUSTOM_CATEGORIES_KEY, customCategories)
  }, [customCategories])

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

  const addCategory = useCallback((label: string) => {
    if (!label.trim()) return
    const newCat: CustomCategory = {
      id: generateId(),
      label: label.trim(),
      color: DEFAULT_COLORS[customCategories.length % DEFAULT_COLORS.length],
    }
    setCustomCategories((prev) => [...prev, newCat])
  }, [customCategories.length])

  const updateCategory = useCallback((id: string, label: string, color: string) => {
    setCustomCategories((prev) =>
      prev.map((c) => (c.id === id ? { ...c, label: label.trim(), color } : c))
    )
  }, [])

  const deleteCategory = useCallback((id: string) => {
    setCustomCategories((prev) => prev.filter((c) => c.id !== id))
    setAppCategories((prev) => {
      const next = { ...prev }
      Object.keys(next).forEach((key) => {
        if (next[key] === id) delete next[key]
      })
      return next
    })
  }, [])

  // Base list: filtered by role access + sorted by display order
  const allApps = useMemo(
    () =>
      sortAppsByDisplayOrder(
        filterAppsByUserAccess(appsQ.data ?? [], userRoles)
      ),
    [appsQ.data, userRoles]
  )

  // Apply search → sort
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
  const favoriteCount = Array.from(favorites).filter((id) =>
    allApps.some((a) => a.id === id)
  ).length

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Dashboard", href: "/dashboard" },
          { label: "All Apps" },
        ]}
        title="All Apps"
        description="Daftar lengkap aplikasi yang dapat Anda akses dengan peran aktif."
      />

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

            {/* Controls */}
            {!hasNoAppsAtAll && (
              <div className="flex items-center gap-2 flex-wrap">
                {/* Search */}
                <div className="relative flex-1 sm:flex-none min-w-0">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                  <Input
                    type="text"
                    placeholder="Cari aplikasi..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-8 w-full sm:w-48"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label="Clear search"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Category Manager Button */}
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
                      <SortAsc className="h-4 w-4" />
                      <span className="hidden sm:inline text-xs">Urutkan</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuRadioGroup
                      value={sortMode}
                      onValueChange={(v) => setSortMode(v as SortMode)}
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
                    variant={viewMode === "grid" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setViewMode("grid")}
                    className="h-7 w-7 p-0"
                    title="Grid view"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant={viewMode === "list" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setViewMode("list")}
                    className="h-7 w-7 p-0"
                    title="List view"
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
                <Button asChild variant="outline" size="sm">
                  <Link to="/profile">Buka Profile</Link>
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
                <AppCard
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
                <AppRow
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

      {/* Category Manager Modal */}
      {showCategoryManager && (
        <CategoryManagerModal
          categories={customCategories}
          onAddCategory={addCategory}
          onUpdateCategory={updateCategory}
          onDeleteCategory={deleteCategory}
          onClose={() => setShowCategoryManager(false)}
        />
      )}
    </div>
  )
}

// ─── Empty State ──────────────────────────────────────────────────────────────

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

// ─── Category Badge ───────────────────────────────────────────────────────────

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
  const cfg = categoryId ? getCategoryConfig(customCategories, categoryId) : null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          onClick={onClick}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
            cfg
              ? cfg.color
              : "bg-muted/50 text-muted-foreground hover:bg-muted"
          }`}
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

// ─── Star Button ──────────────────────────────────────────────────────────────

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
      className={`transition-all duration-150 ${
        isFavorite
          ? "text-amber-400 hover:text-amber-500 scale-110"
          : "text-muted-foreground/40 hover:text-amber-400"
      }`}
    >
      <Star className={`h-4 w-4 ${isFavorite ? "fill-current" : ""}`} />
    </button>
  )
}

// ─── App Card (Grid View) ─────────────────────────────────────────────────────

function AppCard({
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
        <StarButton isFavorite={isFavorite} onClick={(e) => onToggleFavorite(app.id, e)} />
      </div>

      {/* Icon */}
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
        {/* Status dot */}
        <div className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full bg-green-500 border-2 border-white dark:border-slate-900" />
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

      {/* Category badge */}
      <div onClick={stopProp} className="mt-auto pt-1">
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

      {/* Star + open hint */}
      <div className="flex items-center gap-3 flex-shrink-0">
        <div onClick={stopProp}>
          <StarButton isFavorite={isFavorite} onClick={(e) => onToggleFavorite(app.id, e)} />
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
  onAddCategory: (label: string) => void
  onUpdateCategory: (id: string, label: string, color: string) => void
  onDeleteCategory: (id: string) => void
  onClose: () => void
}) {
  const [newCatLabel, setNewCatLabel] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState("")

  const handleAddCategory = () => {
    onAddCategory(newCatLabel)
    setNewCatLabel("")
  }

  const handleSaveEdit = (id: string) => {
    onUpdateCategory(id, editLabel, categories.find((c) => c.id === id)?.color || "")
    setEditingId(null)
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Kelola Kategori</CardTitle>
          <CardDescription>Buat, edit, atau hapus kategori untuk aplikasi Anda</CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Add New Category */}
          <div className="space-y-3">
            <label className="text-sm font-medium">Tambah Kategori Baru</label>
            <div className="flex gap-2">
              <Input
                type="text"
                placeholder="Nama kategori..."
                value={newCatLabel}
                onChange={(e) => setNewCatLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddCategory()
                }}
                className="flex-1"
              />
              <Button
                onClick={handleAddCategory}
                disabled={!newCatLabel.trim()}
                size="sm"
              >
                Tambah
              </Button>
            </div>
          </div>

          {/* Existing Categories */}
          <div className="space-y-3">
            <label className="text-sm font-medium">Kategori yang Ada ({categories.length})</label>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {categories.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  Belum ada kategori. Buat kategori baru di atas.
                </p>
              ) : (
                categories.map((cat) => (
                  <div key={cat.id} className={`flex items-center gap-2 p-3 rounded-lg border ${cat.color}`}>
                    {editingId === cat.id ? (
                      <div className="flex-1 flex gap-2">
                        <Input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="flex-1 h-8"
                          autoFocus
                        />
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => handleSaveEdit(cat.id)}
                          className="h-8"
                        >
                          Simpan
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setEditingId(null)}
                          className="h-8"
                        >
                          Batal
                        </Button>
                      </div>
                    ) : (
                      <>
                        <span className="h-3 w-3 rounded-full bg-current flex-shrink-0" />
                        <span className="flex-1 font-medium text-sm">{cat.label}</span>
                        <button
                          onClick={() => {
                            setEditingId(cat.id)
                            setEditLabel(cat.label)
                          }}
                          className="text-xs px-2 py-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                          title="Edit"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => onDeleteCategory(cat.id)}
                          className="text-xs px-2 py-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors text-red-600 dark:text-red-400"
                          title="Hapus"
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

        <div className="px-6 py-4 border-t flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </Card>
    </div>
  )
}