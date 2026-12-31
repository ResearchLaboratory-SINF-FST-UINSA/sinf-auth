/**
 * @api/endpoints/wol.service
 *
 * Service untuk endpoint WOL (Wake-on-LAN).
 *
 * Skema payload selaras dengan `backend/app/modules/wol/schemas.py`.
 *
 * Scope dipisah tegas:
 *   - USER  : `/wol/devices` (perangkat miliknya + yang di-assign ke dia)
 *              + `/wol/devices/{id}/wake` + `/wol/status`
 *   - ADMIN : `/admin/wol/devices` (semua perangkat, termasuk privat user)
 *              + `/admin/wol/devices/{id}/assignments` + `/admin/wol/settings`
 *
 * Magic packet tidak pernah dikirim dari browser — backend meneruskan
 * permintaan ke service WOL agent yang memegang akses broadcast LAN.
 */

import { api } from "../client"
import { BACKEND_CONFIG } from "../config"

// ======================================================================
// TYPES
// ======================================================================

export interface WolDevice {
  id: number
  name: string
  /** 12 hex digit tanpa separator, huruf besar. */
  mac_address: string
  description: string | null
  ip_address: string | null
  is_active: boolean
  /** ISO-8601, null bila belum pernah di-wake. */
  last_woken_at: string | null
  /** ISO-8601, null bila belum pernah dimatikan. */
  last_shutdown_at: string | null
  created_at: string | null
  /** Pemilik perangkat (user yang mendaftarkannya sendiri). */
  owner_id: string | null
  owner_username: string | null
  /** True bila perangkat ini milik caller. */
  is_owner: boolean
  /** User yang device-nya di-assign. */
  assigned_user_ids: string[]
  /** Platform remote shutdown: windows | linux | proxmox | null. */
  shutdown_type: WolShutdownPlatform | null
  /** Username untuk remote shutdown. */
  shutdown_username: string | null
  /** Target khusus platform (mis. VMID Proxmox). */
  shutdown_target: string | null
  /** True bila password shutdown sudah diisi (password tidak dikirim ke FE). */
  shutdown_password_set: boolean
  /** Batas waktu booting perangkat ini (detik). Default 180 detik. */
  boot_timeout_seconds: number
}

/** Platform yang didukung untuk remote shutdown. */
export type WolShutdownPlatform = "windows" | "linux" | "proxmox"

export interface WolWakeResult {
  device: { id: number; name: string; mac_address: string }
  woken_at: string
  /** Ringkasan hasil pengiriman dari WOL agent. */
  agent: Record<string, unknown>
}

/** Hasil pengecekan apakah mesin benar-benar bangun. */
export interface WolStatus {
  device_id: number
  mac_address: string
  ip_address: string | null
  awake: boolean
  /** Port TCP yang berhasil dijawab. */
  port: number | null
  latency_ms: number | null
  error: string | null
  checked_at: string
}

export interface WolSettings {
  auto_ping_enabled: boolean
  poll_interval_seconds: number
  updated_at: string | null
}

export interface WolSettingsUpdate {
  auto_ping_enabled?: boolean
  poll_interval_seconds?: number
}

/** User SINF — kandidat penerima assignment. */
export interface WolUser {
  user_id: string
  username: string
  full_name: string
  email: string
}

export interface WolDeviceCreatePayload {
  name: string
  mac_address: string
  description?: string | null
  ip_address?: string | null
  /** Batas waktu booting (detik): PC 120-240, server 300-600. */
  boot_timeout_seconds?: number | null
  shutdown_type?: WolShutdownPlatform | null
  shutdown_username?: string | null
  /** Password dikirim sekali saat disimpan; tidak pernah dikembalikan API. */
  shutdown_password?: string | null
  shutdown_target?: string | null
}

export interface WolDeviceUpdatePayload {
  name?: string
  description?: string | null
  ip_address?: string | null
  is_active?: boolean
  boot_timeout_seconds?: number | null
  shutdown_type?: WolShutdownPlatform | null
  shutdown_username?: string | null
  shutdown_password?: string | null
  shutdown_target?: string | null
}

/** Hasil perintah matikan mesin remote. */
export interface WolShutdownResult {
  device: { id: number; name: string }
  platform: WolShutdownPlatform
  result: Record<string, unknown>
}

// ======================================================================
// HELPERS
// ======================================================================

/** Buang semua separator MAC lalu uppercase: "f4-6b:8c" → "F46B8C". */
export function normalizeMac(value: string): string {
  return value.replace(/[^0-9A-Fa-f]/g, "").toUpperCase()
}

/** Tampilkan MAC dalam format umum AA:BB:CC:DD:EE:FF. */
export function formatMac(value: string): string {
  const clean = normalizeMac(value)
  return clean.match(/.{1,2}/g)?.join(":") ?? value
}

/** Validasi MAC sebelum dikirim: 12 hex digit. */
export function isValidMac(value: string): boolean {
  return /^[0-9A-F]{12}$/.test(normalizeMac(value))
}

// ======================================================================
// SERVICE
// ======================================================================

export const wolService = {
  // ----- USER SCOPE ----------------------------------------------------

  /** Perangkat yang boleh dilihat caller (miliknya, assignment, atau bersama). */
  async list(): Promise<WolDevice[]> {
    const { data } = await api.get<WolDevice[]>(BACKEND_CONFIG.paths.wol.list)
    return data
  },

  /** Daftarkan perangkat milik sendiri (privat, admin tetap bisa melihat). */
  async create(payload: WolDeviceCreatePayload): Promise<WolDevice> {
    const { data } = await api.post<WolDevice>(
      BACKEND_CONFIG.paths.wol.list,
      payload,
    )
    return data
  },

  /** Kirim magic packet ke perangkat melalui WOL agent. */
  async wake(id: number): Promise<WolWakeResult> {
    const { data } = await api.post<WolWakeResult>(
      BACKEND_CONFIG.paths.wol.wake(id),
    )
    return data
  },

  /** Cek status satu perangkat. */
  async status(id: number): Promise<WolStatus> {
    const { data } = await api.get<WolStatus>(
      BACKEND_CONFIG.paths.wol.deviceStatus(id),
    )
    return data
  },

  /** Cek status banyak perangkat sekaligus (polling periodik). */
  async statusBatch(ids: number[]): Promise<WolStatus[]> {
    const { data } = await api.get<WolStatus[]>(
      BACKEND_CONFIG.paths.wol.statusBatch,
      { params: { ids: ids.join(",") } },
    )
    return data
  },

  /** Pengaturan auto ping & interval polling. */
  async settings(): Promise<WolSettings> {
    const { data } = await api.get<WolSettings>(BACKEND_CONFIG.paths.wol.settings)
    return data
  },

  // ----- ADMIN SCOPE ----------------------------------------------------

  /** Semua perangkat, termasuk privat milik user. */
  async adminList(): Promise<WolDevice[]> {
    const { data } = await api.get<WolDevice[]>(
      BACKEND_CONFIG.paths.admin.wol.list,
    )
    return data
  },

  async adminCreate(payload: WolDeviceCreatePayload): Promise<WolDevice> {
    const { data } = await api.post<WolDevice>(
      BACKEND_CONFIG.paths.admin.wol.list,
      payload,
    )
    return data
  },

  async adminUpdate(
    id: number,
    payload: WolDeviceUpdatePayload,
  ): Promise<WolDevice> {
    const { data } = await api.put<WolDevice>(
      BACKEND_CONFIG.paths.admin.wol.detail(id),
      payload,
    )
    return data
  },

  async adminRemove(id: number): Promise<void> {
    await api.delete(BACKEND_CONFIG.paths.admin.wol.detail(id))
  },

  /** User yang perangkat ini di-assign ke. */
  async adminAssignments(id: number): Promise<WolUser[]> {
    const { data } = await api.get<WolUser[]>(
      BACKEND_CONFIG.paths.admin.wol.assignments(id),
    )
    return data
  },

  /** Ganti daftar user yang boleh melihat perangkat ini. */
  async adminSetAssignments(id: number, userIds: string[]): Promise<WolUser[]> {
    const { data } = await api.put<WolUser[]>(
      BACKEND_CONFIG.paths.admin.wol.assignments(id),
      { user_ids: userIds },
    )
    return data
  },

  /** Kandidat user untuk assignment. */
  async adminUsers(q = ""): Promise<WolUser[]> {
    const { data } = await api.get<WolUser[]>(
      BACKEND_CONFIG.paths.admin.wol.users,
      { params: { q } },
    )
    return data
  },

  /** Matikan mesin remote sesuai platform & kredensial yang tersimpan. */
  async adminShutdown(id: number): Promise<WolShutdownResult> {
    const { data } = await api.post<WolShutdownResult>(
      BACKEND_CONFIG.paths.admin.wol.shutdown(id),
    )
    return data
  },

  async adminUpdateSettings(payload: WolSettingsUpdate): Promise<WolSettings> {
    const { data } = await api.put<WolSettings>(
      BACKEND_CONFIG.paths.admin.wol.settings,
      payload,
    )
    return data
  },
}
