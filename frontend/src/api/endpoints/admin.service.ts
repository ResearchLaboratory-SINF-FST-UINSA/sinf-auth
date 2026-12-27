/**
 * @api/endpoints/admin.service
 *
 * Service khusus endpoint admin (CRUD Role & External App).
 * Dipisahkan dari api.service.ts supaya modul-modul reguler (auth,
 * profile, portal) tidak ikut ke-bundle saat user non-admin membuka
 * aplikasi. Backend SINF memproteksi seluruh endpoint /api/admin/...
 * lewat Keycloak Authorization Services (`SINF_Role_SysAdmin`).
 *
 * Skema response di-sinkronkan dengan backend/app/modules/admin/schemas.py
 * dan models.py (Role, ExternalApplication, ApplicationAllowedRole).
 */

import { api } from "../client"
import { BACKEND_CONFIG } from "../config"

// ======================================================================
// TYPES — selaras dengan backend/app/modules/admin/schemas.py
// ======================================================================

export interface Role {
  id: string
  code: string
  name: string
  description?: string | null
  keycloak_group_id?: string | null
  /** Tepat satu role yang berhak menyetujui klaim role ini dari user. */
  approver_role_id?: string | null
  is_self_claimable: boolean
  /** Scope program studi yang dicakup (untuk role KetuaProdi). */
  managed_scope?: string | null
  /** Scope departemen/lab yang dicakup (untuk role KetuaLab). */
  managed_lab?: string | null
  created_at?: number
}

export interface RoleCreatePayload {
  code: string
  name: string
  description?: string | null
  keycloak_group_id?: string | null
  approver_role_id?: string | null
  is_self_claimable?: boolean
  managed_scope?: string | null
  managed_lab?: string | null
}

export interface RoleUpdatePayload {
  name?: string | null
  description?: string | null
  keycloak_group_id?: string | null
  approver_role_id?: string | null
  is_self_claimable?: boolean
  managed_scope?: string | null
  managed_lab?: string | null
}

export interface ExternalApplication {
  id: string
  name: string
  slug: string
  app_url: string
  icon_url?: string | null
  display_order: number
  is_active: boolean
  /** Asal aplikasi: "manual" (didaftarkan admin) atau "deployment". */
  source?: string | null
  /** Proyek App Deployment asal (kalau source = "deployment"). */
  deployment_project_id?: string | null
  /** Koneksi lokal untuk Cloudflare Tunnel. */
  host?: string | null
  port?: number | null
  subdomain?: string | null
  tunnel_status?: string | null
  cloudflare_record_id?: string | null
  /** Metadata tampilan di portal (versi + deskripsi). Opsional. */
  version?: string | null
  short_description?: string | null
  full_description?: string | null
  /** Status manual dari admin: "maintenance" | "info" | null. */
  manual_status?: string | null
  /** Pesan yang ditampilkan bersama status manual. */
  status_message?: string | null
  /** Konfigurasi probe health (lihat backend schemas.py::_HealthFieldsBase). */
  health_enabled: boolean
  health_url: string | null
  health_path: string
  health_timeout_ms: number
  /** Diisi hanya oleh GET /api/admin/apps (pakai selectinload). */
  allowed_roles?: Array<{
    id: string
    role: Role
  }>
}

export interface AppCreatePayload {
  name: string
  slug: string
  app_url: string
  icon_url?: string | null
  host?: string | null
  port?: number | null
  subdomain?: string | null
  display_order?: number
  is_active?: boolean
  version?: string | null
  short_description?: string | null
  full_description?: string | null
  manual_status?: string | null
  status_message?: string | null
  health_enabled?: boolean
  health_url?: string | null
  health_path?: string
  health_timeout_ms?: number
}

export interface AppUpdatePayload {
  name?: string | null
  slug?: string | null
  app_url?: string | null
  icon_url?: string | null
  host?: string | null
  port?: number | null
  subdomain?: string | null
  display_order?: number | null
  is_active?: boolean | null
  version?: string | null
  short_description?: string | null
  full_description?: string | null
  manual_status?: string | null
  status_message?: string | null
  health_enabled?: boolean
  health_url?: string | null
  health_path?: string
  health_timeout_ms?: number
}

export interface AssignRolesToAppPayload {
  role_ids: string[]
}

// ======================================================================
// SETTINGS — konfigurasi live yang dapat diubah dari UI admin.
// Selaras dengan backend/app/modules/admin/schemas.py:SettingOut.
// ======================================================================

export type SettingType = "string" | "number" | "boolean" | "json"

export interface Setting {
  id: string
  key: string
  /** Backend mask "••••••••" untuk field `is_secret=true`. */
  value: string | null
  is_secret: boolean
  type: SettingType
  group: string
  description?: string | null
  created_at: number
  updated_at: number
}

export interface SettingCreatePayload {
  key: string
  value: string | null
  is_secret?: boolean
  type: SettingType
  group: string
  description?: string | null
}

export interface SettingUpdatePayload {
  value?: string | null
  type?: SettingType
  group?: string
  description?: string | null
  is_secret?: boolean | null
}

// ======================================================================
// SERVICE
// ======================================================================

export const adminService = {
  // ----- Roles ---------------------------------------------------------

  listRoles: async (): Promise<Role[]> => {
    const { data } = await api.get<Role[]>(BACKEND_CONFIG.paths.admin.roles)
    return data
  },

  createRole: async (payload: RoleCreatePayload): Promise<Role> => {
    const { data } = await api.post<Role>(BACKEND_CONFIG.paths.admin.roles, payload)
    return data
  },

  updateRole: async (id: string, payload: RoleUpdatePayload): Promise<Role> => {
    const { data } = await api.put<Role>(
      `${BACKEND_CONFIG.paths.admin.roles}/${id}`,
      payload,
    )
    return data
  },

  deleteRole: async (id: string): Promise<void> => {
    await api.delete(`${BACKEND_CONFIG.paths.admin.roles}/${id}`)
  },

  // ----- External Apps -------------------------------------------------

  listApps: async (): Promise<ExternalApplication[]> => {
    const { data } = await api.get<ExternalApplication[]>(BACKEND_CONFIG.paths.admin.apps)
    return data
  },

  createApp: async (payload: AppCreatePayload): Promise<ExternalApplication> => {
    const { data } = await api.post<ExternalApplication>(BACKEND_CONFIG.paths.admin.apps, payload)
    return data
  },

  updateApp: async (id: string, payload: AppUpdatePayload): Promise<ExternalApplication> => {
    const { data } = await api.put<ExternalApplication>(
      `${BACKEND_CONFIG.paths.admin.apps}/${id}`,
      payload,
    )
    return data
  },

  deleteApp: async (id: string): Promise<void> => {
    await api.delete(`${BACKEND_CONFIG.paths.admin.apps}/${id}`)
  },

  /** Sinkronkan daftar role yang boleh mengakses app (replace total). */
  assignRolesToApp: async (
    appId: string,
    payload: AssignRolesToAppPayload,
  ): Promise<{ message: string }> => {
    const { data } = await api.put<{ message: string }>(
      BACKEND_CONFIG.paths.admin.appRoles(appId),
      payload,
    )
    return data
  },

  // ----- Settings (live config) ------------------------------------------

  listSettings: async (): Promise<Setting[]> => {
    const { data } = await api.get<Setting[]>(BACKEND_CONFIG.paths.admin.settings)
    return data
  },

  createSetting: async (payload: SettingCreatePayload): Promise<Setting> => {
    const { data } = await api.post<Setting>(BACKEND_CONFIG.paths.admin.settings, payload)
    return data
  },

  updateSetting: async (id: string, payload: SettingUpdatePayload): Promise<Setting> => {
    const { data } = await api.put<Setting>(
      BACKEND_CONFIG.paths.admin.setting(id),
      payload,
    )
    return data
  },

  /** Upsert by key — handy untuk form bulk save. */
  upsertSettingByKey: async (key: string, payload: SettingUpdatePayload): Promise<Setting> => {
    const { data } = await api.put<Setting>(
      BACKEND_CONFIG.paths.admin.settingByKey(key),
      payload,
    )
    return data
  },

  deleteSetting: async (id: string): Promise<void> => {
    await api.delete(BACKEND_CONFIG.paths.admin.setting(id))
  },

  /** Endpoint publik — non-secret only, untuk FE bootstrap. */
  getPublicSettings: async (keys?: string[]): Promise<Record<string, string | null>> => {
    const { data } = await api.get<Record<string, string | null>>(
      BACKEND_CONFIG.paths.public.settings,
      {
        params: keys ? { keys: keys.join(",") } : undefined,
        timeout: 4000,
      }
    )
    return data
  },
}
