/**
 * @api/endpoints/gateway.service
 *
 * Service untuk endpoint Remote Gateway.
 *
 * Skema payload selaras dengan
 * `backend/app/modules/gateways/schemas.py`.
 *
 * Catatan penting soal kredensial:
 *   - `credential_secret` TIDAK pernah ada di `Gateway`. Response hanya
 *     memberi tahu `has_credential` (boolean).
 *   - Secret plaintext hanya datang dari `revealCredential()` (owner saja)
 *     dan `generated_credential` saat create (sekali saja).
 *   - Admin tidak punya endpoint reveal sama sekali di backend.
 */

import { api } from "../client"
import { BACKEND_CONFIG } from "../config"

// ======================================================================
// TYPES
// ======================================================================

/** Tipe gateway = 7 kategori koneksi (ikut submenu sidebar). */
export type GatewayType =
  | "ssh"
  | "rdp"
  | "db"
  | "compute"
  | "containers"
  | "storage"
  | "tunnel"

export const GATEWAY_TYPES: GatewayType[] = [
  "ssh",
  "rdp",
  "db",
  "compute",
  "containers",
  "storage",
  "tunnel",
]

export const GATEWAY_TYPE_LABELS: Record<GatewayType, string> = {
  ssh: "SSH Gateway",
  rdp: "RDP / VNC Desktop",
  db: "Remote DB (SQL)",
  compute: "Jupyter & Web IDE",
  containers: "Container & Logs",
  storage: "Object Storage",
  tunnel: "Webhook Tunnel",
}

export type CredentialType = "password" | "private_key" | "token" | "none"

export const CREDENTIAL_TYPE_LABELS: Record<CredentialType, string> = {
  password: "Password",
  private_key: "Private Key",
  token: "Token",
  none: "Tanpa Kredensial",
}

export interface GatewayOwner {
  id: string
  username: string
  full_name: string
  email: string
}

export interface Gateway {
  id: string
  name: string
  gateway_type: GatewayType
  subtype: string | null
  description: string | null
  host: string
  port: number | null
  login_username: string | null
  credential_type: CredentialType | null
  /** True bila ada secret tersimpan — isinya tidak pernah dikirim. */
  has_credential: boolean
  credential_version: number
  credential_updated_at: number | null
  /** Terisi bila admin mereset kredensial → owner perlu ambil secret baru. */
  credential_reset_at: number | null
  connection_uri: string | null
  meta: Record<string, unknown> | null
  status: string
  is_active: boolean
  created_at: number
  updated_at: number
  owner_id: string
  owner: GatewayOwner | null
  /** True bila caller adalah pemilik record. */
  is_owner: boolean
  /** Permission share milik caller (null bila bukan shared). */
  shared_permission: string | null
}

export interface GatewayCreated extends Gateway {
  /** Secret yang di-generate server — hanya dikembalikan sekali saat create. */
  generated_credential: string | null
}

export interface GatewayShare {
  id: string
  gateway_id: string
  permission: string
  created_at: number
  shared_with: GatewayOwner
}

export interface GatewayAuditLog {
  id: string
  gateway_id: string | null
  actor_id: string | null
  action: string
  detail: string | null
  created_at: number
}

export interface GatewaySession {
  gateway_id: string
  token: string
  expires_at: number
  session_url: string | null
}

export interface GatewayCredential {
  id: string
  credential_type: CredentialType | null
  secret: string
  revealed_at: number
}

export interface GatewayResetResult {
  id: string
  credential_version: number
  credential_updated_at: number | null
  credential_reset_at: number | null
  message: string
}

// ======================================================================
// PAYLOADS
// ======================================================================

export interface GatewayCreatePayload {
  name: string
  gateway_type: GatewayType
  subtype?: string | null
  description?: string | null
  host: string
  port?: number | null
  login_username?: string | null
  credential_type?: CredentialType | null
  credential_secret?: string | null
  connection_uri?: string | null
  meta?: Record<string, unknown> | null
}

export interface GatewayUpdatePayload {
  name?: string
  subtype?: string | null
  description?: string | null
  host?: string
  port?: number | null
  login_username?: string | null
  credential_type?: CredentialType | null
  credential_secret?: string | null
  connection_uri?: string | null
  meta?: Record<string, unknown> | null
  status?: string
  is_active?: boolean
}

export interface GatewayListParams {
  scope?: "mine" | "shared"
  type?: GatewayType
}

export interface AdminGatewayListParams {
  type?: GatewayType
  owner?: string
  q?: string
}

// ======================================================================
// SERVICE
// ======================================================================

export const gatewayService = {
  // ----- USER SCOPE ----------------------------------------------------

  async list(params: GatewayListParams = {}): Promise<Gateway[]> {
    const { data } = await api.get<Gateway[]>(BACKEND_CONFIG.paths.gateways.list, {
      params: {
        scope: params.scope ?? "mine",
        ...(params.type ? { gateway_type: params.type } : {}),
      },
    })
    return data
  },

  async get(id: string): Promise<Gateway> {
    const { data } = await api.get<Gateway>(
      BACKEND_CONFIG.paths.gateways.detail(id),
    )
    return data
  },

  async create(payload: GatewayCreatePayload): Promise<GatewayCreated> {
    const { data } = await api.post<GatewayCreated>(
      BACKEND_CONFIG.paths.gateways.list,
      payload,
    )
    return data
  },

  async update(id: string, payload: GatewayUpdatePayload): Promise<Gateway> {
    const { data } = await api.put<Gateway>(
      BACKEND_CONFIG.paths.gateways.detail(id),
      payload,
    )
    return data
  },

  async remove(id: string): Promise<void> {
    await api.delete(BACKEND_CONFIG.paths.gateways.detail(id))
  },

  /** Secret plaintext — HANYA untuk owner. */
  async revealCredential(id: string): Promise<GatewayCredential> {
    const { data } = await api.post<GatewayCredential>(
      BACKEND_CONFIG.paths.gateways.reveal(id),
    )
    return data
  },

  /** Ganti secret dengan nilai acak baru (owner). */
  async rotateCredential(id: string): Promise<Gateway> {
    const { data } = await api.post<Gateway>(
      BACKEND_CONFIG.paths.gateways.rotate(id),
    )
    return data
  },

  async listShares(id: string): Promise<GatewayShare[]> {
    const { data } = await api.get<GatewayShare[]>(
      BACKEND_CONFIG.paths.gateways.shares(id),
    )
    return data
  },

  async share(id: string, username: string): Promise<GatewayShare> {
    const { data } = await api.post<GatewayShare>(
      BACKEND_CONFIG.paths.gateways.share(id),
      { username, permission: "use" },
    )
    return data
  },

  async unshare(id: string, shareId: string): Promise<void> {
    await api.delete(BACKEND_CONFIG.paths.gateways.unshare(id, shareId))
  },

  async listAudit(id: string): Promise<GatewayAuditLog[]> {
    const { data } = await api.get<GatewayAuditLog[]>(
      BACKEND_CONFIG.paths.gateways.audit(id),
    )
    return data
  },

  /** Terbitkan token sesi broker (owner + penerima share). */
  async createSession(id: string): Promise<GatewaySession> {
    const { data } = await api.post<GatewaySession>(
      BACKEND_CONFIG.paths.gateways.session(id),
    )
    return data
  },

  // ----- ADMIN SCOPE ----------------------------------------------------

  async adminList(params: AdminGatewayListParams = {}): Promise<Gateway[]> {
    const { data } = await api.get<Gateway[]>(
      BACKEND_CONFIG.paths.admin.gateways.list,
      {
        params: {
          ...(params.type ? { gateway_type: params.type } : {}),
          ...(params.owner ? { owner: params.owner } : {}),
          ...(params.q ? { q: params.q } : {}),
        },
      },
    )
    return data
  },

  async adminGet(id: string): Promise<Gateway> {
    const { data } = await api.get<Gateway>(
      BACKEND_CONFIG.paths.admin.gateways.detail(id),
    )
    return data
  },

  /** Reset kredensial gateway milik user lain. Secret baru TIDAK dikembalikan. */
  async adminResetCredential(id: string): Promise<GatewayResetResult> {
    const { data } = await api.post<GatewayResetResult>(
      BACKEND_CONFIG.paths.admin.gateways.resetCredential(id),
    )
    return data
  },

  async adminRevokeSessions(id: string): Promise<GatewayResetResult> {
    const { data } = await api.post<GatewayResetResult>(
      BACKEND_CONFIG.paths.admin.gateways.revokeSessions(id),
    )
    return data
  },

  async adminListShares(id: string): Promise<GatewayShare[]> {
    const { data } = await api.get<GatewayShare[]>(
      BACKEND_CONFIG.paths.admin.gateways.shares(id),
    )
    return data
  },

  async adminUnshare(id: string, shareId: string): Promise<void> {
    await api.delete(BACKEND_CONFIG.paths.admin.gateways.share(id, shareId))
  },

  /** Admin boleh membuka sesi tanpa mengetahui kredensial. */
  async adminCreateSession(id: string): Promise<GatewaySession> {
    const { data } = await api.post<GatewaySession>(
      BACKEND_CONFIG.paths.admin.gateways.session(id),
    )
    return data
  },
}
