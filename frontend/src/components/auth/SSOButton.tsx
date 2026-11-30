import { Button } from "@/components/ui/button"
import { BACKEND_CONFIG } from "@/api/config"

/**
 * `next` adalah path FE tujuan setelah SSO berhasil (default /dashboard).
 * Backend `sso.callback` akan membatasi dirinya ke path FE yang valid
 * (lihat backend/app/modules/auth/sso.py:is_safe_next_url).
 */
type Props = {
  next?: string
  className?: string
  label?: string
}

function joinBaseUrl(): string {
  // Gabung origin + prefix dengan smart join. Kalau origin == prefix
  // (config FE yang pakai path relatif seperti "/api"), hasilnya cukup
  // satu segment, sehingga tidak jadi "/api/api/auth/sso/login".
  const origin = BACKEND_CONFIG.MAIN_API.origin
  const prefix = BACKEND_CONFIG.MAIN_API.prefix
  if (!origin || origin === prefix) return prefix
  const cleanOrigin = origin.replace(/\/+$/, "")
  const pathPrefix = prefix.startsWith("/") ? prefix : `/${prefix}`
  return `${cleanOrigin}${pathPrefix}`
}

export default function SSOButton({ next = "/portal", className, label = "Masuk dengan SSO" }: Props) {
  const handleSSO = () => {
    // Navigasi top-level (window.location.assign) bukan fetch — Keycloak
    // butuh redirect penuh ke browser, bukan XHR.
    const base = joinBaseUrl()
    const target = `${base}/auth/sso/login?next=${encodeURIComponent(next)}`
    window.location.assign(target)
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-background px-2 text-muted-foreground">Atau</span>
        </div>
      </div>
      <Button
        variant="outline"
        type="button"
        className={className ?? "w-full"}
        onClick={handleSSO}
      >
        {label}
      </Button>
    </div>
  )
}
