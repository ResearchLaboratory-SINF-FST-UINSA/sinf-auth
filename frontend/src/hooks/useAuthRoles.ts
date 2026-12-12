/**
 * useAuthRoles — daftar role user yang SELALU sinkron dengan token terbaru.
 *
 * Versi lama (useMemo di halaman portal) hanya membaca role saat mount,
 * sehingga setelah access token di-refresh, role tidak terbaca ulang dan
 * daftar aplikasi bisa kosong sampai halaman di-refresh manual.
 *
 * Hook ini membaca ulang cookie token secara berkala, saat window regain
 * focus, dan saat ada event login/switch account dari tab lain.
 */

import { useEffect, useState } from "react"
import { AUTH_COOKIE, readCookie } from "@/lib/cookies"
import { parseRolesFromToken } from "@/lib/permissions"
import { authBroadcaster } from "@/stores/authBroadcaster"

const POLL_INTERVAL_MS = 15_000

function currentRoles(): string[] {
  if (typeof document === "undefined") return []
  return parseRolesFromToken(readCookie(AUTH_COOKIE.accessToken)).all
}

/**
 * @returns daftar role gabungan (`groups` + `realm_access.roles`) dari token
 *          yang sedang aktif di cookie.
 */
export function useAuthRoles(): string[] {
  const [roles, setRoles] = useState<string[]>(currentRoles)

  useEffect(() => {
    const sync = () => {
      const next = currentRoles()
      setRoles((prev) => {
        if (prev.length === next.length && prev.every((r, i) => r === next[i])) {
          return prev
        }
        return next
      })
    }

    const timer = window.setInterval(sync, POLL_INTERVAL_MS)
    window.addEventListener("focus", sync)
    document.addEventListener("visibilitychange", sync)
    const unsubscribe = authBroadcaster.subscribe(sync)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", sync)
      document.removeEventListener("visibilitychange", sync)
      unsubscribe()
    }
  }, [])

  return roles
}
