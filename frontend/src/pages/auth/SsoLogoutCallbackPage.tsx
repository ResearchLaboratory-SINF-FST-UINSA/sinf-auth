import { useEffect, useRef } from "react"
import { Navigate, useSearchParams } from "react-router-dom"

import { Spinner } from "@/components/Spinner"
import { useAuthStore } from "@/stores/useAuthStore"

/**
 * /sso/logout-callback — penampung redirect dari Keycloak setelah
 * end-session berhasil (front-channel). Tugas halaman ini:
 *   1. Bersihkan auth store + cookie FE-managed
 *   2. Bersihkan query string dari address bar
 *   3. Navigate ke `next` (default /login)
 *
 * Halaman ini TIDAK render setelah mount — Navigate akan langsung replace.
 */
export default function SsoLogoutCallbackPage() {
  const [searchParams] = useSearchParams()
  const ranOnce = useRef(false)
  const { clear } = useAuthStore()

  useEffect(() => {
    if (ranOnce.current) return
    ranOnce.current = true

    // 1. Clear auth state — hapus user, saved accounts, dan cookie token.
    clear()

    // 2. Bersihkan query string supaya reload tidak double-process dan URL
    // tidak bocor lewat history (memang query-nya cuma `next`, tapi konsisten
    // dengan SsoCallbackPage).
    const cleanUrl = window.location.pathname
    window.history.replaceState(null, "", cleanUrl)
  }, [clear])

  const nextRaw = searchParams.get("next") || "/login"
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/login"

  // Render spinner sekilas — efek di atas + Navigate di bawah sudah cukup
  // cepat. Tetap dirender kalau ada error navigasi.
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas text-ink">
      <Spinner size="lg" showDots />
      <div className="text-sm text-muted-foreground">Menyelesaikan logout…</div>
      <Navigate to={next} replace />
    </div>
  )
}
