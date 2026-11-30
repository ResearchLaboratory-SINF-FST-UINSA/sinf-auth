/**
 * @components/providers/SettingsProvider
 *
 * Memuat setting publik dari `GET /api/settings/public` sekali saat boot,
 * lalu expose via hook `useAppName()`, `useAppDescription()`, dll.
 *
 * Nilai dari endpoint ini bisa diubah admin dari UI (lihat
 * `pages/admin/AdminSettingsPage`) — tanpa rebuild FE. Selama session,
 * cache di FE tidak di-refresh otomatis; admin yang update nilai bisa
 * trigger manual refresh lewat `refresh()` dari hook.
 *
 * Fallback: selama loading (atau jika endpoint gagal), gunakan nilai
 * build-time `import.meta.env.VITE_*` agar UI tidak blank.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { usePublicSettings } from "@/api/hooks"

interface SettingsContextValue {
  /** Map key → value dari /api/settings/public. */
  values: Record<string, string | null>
  /** True saat fetch pertama sedang jalan. */
  isLoading: boolean
  /** True saat fetch pertama gagal (network / server error). */
  isError: boolean
  /** Paksa refetch. Berguna setelah admin update via UI (sambil invalidate cache BE). */
  refresh: () => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

// Default fallback values (build-time) untuk asset & brand. Dipakai saat
// DB setting belum loaded atau endpoint error. Pakai CDN icon default
// yang sama dengan versi lama agar tidak ada FOUC.
const FALLBACK_FAVICON =
  "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/google.svg"

interface ProviderProps {
  children: ReactNode
  /**
   * Key yang di-fetch saat boot. Tambahkan `app.name` di sini sudah
   * cukup untuk `useAppName()`. Tambahkan brand keys untuk live-update
   * favicon/logo/deskripsi.
   */
  keys?: string[]
}

const DEFAULT_KEYS = [
  "app.name",
  "app.description",
  "app.version",
  "app.url",
  "app.favicon_url",
  "app.logo_url",
  "app.og_image",
]

export function SettingsProvider({
  children,
  keys = DEFAULT_KEYS,
}: ProviderProps) {
  const query = usePublicSettings(keys)
  const [refreshKey, setRefreshKey] = useState(0)

  // Refetch kalau consumer panggil refresh().
  useEffect(() => {
    if (refreshKey > 0) query.refetch()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), [])

  const value = useMemo<SettingsContextValue>(
    () => ({
      values: query.data ?? {},
      isLoading: query.isLoading,
      isError: query.isError,
      refresh,
    }),
    [query.data, query.isLoading, query.isError, refresh],
  )

  return (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  )
}

/* -------------------------------------------------------------------------- */
/* Hooks                                                                      */
/* -------------------------------------------------------------------------- */

function useSettingsContext(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) {
    // Tidak di-wrap provider → fallback diam-diam ke build-time env.
    return {
      values: {},
      isLoading: false,
      isError: false,
      refresh: () => {},
    }
  }
  return ctx
}

/**
 * Helper: ambil nilai `key` dari cache DB. Kalau null/kosong, pakai
 * `fallback` (biasanya `import.meta.env.VITE_*`).
 */
function pick<T extends string>(
  values: Record<string, string | null>,
  key: string,
  fallback: T,
): string {
  const v = values[key]
  if (v !== null && v !== undefined && String(v).trim() !== "") {
    return String(v)
  }
  return fallback ?? ""
}

/**
 * Nama aplikasi live. Prioritas:
 *   1. `app.name` dari DB (jika sudah loaded)
 *   2. `import.meta.env.VITE_APP_NAME` (build-time fallback)
 *   3. string kosong
 */
export function useAppName(): string {
  const { values } = useSettingsContext()
  return pick(values, "app.name", import.meta.env.VITE_APP_NAME ?? "")
}

export function useAppDescription(): string {
  const { values } = useSettingsContext()
  return pick(
    values,
    "app.description",
    import.meta.env.VITE_APP_DESCRIPTION ?? "",
  )
}

export function useAppVersion(): string {
  const {values} = useSettingsContext()
  return pick (
    values,
    "app.version",
    import.meta.env.VITE_APP_VERSION ?? "",
  )
}

export function useAppUrl(): string {
  const { values } = useSettingsContext()
  return pick(values, "app.url", import.meta.env.VITE_APP_URL ?? "")
}

export function useAppFavicon(): string {
  const { values } = useSettingsContext()
  return pick(values, "app.favicon_url", import.meta.env.VITE_FAVICON_URL ?? FALLBACK_FAVICON)
}

export function useAppLogo(): string {
  const { values } = useSettingsContext()
  // Default: pakai favicon (kalau tidak ada logo terpisah).
  return pick(values, "app.logo_url", useAppFavicon())
}

export function useAppOgImage(): string {
  const { values } = useSettingsContext()
  return pick(values, "app.og_image", import.meta.env.VITE_OG_IMAGE ?? "")
}

/**
 * Baca satu key publik dari DB. Return null kalau belum loaded / tidak ada.
 * Pakai untuk site.tagline, smtp.from_name, dll.
 */
export function usePublicSetting(key: string): string | null {
  const { values } = useSettingsContext()
  return values[key] ?? null
}

/**
 * Hook untuk update document.title saat app name loaded.
 * Dipasang sekali di root komponen. Aman dipanggil di mana saja karena
 * side-effectnya idempotent.
 */
export function useDocumentTitle(): void {
  const name = useAppName()
  const lastSet = useRef<string | null>(null)
  useEffect(() => {
    if (lastSet.current === name) return
    lastSet.current = name
    if (name) document.title = name
  }, [name])
}

/**
 * Hook untuk sync meta tags (favicon, description, og:*, twitter:*) ke
 * <head>. Side-effect idempotent — aman dipanggil beberapa kali. Pakai
 * untuk render <BrandHead /> sekali di root.
 *
 * Catatan: social media crawler (Facebook, Twitter, dll.) tidak run
 * JavaScript, jadi og:image & og:url yang di-render di sini HANYA berlaku
 * untuk share via JS-based preview (mis. link unfurl di beberapa app).
 * Untuk crawler publik, og:image masih build-time. Tetap kita update
 * untuk konsistensi kalau halaman dibuka di browser biasa.
 */
export function useBrandHead(): void {
  const name = useAppName()
  const description = useAppDescription()
  const url = useAppUrl()
  const version = useAppVersion()
  const favicon = useAppFavicon()
  const ogImage = useAppOgImage()
  const lastJson = useRef<string>("")

  useEffect(() => {
    const payload = JSON.stringify({ name, description, url, favicon, version, ogImage })
    if (lastJson.current === payload) return
    lastJson.current = payload

    if (typeof document === "undefined") return

    // <link rel="icon">
    setLink("icon", favicon, "image/svg+xml")
    setMeta("description", description, /* byName */ true)
    setMeta("og:title", name, /* byName */ false)
    setMeta("og:description", description, false)
    setMeta("og:url", url, false)
    setMeta("og:image", ogImage, false)
    setMeta("twitter:title", name, false)
    setMeta("twitter:description", description, false)
    setMeta("twitter:url", url, false)
    setMeta("twitter:image", ogImage, false)
  }, [name, description, url, favicon, ogImage])
}

function setMeta(name: string, content: string, byName: boolean): void {
  if (!content) return
  const sel = byName ? `meta[name="${name}"]` : `meta[property="${name}"]`
  let el = document.head.querySelector<HTMLMetaElement>(sel)
  if (!el) {
    el = document.createElement("meta")
    if (byName) el.setAttribute("name", name)
    else el.setAttribute("property", name)
    document.head.appendChild(el)
  }
  el.setAttribute("content", content)
}

function setLink(rel: string, href: string, type: string): void {
  if (!href) return
  let el = document.head.querySelector<HTMLLinkElement>(
    `link[rel="${rel}"]`,
  )
  if (!el) {
    el = document.createElement("link")
    el.setAttribute("rel", rel)
    document.head.appendChild(el)
  }
  el.setAttribute("type", type)
  el.setAttribute("href", href)
}
