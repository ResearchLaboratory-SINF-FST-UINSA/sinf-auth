/**
 * @components/portal/HealthBadge
 *
 * Badge kecil untuk menampilkan status kesehatan (health check) satu
 * aplikasi portal.
 *
 * Render:
 *   - titik berwarna (hijau / amber / merah / abu-abu)
 *   - teks label status ("Online" / "Gangguan" / "Mati" / "Belum dicek")
 *
 * Warna + label diambil dari `healthStatusMeta()` di `@/lib/appPreferences`
 * supaya konsisten dengan ringkasan health di halaman.
 *
 * Tooltip memakai atribut `title` native — tanpa dependency tooltip baru.
 */

import { cn } from "cn"
import { healthStatusMeta, type HealthStatus } from "@/lib/appPreferences"

export interface HealthBadgeProps {
  /** Status kesehatan aplikasi. */
  status: HealthStatus
  /** Latensi respons dalam milidetik (opsional). */
  latencyMs?: number | null
  /** Pesan tambahan dari backend (opsional). */
  message?: string
  /** Class tambahan untuk penyesuaian tata letak. */
  className?: string
}

export default function HealthBadge({
  status,
  latencyMs,
  message,
  className,
}: HealthBadgeProps) {
  const meta = healthStatusMeta(status)

  const tooltip = `${meta.label}${
    latencyMs != null ? ` · ${latencyMs} ms` : ""
  }${message ? ` — ${message}` : ""}`

  return (
    <span
      title={tooltip}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap align-middle",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-2 w-2 rounded-full shrink-0", meta.dot)}
      />
      <span className={cn("text-[10px] font-medium leading-none", meta.text)}>
        {meta.label}
      </span>
    </span>
  )
}
