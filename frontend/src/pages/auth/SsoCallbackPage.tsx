import { useEffect, useRef, useState } from "react"
import { Navigate, useNavigate, useSearchParams } from "react-router-dom"

import { AxiosError } from "axios"
import { Spinner } from "@/components/Spinner"
import { useAuthStore } from "@/stores/useAuthStore"
import { apiService } from "@/api/endpoints/api.service"
import { AUTH_COOKIE, writeCookie } from "@/lib/cookies"

/**
 * /sso/callback — penampung redirect dari backend setelah SSO Keycloak
 * berhasil. URL fragment berisi token (access + refresh) yang tidak
 * pernah dikirim ke server, sehingga aman untuk dipakai SPA.
 *
 * Alur singkat:
 *   1. Parse window.location.hash → { access_token, refresh_token, ... }
 *   2. persistTokens() tulis cookie FE-managed
 *   3. getMe() ambil profil user
 *   4. setCurrentUser() + navigate ke `next` (default /dashboard)
 *
 * Kalau BE redirect balik dengan ?sso_error=... (error dari Keycloak),
 * tampilkan pesan lalu arahkan ke /login.
 */
export default function SsoCallbackPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [phase, setPhase] = useState<"loading" | "error">("loading")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const ranOnce = useRef(false)
  const { setCurrentUser } = useAuthStore()

  // Pakai ?sso_error=... query dari BE kalau Keycloak mengembalikan error
  // (lihat backend _redirect_with_error). Dipakai sebagai fallback utama
  // — fragment diproses oleh effect di bawah.
  const ssoErrorFromQuery = searchParams.get("sso_error")

  useEffect(() => {
    if (ranOnce.current) return
    ranOnce.current = true

    const run = async () => {
      // Parse fragment: '#access_token=...&refresh_token=...&next=/dashboard'
      const hash = window.location.hash.replace(/^#/, "")
      const params = new URLSearchParams(hash)
      const accessToken = params.get("access_token")
      const refreshToken = params.get("refresh_token")
      const expiresIn = parseInt(params.get("expires_in") || "900", 10)
      const refreshExpiresIn = parseInt(params.get("refresh_expires_in") || "604800", 10)
      const nextRaw = params.get("next") || "/portal"
      const next = nextRaw.startsWith("/") ? nextRaw : "/portal"

      if (!accessToken) {
        setPhase("error")
        setErrorMsg(
          decodeURIComponent(ssoErrorFromQuery || "") ||
            "Token SSO tidak ditemukan pada URL. Coba login ulang.",
        )
        return
      }

      // Tulis cookie FE-managed — keycloak token di FE dipakai untuk
      // header Authorization dan refresh flow, sama persis dengan login
      // password.
      writeCookie(AUTH_COOKIE.accessToken, accessToken, {
        maxAgeSec: Number.isFinite(expiresIn) ? expiresIn : 900,
      })
      if (refreshToken) {
        writeCookie(AUTH_COOKIE.refreshToken, refreshToken, {
          maxAgeSec: Number.isFinite(refreshExpiresIn) ? refreshExpiresIn : 7 * 24 * 60 * 60,
        })
      }

      // Bersihkan fragment dari address bar supaya reload tidak double-process
      // dan supaya URL tidak bocor lewat history.
      const cleanUrl = window.location.pathname + window.location.search
      window.history.replaceState(null, "", cleanUrl)

      try {
        const profile = await apiService.getMe()
        setCurrentUser(profile)
        navigate(next, { replace: true })
      } catch (err) {
        if (err instanceof AxiosError) {
          // Token mungkin tidak valid (mis. user tidak ada di DB lokal).
          const detail = (err.response?.data as { detail?: string } | undefined)?.detail
          setErrorMsg(detail || "Gagal memuat profil setelah SSO. Coba login ulang.")
        } else {
          setErrorMsg("Gagal memuat profil setelah SSO.")
        }
        setPhase("error")
      }
    }

    void run()
  }, [navigate, setCurrentUser, ssoErrorFromQuery])

  if (phase === "error") {
    // Lempar ke /login dengan error agar user bisa coba lagi.
    return (
      <Navigate
        to={`/login?sso_error=${encodeURIComponent(errorMsg || "SSO gagal")}`}
        replace
      />
    )
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas text-ink">
      <Spinner size="lg" showDots />
      <div className="text-sm text-muted-foreground">Menyelesaikan login SSO…</div>
    </div>
  )
}
