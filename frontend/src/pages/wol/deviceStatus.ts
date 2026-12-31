/**
 * @pages/wol/deviceStatus
 *
 * Menentukan status tampilan sebuah perangkat WOL dari data probe + riwayat
 * wake/shutdown terakhir. Dipakai bersama oleh halaman user (/wol) dan
 * halaman admin (/admin/wol) supaya perilakunya sama.
 *
 * Aturan:
 *  - ONLINE      : probe TCP berhasil → mesin hidup.
 *  - SHUTDOWN    : probe dilakukan 1–20 detik setelah perintah shutdown →
 *                  "Tidak merespons" (mesin sedang dimatikan, bukan gagal).
 *  - BOOTING     : bangunkan dengan magic packet < 20 detik lalu probe →
 *                  "Sedang booting, tunggu 20 detik lagi".
 *  - BELUM ONLINE: sudah > 20 detik setelah wake dan masih tidak hidup →
 *                  sarankan klik Wake lagi.
 *  - OFFLINE     : kondisi lain → belum merespons.
 */

import type { WolDevice, WolStatus } from "@/api/endpoints/wol.service"

export type WolDeviceTone = "online" | "shutdown" | "booting" | "offline" | "unknown"

export interface WolDeviceStatusView {
  tone: WolDeviceTone
  /** Teks singkat pada badge. */
  label: string
  /** Penjelasan di bawah badge; null kalau tidak perlu. */
  hint: string | null
  /** True kalau sebaiknya pengguna mengeklik "Wake" lagi. */
  suggestWake: boolean
}

/** Rentang "baru saja dimatikan" → belum merespons (ms). */
const SHUTDOWN_WINDOW_MS = 20_000
/** Lama tunggu awal setelah Wake sebelum perlu cek ulang. */
const INITIAL_WAIT_MS = 20_000
/** Batas booting bawaan kalau perangkat belum diisi (ms). */
const DEFAULT_BOOT_TIMEOUT_MS = 180_000

function toTime(value: string | null | undefined): number | null {
  if (!value) return null
  const t = new Date(value).getTime()
  return Number.isNaN(t) ? null : t
}

export function describeDeviceStatus(
  device: WolDevice,
  status: WolStatus | undefined,
  now: number = Date.now(),
): WolDeviceStatusView {
  if (status?.awake) {
    return {
      tone: "online",
      label: "Online",
      hint: status.port ? `Merespons di port ${status.port}` : null,
      suggestWake: false,
    }
  }

  const checkedAt = toTime(status?.checked_at)
  const shutdownAt = toTime(device.last_shutdown_at)
  const wokenAt = toTime(device.last_woken_at)

  // Kalau aksi terakhirnya wake (setelah shutdown), mesin sedang booting.
  const lastActionIsWake = wokenAt !== null && wokenAt >= (shutdownAt ?? 0)

  if (lastActionIsWake && wokenAt !== null) {
    const elapsed = now - wokenAt
    // Batas booting mengikuti perangkat ini (PC 2-4 menit, server 5-10 menit).
    const bootTimeout =
      (device.boot_timeout_seconds ?? DEFAULT_BOOT_TIMEOUT_MS) * 1000
    if (elapsed <= INITIAL_WAIT_MS) {
      return {
        tone: "booting",
        label: "Sedang booting",
        hint: "Komputer sedang menyala. Tunggu 20 detik lagi, lalu cek lagi.",
        suggestWake: false,
      }
    }
    if (elapsed <= bootTimeout) {
      const remaining = Math.round((bootTimeout - elapsed) / 1000)
      return {
        tone: "booting",
        label: "Sedang booting",
        hint: `Masih dalam proses boot — batas ${Math.round(bootTimeout / 1000)} detik, sisa ±${remaining} detik.`,
        suggestWake: false,
      }
    }
    return {
      tone: "offline",
      label: "Belum online",
      hint: `Sudah lewat batas boot ${Math.round(bootTimeout / 1000)} detik sejak Wake. Silakan klik Wake lagi.`,
      suggestWake: true,
    }
  }

  // Baru saja dimatikan (1–20 detik sebelum pengecekan).
  if (
    shutdownAt !== null &&
    checkedAt !== null &&
    checkedAt - shutdownAt >= 0 &&
    checkedAt - shutdownAt <= SHUTDOWN_WINDOW_MS
  ) {
    return {
      tone: "shutdown",
      label: "Tidak merespons",
      hint: "Mesin dimatikan beberapa detik lalu — ini normal, bukan kegagalan.",
      suggestWake: false,
    }
  }

  return {
    tone: "offline",
    label: "Belum merespons",
    hint: "Mesin mungkin belum bangun sepenuhnya.",
    suggestWake: false,
  }
}
