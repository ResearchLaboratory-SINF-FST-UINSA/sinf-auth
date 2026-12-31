/**
 * @pages/wol/WolStatusBadge
 *
 * Badge status perangkat WOL + penjelasan singkatnya. Dipakai bersama oleh
 * halaman user dan halaman admin supaya wording-nya konsisten.
 *
 * Warna:
 *   - Online       : hijau
 *   - Tidak merespons (baru dimatikan) : kuning
 *   - Sedang booting: biru
 *   - Belum merespons / Belum online   : abu-abu
 */

import { CircleCheck, Loader2, PowerOff, Radio } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { WolDevice, WolStatus } from "@/api/endpoints/wol.service"
import { describeDeviceStatus } from "./deviceStatus"

const TONE_STYLE = {
  online: {
    className: "bg-emerald-600 hover:bg-emerald-600 text-white",
    icon: CircleCheck,
  },
  shutdown: {
    className:
      "bg-amber-500 hover:bg-amber-500 text-white",
    icon: PowerOff,
  },
  booting: {
    className: "bg-sky-600 hover:bg-sky-600 text-white",
    icon: Loader2,
  },
  offline: {
    className: "bg-slate-500 hover:bg-slate-500 text-white",
    icon: Radio,
  },
  unknown: {
    className: "",
    icon: Radio,
  },
} as const

interface WolStatusBadgeProps {
  device: WolDevice
  status?: WolStatus
  /** Tampilkan penjelasan singkat di bawah badge. */
  showHint?: boolean
  className?: string
}

export function WolStatusBadge({
  device,
  status,
  showHint = false,
  className,
}: WolStatusBadgeProps) {
  const view = describeDeviceStatus(device, status)
  const style = TONE_STYLE[view.tone]
  const Icon = style.icon

  return (
    <div className={className}>
      <Badge className={`gap-1 ${style.className}`}>
        <Icon
          className={`size-3 ${view.tone === "booting" ? "animate-spin" : ""}`}
        />
        {view.label}
      </Badge>
      {showHint && view.hint && (
        <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
          {view.hint}
        </p>
      )}
    </div>
  )
}
