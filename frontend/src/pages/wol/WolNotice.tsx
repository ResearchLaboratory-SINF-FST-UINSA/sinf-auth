/**
 * @pages/wol/WolNotice
 *
 * Banner notifikasi untuk halaman WOL. Memisahkan tiga jenis pesan supaya
 * user bisa langsung membedakan:
 *   - success : aksi berhasil (hijau)
 *   - warning : hasil belum pasti / perlu perhatian (kuning)
 *   - error   : aksi gagal (merah)
 */

import { CircleCheck, Info, TriangleAlert } from "lucide-react"
import { cn } from "@/lib/utils"

export type WolNoticeVariant = "success" | "warning" | "error"

const VARIANTS: Record<
  WolNoticeVariant,
  { className: string; icon: typeof Info; label: string }
> = {
  success: {
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300",
    icon: CircleCheck,
    label: "Berhasil",
  },
  warning: {
    className:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300",
    icon: TriangleAlert,
    label: "Perhatian",
  },
  error: {
    className:
      "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300",
    icon: TriangleAlert,
    label: "Gagal",
  },
}

interface WolNoticeProps {
  variant: WolNoticeVariant
  message: string
  className?: string
}

export function WolNotice({ variant, message, className }: WolNoticeProps) {
  const config = VARIANTS[variant]
  const Icon = config.icon

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2 text-xs",
        config.className,
        className,
      )}
    >
      <Icon className="mt-0.5 size-3.5 shrink-0" />
      <div>
        <span className="font-medium">{config.label}.</span> {message}
      </div>
    </div>
  )
}
