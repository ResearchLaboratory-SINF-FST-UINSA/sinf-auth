/**
 * @lib/appPreferences
 *
 * Tipe + helper PURE untuk preferensi tampilan aplikasi portal.
 *
 * Modul ini TIDAK menyentuh React, store, atau jaringan — semua fungsi
 * menerima input dan mengembalikan nilai baru. Gunanya:
 *   1. dipakai Task 12 (komponen `AppsExplorer`) untuk menghitung daftar
 *      aplikasi yang terlihat, urutan, dan status health;
 *   2. dipakai sebagai sumber tipe bersama oleh `api.service.ts` dan
 *      `api/hooks.ts`.
 *
 * Konvensi nama field di FE: camelCase (`appCategories`, `sortMode`,
 * `viewMode`). Pemetaan snake_case ↔ camelCase dilakukan di layer API
 * (`api/endpoints/api.service.ts`), jadi modul ini tidak pernah melihat
 * nama field snake_case dari backend.
 */

export type SortMode = "default" | "name-asc" | "favorites"
export type ViewMode = "grid" | "list"

/**
 * Status kesehatan aplikasi (lihat backend health_service).
 *
 * `maintenance` BUKAN hasil probe — status ini disetel manual oleh admin
 * (kolom `manual_status` di `external_applications`) dan menggantikan
 * status health check di tampilan portal.
 */
export type HealthStatus = "up" | "degraded" | "down" | "maintenance" | "unknown"

/** Status manual yang bisa disetel admin per aplikasi. */
export type ManualAppStatus = "maintenance" | "info" | null

/** Kategori buatan user (bukan kategori bawaan backend). */
export interface CustomCategory {
  id: string
  label: string
  color: string
}

/** Preferensi tampilan aplikasi milik satu user. */
export interface AppPreferences {
  /** Kategori buatan user. */
  categories: CustomCategory[]
  /** Map `appId` → `categoryId`. */
  appCategories: Record<string, string>
  /** Daftar `appId` yang ditandai favorit. */
  favorites: string[]
  sortMode: SortMode
  viewMode: ViewMode
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  categories: [],
  appCategories: {},
  favorites: [],
  sortMode: "default",
  viewMode: "grid",
}

/**
 * Key localStorage versi lama (sebelum preferensi disimpan di server).
 * Dipakai sekali untuk migrasi data existing user.
 */
export const LEGACY_LS_KEYS = [
  "portal_app_favorites",
  "portal_app_categories",
  "portal_app_custom_categories",
] as const

/** Peta key legacy → field preferensi yang dipUNYAI key tersebut. */
const LEGACY_KEY_BY_FIELD = {
  favorites: "portal_app_favorites",
  appCategories: "portal_app_categories",
  categories: "portal_app_custom_categories",
} as const

/** Bentuk minimum aplikasi portal agar bisa difilter/diurutkan. */
export interface FilterableApp {
  id: string
  name?: string | null
  slug?: string | null
}

export interface FilterAppsOptions {
  query?: string
  categoryId?: string
  sortMode?: SortMode
  favorites?: readonly string[]
  appCategories?: Record<string, string>
}

/** ID acak untuk kategori baru. */
function generateId(): string {
  return Math.random().toString(36).slice(2, 9)
}

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase()
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    // localStorage bisa dinonaktifkan / penuh / berisi JSON rusak.
    return null
  }
}

/**
 * Filter + sortir daftar aplikasi.
 *
 * Aturan:
 *   - `query` (lowercase, trim) dicocokkan ke `name` atau `slug` (contains).
 *   - `categoryId`:
 *       • `"all"`  → semua app.
 *       • `"none"` → app yang TIDAK punya entri di `appCategories`.
 *       • selain itu → app dengan `appCategories[app.id] === categoryId`.
 *   - `sortMode`:
 *       • `"default"`   → urutan input dipertahankan.
 *       • `"name-asc"`  → `localeCompare(b.name, "id")`.
 *       • `"favorites"` → app yang ada di `favorites` didahulukan,
 *                        tie-break `localeCompare(b.name, "id")`.
 *
 * Tidak mutate array/objek input — selalu mengembalikan array baru.
 */
export function filterApps<T extends FilterableApp>(
  apps: T[],
  options: FilterAppsOptions = {},
): T[] {
  const { query, categoryId = "all", sortMode = "default" } = options
  const favorites = new Set(options.favorites ?? [])
  const appCategories = options.appCategories ?? {}

  const needle = normalize(query)

  let result = apps.filter((app) => {
    if (needle) {
      const name = normalize(app.name)
      const slug = normalize(app.slug)
      if (!name.includes(needle) && !slug.includes(needle)) return false
    }

    if (categoryId === "all") return true
    if (categoryId === "none") return appCategories[app.id] === undefined
    return appCategories[app.id] === categoryId
  })

  if (sortMode === "name-asc") {
    result = [...result].sort((a, b) =>
      (a.name ?? "").localeCompare(b.name ?? "", "id"),
    )
  } else if (sortMode === "favorites") {
    result = [...result].sort((a, b) => {
      const aFav = favorites.has(a.id) ? 0 : 1
      const bFav = favorites.has(b.id) ? 0 : 1
      if (aFav !== bFav) return aFav - bFav
      return (a.name ?? "").localeCompare(b.name ?? "", "id")
    })
  }

  return result
}

/** Toggle status favorit untuk satu `appId`. Mengembalikan objek baru. */
export function toggleFavorite(prefs: AppPreferences, appId: string): AppPreferences {
  const current = new Set(prefs.favorites ?? [])
  if (current.has(appId)) {
    current.delete(appId)
  } else {
    current.add(appId)
  }
  return { ...prefs, favorites: Array.from(current) }
}

/**
 * Set kategori untuk satu aplikasi.
 * `categoryId === ""` menghapus entri (app kembali "tanpa kategori").
 */
export function setAppCategory(
  prefs: AppPreferences,
  appId: string,
  categoryId: string,
): AppPreferences {
  const appCategories = { ...(prefs.appCategories ?? {}) }
  if (categoryId) {
    appCategories[appId] = categoryId
  } else {
    delete appCategories[appId]
  }
  return { ...prefs, appCategories }
}

/** Tambah kategori baru di akhir daftar. */
export function addCategory(
  prefs: AppPreferences,
  label: string,
  color: string,
): AppPreferences {
  const category: CustomCategory = { id: generateId(), label, color }
  return { ...prefs, categories: [...(prefs.categories ?? []), category] }
}

/** Ubah label + warna kategori yang sudah ada. */
export function updateCategory(
  prefs: AppPreferences,
  id: string,
  label: string,
  color: string,
): AppPreferences {
  const categories = (prefs.categories ?? []).map((cat) =>
    cat.id === id ? { ...cat, label, color } : cat,
  )
  return { ...prefs, categories }
}

/**
 * Hapus kategori DAN seluruh entri `appCategories` yang menunjuk id itu
 * (app yang tadi berada di kategori tersebut kembali "tanpa kategori").
 */
export function removeCategory(prefs: AppPreferences, id: string): AppPreferences {
  const categories = (prefs.categories ?? []).filter((cat) => cat.id !== id)

  const appCategories: Record<string, string> = {}
  for (const [appId, categoryId] of Object.entries(prefs.appCategories ?? {})) {
    if (categoryId !== id) appCategories[appId] = categoryId
  }

  return { ...prefs, categories, appCategories }
}

export interface HealthStatusMeta {
  label: string
  dot: string
  text: string
}

/** Metadata tampilan (label + warna) untuk status health aplikasi. */
export function healthStatusMeta(status: HealthStatus): HealthStatusMeta {
  switch (status) {
    case "up":
      return { label: "Online", dot: "bg-emerald-500", text: "text-emerald-600" }
    case "degraded":
      return { label: "Gangguan", dot: "bg-amber-500", text: "text-amber-600" }
    case "down":
      return { label: "Mati", dot: "bg-red-500", text: "text-red-600" }
    case "maintenance":
      return { label: "Maintenance", dot: "bg-blue-500", text: "text-blue-600" }
    case "unknown":
    default:
      return { label: "Belum dicek", dot: "bg-zinc-400", text: "text-muted-foreground" }
  }
}

/**
 * Baca preferensi versi lama dari localStorage.
 * Return `Partial<AppPreferences>` kalau ada isinya, else `null`.
 *
 * Field yang tidak tersimpan di legacy (`sortMode`, `viewMode`) tidak
 * dikembalikan — pemanggil tinggal menggabungkan dengan default server.
 */
export function readLegacyPreferences(): Partial<AppPreferences> | null {
  const favorites = readJson<string[]>(LEGACY_KEY_BY_FIELD.favorites)
  const appCategories = readJson<Record<string, string>>(
    LEGACY_KEY_BY_FIELD.appCategories,
  )
  const categories = readJson<CustomCategory[]>(LEGACY_KEY_BY_FIELD.categories)

  const result: Partial<AppPreferences> = {}

  if (Array.isArray(favorites)) {
    result.favorites = favorites.filter((id): id is string => typeof id === "string")
  }
  if (appCategories && typeof appCategories === "object") {
    result.appCategories = { ...appCategories }
  }
  if (Array.isArray(categories)) {
    result.categories = categories
      .filter((cat) => cat && typeof cat.id === "string" && typeof cat.label === "string")
      .map((cat) => ({
        id: cat.id,
        label: cat.label,
        color: typeof cat.color === "string" ? cat.color : "",
      }))
  }

  if (
    result.favorites === undefined &&
    result.appCategories === undefined &&
    result.categories === undefined
  ) {
    return null
  }

  return result
}

/** Hapus semua key legacy dari localStorage (dipanggil setelah migrasi). */
export function clearLegacyPreferences(): void {
  try {
    for (const key of LEGACY_LS_KEYS) {
      window.localStorage.removeItem(key)
    }
  } catch {
    // localStorage tidak tersedia — abaikan.
  }
}
