/**
 * @lib/cookies
 *
 * Helper untuk FE-managed cookies. Backend SINF tidak menyetel HttpOnly
 * cookie — ia mengembalikan access/refresh token di body response. FE lalu
 * menyalin token ke FE-managed cookie dengan helper di sini.
 *
 * KEAMANAN: cookie ini NON-HttpOnly, sehingga bisa dibaca JS. Trade-off
 * yang diambil: konsistensi dengan desain FE yang sudah ada (yang
 * mengandalkan document.cookie untuk sync lintas tab) tanpa harus
 * mengubah backend. Untuk produksi, backend perlu menyetel HttpOnly
 * cookie sendiri.
 *
 * Format value di-encode dengan encodeURIComponent agar karakter khusus
 * (mis. JWT yang berisi '.', '_', '-') tidak pecah.
 */

const DEFAULTS = {
  path: "/",
  sameSite: "None" as const,
}

function safeName(name: string): string {
  // Tolak karakter yang bisa dipakai untuk injeksi nama cookie.
  return name.replace(/[^a-zA-Z0-9_-]/g, "")
}

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null
  const target = safeName(name)
  if (!target) return null
  const cookies = document.cookie ? document.cookie.split("; ") : []
  for (const c of cookies) {
    const eq = c.indexOf("=")
    const key = eq >= 0 ? c.slice(0, eq) : c
    if (key === target) {
      const raw = eq >= 0 ? c.slice(eq + 1) : ""
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return null
}

export function writeCookie(
  name: string,
  value: string,
  options: { maxAgeSec?: number; path?: string; sameSite?: "Lax" | "Strict" | "None", domain?: string } = {},
): void {
  if (typeof document === "undefined") return
  const safe = safeName(name)
  if (!safe) return
  const v = encodeURIComponent(value)
  const path = options.path ?? DEFAULTS.path
  
  // Deteksi otomatis jika menggunakan HTTPS, wajib pakai Secure flag
  const isSecure = window.location.protocol === "https:" ? "; Secure" : "";
  
  // Jika frontend (azizlab.my.id) dan backend (api.azizlab.my.id) beda subdomain, 
  // SameSite=Lax kadang diblokir oleh browser saat redirect SSO. Gunakan ini:
  const sameSite = options.sameSite ?? (isSecure ? "None" : "Lax");
  
  const maxAge = options.maxAgeSec ?? 7 * 24 * 60 * 60 // 7 hari default
  
  // Setel cookie dengan format yang tepat
  document.cookie = `${safe}=${v}; Path=${path}; Max-Age=${maxAge}; SameSite=${sameSite}${isSecure}`
}

export function clearCookie(name: string, path: string = "/"): void {
  if (typeof document === "undefined") return
  const safe = safeName(name)
  if (!safe) return

  // Wajib mendeteksi HTTPS dan menyamakan atribut seperti saat writeCookie
  const isSecure = window.location.protocol === "https:" ? "; Secure" : "";
  const sameSite = isSecure ? "None" : "Lax";

  document.cookie = `${safe}=; Path=${path}; Max-Age=0; SameSite=${sameSite}${isSecure}`
}

export const AUTH_COOKIE = {
  accessToken: "onegate_at",
  refreshToken: "onegate_rt",
  activeAccount: "active_account_id",
} as const
