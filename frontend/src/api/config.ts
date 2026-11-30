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
 *             POST /api/users/profile/student, /api/users/profile/employee
 *  - Portal:  GET /api/portal/apps
 *
 * env (Vite):
 *  - VITE_SINF_AUTH_API_URL     → origin backend, mis. http://75.75.75.50:8001
 *  - VITE_SINF_AUTH_API_PREFIX  → base path, default "/api"
 *
 * Mode multi-env: Vite otomatis load .env.<mode> sesuai --mode (dev/staging/prod).
 */

const envUrl = import.meta.env.VITE_SINF_AUTH_API_URL?.trim()
const envPrefix = import.meta.env.VITE_SINF_AUTH_API_PREFIX?.trim()

// Fallback kalau env lupa di-set: pakai localhost agar developer tidak
// langsung error blank — error jaringan akan muncul di request pertama.
const DEFAULT_ORIGIN =
  envUrl && envUrl.length > 0 ? envUrl.replace(/\/+$/, "") : "http://localhost:8001"

const DEFAULT_PREFIX = envPrefix && envPrefix.length > 0 ? envPrefix : "/api"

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
    },
    portal: {
      apps: "/portal/apps",
    },
    admin: {
      roles: "/admin/roles",
      apps: "/admin/apps",
      appRoles: (appId: string) => `/admin/apps/${appId}/roles`,
      settings: "/admin/settings",
      settingByKey: (key: string) => `/admin/settings/by-key/${encodeURIComponent(key)}`,
      setting: (id: string) => `/admin/settings/${id}`,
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
  },
} as const

export type BackendConfig = typeof BACKEND_CONFIG

/** Gabung origin + prefix jadi baseURL axios. */
export const API_BASE_URL = `${BACKEND_CONFIG.MAIN_API.origin}${BACKEND_CONFIG.MAIN_API.prefix}`
