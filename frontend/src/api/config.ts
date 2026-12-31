/**
 * @api/config
 *
 * Konfigurasi terpusat untuk endpoint backend.
 *
 * Backend SINF One Gate Auth Node:
 *  - Auth:    POST /api/auth/login, /api/auth/register, /api/auth/password/*,
 *             /api/auth/verify-otp, /api/auth/claim-role
 *  - Users:   GET /api/users/me, GET /api/users/roles,
 *             GET /api/users/pending-approvals, POST /api/users/approve-role,
 *             POST /api/users/profile/student, /api/users/profile/employee,
 *             GET|PUT /api/users/me/app-preferences
 *  - Portal:  GET /api/portal/apps, GET /api/portal/apps/health
 *
 * env (Vite, di-bake saat build):
 *  - VITE_SINF_AUTH_API_URL     → origin backend, mis. http://75.75.75.50:8001
 *  - VITE_SINF_AUTH_API_PREFIX  → base path, default "/api"
 *
 * env runtime (window.__SINF_CONFIG__, dari container nginx):
 *  - apiPrefix / apiOrigin      → menimpa nilai di-bake, supaya prefix API
 *                                  bisa diubah tanpa rebuild image.
 *
 * Mode multi-env: Vite otomatis load .env.<mode> sesuai --mode (dev/staging/prod).
 */

declare global {
  interface Window {
    __SINF_CONFIG__?: {
      apiPrefix?: string
      apiOrigin?: string
    }
  }
}

const runtimeConfig = typeof window !== "undefined" ? window.__SINF_CONFIG__ : undefined

// Nilai runtime hanya dipakai kalau tidak kosong — kalau kosong, prefix
// di-bake yang dipakai (mis. saat development, tanpa nginx).
const runtimeUrl = runtimeConfig?.apiOrigin?.trim()
const runtimePrefix = runtimeConfig?.apiPrefix?.trim()

const envUrl = (runtimeUrl || import.meta.env.VITE_SINF_AUTH_API_URL)?.trim()
const envPrefix = (runtimePrefix || import.meta.env.VITE_SINF_AUTH_API_PREFIX)?.trim()

// Origin:
//   - undefined → variabel tidak ada sama sekali → fallback localhost (dev)
//   - ""       → same-origin: FE dilayani nginx yang mem-proxy /api ke
//                 backend, jadi request cukup path relatif
//   - URL      → origin absolut (FE dan backend di host berbeda)
const DEFAULT_ORIGIN =
  envUrl === undefined
    ? "http://localhost:8001"
    : envUrl.length > 0
      ? envUrl.replace(/\/+$/, "")
      : ""

const DEFAULT_PREFIX = envPrefix && envPrefix.length > 0 ? envPrefix : "/api"

/**
 * Gabung origin + prefix jadi baseURL axios.
 *
 * Prefix dobel dicek di sini: kalau origin sudah berakhiran prefix
 * (mis. origin="/api" + prefix="/api"), hasilnya harus "/api" — bukan
 * "/api/api" yang akan 404 karena backend tidak punya route /api/api/*.
 */
export function buildBaseUrl(origin: string, prefix: string): string {
  const p = prefix.length > 0 ? prefix.replace(/\/+$/, "") : ""
  if (p.length === 0) return origin.length > 0 ? origin : "/"
  if (origin.endsWith(p)) return origin
  return `${origin}${p}`
}

export const API_BASE_URL = buildBaseUrl(DEFAULT_ORIGIN, DEFAULT_PREFIX)

export const BACKEND_CONFIG = {
  MAIN_API: {
    origin: DEFAULT_ORIGIN,
    prefix: DEFAULT_PREFIX,
    timeout: 15_000,
  },
  // Path relatif terhadap prefix. Dipakai service layer agar tidak ada
  // string path yang tersebar di banyak tempat.
  paths: {
    auth: {
      login: "/auth/login",
      logout: "/auth/logout",
      register: "/auth/register",
      forgot: "/auth/password/forgot",
      reset: "/auth/password/reset",
      verifyOtp: "/auth/verify-otp",
      claimRole: "/auth/claim-role",
      resendOtp: "/auth/resend-otp",
    },
    users: {
      me: "/users/me",
      roles: "/users/roles",
      pendingApprovals: "/users/pending-approvals",
      approveRole: "/users/approve-role",
      profileStudent: "/users/profile/student",
      profileEmployee: "/users/profile/employee",
      changePassword: "/users/me/password",
      loginHistory: "/users/login-history",
      myRoleRequests: "/users/role-requests/mine",
      appPreferences: "/users/me/app-preferences",
    },
    portal: {
      apps: "/portal/apps",
      health: "/portal/apps/health",
    },
    admin: {
      roles: "/admin/roles",
      apps: "/admin/apps",
      appRoles: (appId: string) => `/admin/apps/${appId}/roles`,
      settings: "/admin/settings",
      settingByKey: (key: string) => `/admin/settings/by-key/${encodeURIComponent(key)}`,
      setting: (id: string) => `/admin/settings/${id}`,
      gateways: {
        list: "/admin/gateways",
        detail: (id: string) => `/admin/gateways/${id}`,
        resetCredential: (id: string) => `/admin/gateways/${id}/reset-credential`,
        revokeSessions: (id: string) => `/admin/gateways/${id}/revoke-sessions`,
        session: (id: string) => `/admin/gateways/${id}/session`,
        shares: (id: string) => `/admin/gateways/${id}/shares`,
        share: (id: string, shareId: string) =>
          `/admin/gateways/${id}/share/${shareId}`,
        audit: (id: string) => `/admin/gateways/${id}/audit`,
      },
      // WOL — khusus SysAdmin (CRUD perangkat, termasuk yang non-aktif).
      wol: {
        list: "/admin/wol/devices",
        detail: (id: number) => `/admin/wol/devices/${id}`,
        assignments: (id: number) => `/admin/wol/devices/${id}/assignments`,
        shutdown: (id: number) => `/admin/wol/devices/${id}/shutdown`,
        users: "/admin/wol/users",
        settings: "/admin/wol/settings",
      },
    },
    gateways: {
      list: "/gateways",
      detail: (id: string) => `/gateways/${id}`,
      reveal: (id: string) => `/gateways/${id}/reveal`,
      rotate: (id: string) => `/gateways/${id}/rotate-credential`,
      share: (id: string) => `/gateways/${id}/share`,
      unshare: (id: string, shareId: string) => `/gateways/${id}/share/${shareId}`,
      shares: (id: string) => `/gateways/${id}/shares`,
      session: (id: string) => `/gateways/${id}/session`,
      audit: (id: string) => `/gateways/${id}/audit`,
    },
    // WOL — semua user login: melihat device aktif & mengirim magic packet.
    // Modul admin (CRUD) ada di `admin.wol` — dipisah supaya user biasa
    // tidak pernah menyentuh endpoint management.
    wol: {
      list: "/wol/devices",
      wake: (id: number) => `/wol/devices/${id}/wake`,
      deviceStatus: (id: number) => `/wol/devices/${id}/status`,
      statusBatch: "/wol/status",
      settings: "/wol/settings",
    },
    public: {
      settings: "/settings/public",
    },
    management: {
      list: "/users/management/list",
      user: (userId: string) => `/users/management/${userId}`,
      studentProfile: (userId: string) =>
        `/users/management/${userId}/profile/student`,
      employeeProfile: (userId: string) =>
        `/users/management/${userId}/profile/employee`,
    },
    deployments: {
      list: "/deployments",
      meta: "/deployments/meta",
      courseCodes: "/deployments/course-codes",
      repoNamePreview: "/deployments/repo-name-preview",
      detail: (id: string) => `/deployments/${id}`,
      submitStage1: (id: string) => `/deployments/${id}/submit`,
      approve: (id: string) => `/deployments/${id}/approve`,
      reject: (id: string) => `/deployments/${id}/reject`,
      stage2: (id: string) => `/deployments/${id}/stage2`,
      submitStage2: (id: string) => `/deployments/${id}/stage2/submit`,
      env: (id: string) => `/deployments/${id}/env`,
      envKey: (id: string, key: string) =>
        `/deployments/${id}/env/${encodeURIComponent(key)}`,
      envVersions: (id: string) => `/deployments/${id}/env/versions`,
      members: (id: string) => `/deployments/${id}/members`,
      member: (id: string, userId: string) =>
        `/deployments/${id}/members/${userId}`,
      extensions: (id: string) => `/deployments/${id}/extensions`,
      extensionDecision: (id: string) => `/deployments/extensions/${id}/decide`,
      health: (id: string) => `/deployments/${id}/health`,
      audit: (id: string) => `/deployments/${id}/audit`,
      credentials: (id: string) => `/deployments/${id}/credentials`,
      userSearch: "/deployments/users/search",
      approvals: (id: string) => `/deployments/${id}/approvals`,
      adminDeploy: (id: string) => `/admin/deployments/${id}/deploy`,
      adminSuspend: (id: string) => `/admin/deployments/${id}/suspend`,
      adminArchive: (id: string) => `/admin/deployments/${id}/archive`,
      adminDelete: (id: string) => `/admin/deployments/${id}`,
      adminAlwaysActive: (id: string) =>
        `/admin/deployments/${id}/always-active`,
      adminIntegrations: "/admin/deployments/integrations",
      adminPortainerEndpoints: "/admin/deployments/portainer-endpoints",
      adminCourseCodes: "/admin/deployments/course-codes",
      adminCourseCodesImport: "/admin/deployments/course-codes/import",
      adminConfig: "/admin/deployments/config",
      adminProvision: (id: string) => `/admin/deployments/${id}/provision`,
      adminSyncApp: (id: string) => `/admin/deployments/${id}/sync-app`,
    },
  },
} as const

export type BackendConfig = typeof BACKEND_CONFIG
