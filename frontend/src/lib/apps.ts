/**
 * @lib/apps
 *
 * Utilitas tampilan untuk daftar aplikasi (icon container, sorting).
 *
 * - `iconContainerClass`: container seragam untuk ikon aplikasi.
 *   Pakai `object-contain` (bukan `object-cover`) + latar `bg-muted`
 *   + padding halus, supaya logo dengan rasio apapun tidak terpotong
 *   dan tidak dempet ke tepi container.
 *
 * - `sortAppsByDisplayOrder`: sortir apps sehingga:
 *     • apps dengan `display_order > 0` tampil duluan, ascending.
 *     • apps dengan `display_order == 0` (atau null/undefined) dianggap
 *       "tanpa urutan" dan ditempatkan di akhir, lalu diurutkan alfabetis
 *       sebagai tie-breaker.
 *
 * - Fallback metadata aplikasi (versi & deskripsi) dipakai selama kolom
 *   baru belum diisi di backend — supaya tampilan tidak kosong.
 */

import type { CSSProperties } from "react"

/** Fallback versi aplikasi ketika kolom `version` masih kosong. */
export const FALLBACK_APP_VERSION = "v0.0.0"

/** Fallback ringkasan singkat (tampil di bawah judul aplikasi). */
export const FALLBACK_APP_SHORT_DESCRIPTION =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Ringkasan singkat aplikasi akan tampil di sini."

/** Fallback deskripsi lengkap / panduan (tampil di modal info). */
export const FALLBACK_APP_FULL_DESCRIPTION =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur."

/**
 * Ambil metadata aplikasi dengan fallback.
 *
 * Nilai kosong (`null` / `undefined` / string spasi) dianggap belum diisi.
 */
export function resolveAppVersion(version?: string | null): string {
  const trimmed = (version ?? "").trim()
  return trimmed || FALLBACK_APP_VERSION
}

export function resolveAppShortDescription(
  shortDescription?: string | null,
): string {
  const trimmed = (shortDescription ?? "").trim()
  return trimmed || FALLBACK_APP_SHORT_DESCRIPTION
}

export function resolveAppFullDescription(
  fullDescription?: string | null,
): string {
  const trimmed = (fullDescription ?? "").trim()
  return trimmed || FALLBACK_APP_FULL_DESCRIPTION
}

/**
 * Format waktu pemeriksaan terakhir jadi teks relatif ("2 menit lalu").
 * Nilai 0 / tidak valid → `null` (caller tidak menampilkan apa pun).
 */
export function formatCheckedAt(epochSeconds?: number | null): string | null {
  if (!epochSeconds || epochSeconds <= 0) return null
  const deltaSec = Math.floor(Date.now() / 1000) - epochSeconds
  if (deltaSec < 0) return "baru saja"
  if (deltaSec < 60) return "baru saja"
  const minutes = Math.floor(deltaSec / 60)
  if (minutes < 60) return `${minutes} menit lalu`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} jam lalu`
  const days = Math.floor(hours / 24)
  return `${days} hari lalu`
}

/** ClassName container ikon aplikasi. Ukuran ditambah via utility class
 *  (mis. `h-14 w-14`) — lihat contoh pemakaian. */
export const iconContainerClass =
  "flex items-center justify-center rounded-md bg-muted/60 dark:bg-zinc-800/60 border border-border/40 shrink-0 overflow-hidden"

/** ClassName gambar di dalam container. Pakai `object-contain` agar
 *  logo apapun (persegi, landscape, portrait) ditampilkan utuh tanpa
 *  crop. `max-w-full max-h-full` mengunci ukuran terhadap container. */
export const iconImgClass = "max-w-full max-h-full object-contain p-1"

/** ClassName placeholder (ikon Lucide) untuk app tanpa `icon_url`. */
export const iconPlaceholderClass = "text-muted-foreground"

interface AppLike {
  display_order?: number | null
  name?: string | null
}

/**
 * Sort app sehingga apps dengan `display_order` > 0 tampil duluan
 * ascending; `display_order` 0 / null dianggap "tanpa urutan" dan
 * ditempatkan di akhir (diurut alfabetis sebagai tie-breaker).
 *
 * Tidak mutate array asal — pakai `[...arr].sort`.
 */
export function sortAppsByDisplayOrder<T extends AppLike>(apps: T[]): T[] {
  return [...apps].sort((a, b) => {
    const ao = a.display_order ?? 0
    const bo = b.display_order ?? 0
    const aUnset = ao <= 0
    const bUnset = bo <= 0
    if (aUnset && bUnset) {
      return (a.name ?? "").localeCompare(b.name ?? "")
    }
    if (aUnset) return 1 // a ke akhir
    if (bUnset) return -1 // b ke akhir
    return ao - bo
  })
}

/** Style tambahan (opsional) untuk kontainer ikon — biasanya tidak
 *  dipakai, tapi tersedia kalau caller butuh override dimensi inline. */
export const iconContainerStyle: CSSProperties = {}

/**
 * Filter defensive di FE untuk daftar aplikasi dari `GET /api/portal/apps`.
 *
 * Backend sudah memfilter berdasarkan role user (default-deny), tapi
 * kalau backend longgar (mis. mode publik), FE tetap harus menjamin
 * bahwa app dengan `allowed_role_codes` yang tidak cocok dengan role
 * user TIDAK ditampilkan.
 *
 * Aturan:
 *   - `allowed_role_codes` undefined / null → FE tidak filter
 *     (anggap backend authoritative).
 *   - `allowed_role_codes` kosong `[]` → tidak ada role yang boleh
 *     akses ⇒ drop semua.
 *   - `allowed_role_codes` non-kosong → drop app yang tidak punya
 *     role code cocok dengan `userRoles`. Pencocokan dilakukan tanpa
 *     prefix `/` agar konsisten dengan JWT Keycloak.
 */
export function filterAppsByUserAccess<
  T extends { allowed_role_codes?: string[] | null },
>(apps: T[], userRoles: readonly string[]): T[] {
  const normalizedUser = new Set(
    userRoles
      .filter((r): r is string => typeof r === "string")
      .map((r) => r.replace(/^\//, "")),
  )
  return apps.filter((app) => {
    const codes = app.allowed_role_codes
    if (codes === undefined || codes === null) return true // backend authoritative
    if (codes.length === 0) return false // tidak ada role yang diizinkan
    return codes.some((code) => normalizedUser.has(code.replace(/^\//, "")))
  })
}