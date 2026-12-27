/**
 * @api/endpoints/api.service
 *
 * Lapisan tipis di atas axios. Setiap method:
 *  - Terima parameter primitif (bukan objek Request) → easier to mock.
 *  - Kembalikan data yang sudah dinormalisasi untuk FE (mis. login
 *    membungkus token + profile jadi `{ user, tokens }`).
 *  - Lempar AxiosError apa adanya agar caller bisa baca response.data.
 *
 * Backend response shapes (referensi: backend/app/modules/*):
 *   POST /api/auth/login → { access_token, expires_in, refresh_expires_in,
 *                             refresh_token, token_type, ... }
 *   POST /api/auth/register → { message, user_id }
 *   POST /api/auth/password/forgot → { message }
 *   POST /api/auth/password/reset → { message }
 *   POST /api/auth/verify-otp → { message, assigned_role }
 *   POST /api/auth/claim-role → { ... }
 *   GET /api/users/me → UserProfileResponse (id, keycloak_id, username,
 *                         email, full_name, phone, status, is_email_verified)
 *   GET /api/users/roles → [RoleResponse]
 *   GET /api/users/pending-approvals → [RoleRequest]
 *   POST /api/users/approve-role → { ... }
 *   POST /api/users/profile/student → { message }
 *   POST /api/users/profile/employee → { message }
 *   GET /api/portal/apps → [{ id, name, slug, app_url, icon_url, display_order,
 *                            version, short_description, full_description }]
 *   GET /api/portal/apps/health → { checked_at, results: [{ app_id, status,
 *                            latency_ms, http_status, message, target, checked_at }] }
 *   GET /health → { status, database, keycloak }
 *
 * Catatan:
 *  - Backend tidak menyediakan endpoint POST /users/me/password (ganti
 *    password). Sementara FE panggil lewat alur `password/reset` OTP.
 *  - Refresh token: backend BELUM punya endpoint refresh eksplisit.
 *    Sementara dipertahankan agar siap saat backend menambahkannya.
 *  - Health check aplikasi dijalankan background monitor di backend
 *    (tiap `alert.interval_minutes` menit, default 5) dan disimpan di
 *    tabel `app_health_states`. Endpoint health hanya MEMBACA DB —
 *    membuka portal tidak memicu probe.
 */

import { AxiosError } from "axios"
import { api, resetSessionExpiredFlag, resetExplicitLogout } from "../client"
import { authApi } from "../authClient"
import { BACKEND_CONFIG } from "../config"
import { AUTH_COOKIE, readCookie, writeCookie } from "@/lib/cookies"
import type { AppPreferences, HealthStatus } from "@/lib/appPreferences"
import { authBroadcaster } from "@/stores/authBroadcaster"

// ======================================================================
// TYPES — diselaraskan dengan backend/app/modules/*/schemas.py
// ======================================================================

export interface AuthUser {
  id: string
  keycloak_id: string
  username: string
  email: string
  full_name: string
  phone?: string | null
  status: string
  is_email_verified: boolean
  /** Sintetis (default "Internal"). Backend belum mengembalikan field ini. */
  user_type: string
  /** Epoch detik. Sintetis (fallback Date.now()/1000) sampai backend mengirimnya. */
  created_at: number
  updated_at: number
}

/** Backend Keycloak token response shape. */
interface KeycloakTokenResponse {
  access_token: string
  expires_in: number
  refresh_expires_in: number
  refresh_token: string
  token_type: string
  "not-before-policy"?: number
  session_state?: string
  scope?: string
}

export interface LoginPayload {
  identifier: string
  password: string
}

export interface LoginResult {
  user: AuthUser
  tokens: KeycloakTokenResponse
}

export interface RegisterPayload {
  username: string
  email: string
  password: string
  full_name: string
  phone?: string
}

export interface ForgotPasswordPayload {
  email: string
}

export interface ResetPasswordPayload {
  email: string
  otp_code: string
  new_password: string
}

export interface VerifyOtpPayload {
  email: string
  otp_code: string
}

export interface ResendOtpPayload {
  email: string
  /** "register" = aktivasi akun; "reset" = reset password. */
  purpose: "register" | "reset"
}

export interface LogoutPayload {
  /** Refresh token untuk BE invalidate di Keycloak (back-channel). */
  refresh_token?: string | null
  /** Path FE tujuan setelah logout selesai (default /login). */
  next?: string
}

export interface LogoutResult {
  status: "ok"
  /** URL Keycloak end-session; FE navigate ke URL ini untuk terminate SSO. */
  keycloak_end_session_url: string
  /** Path FE tujuan setelah /sso/logout-callback. */
  next: string
}

export interface AvailabilityCheckResult {
  available: boolean
  /** "free" = tidak terdaftar; "taken" = sudah ada di DB; "invalid" = format salah. */
  reason: "free" | "taken" | "invalid"
  message: string
}

export interface StudentProfilePayload {
  nim: string
  study_program?: string
  batch_year: number
}

export interface EmployeeProfilePayload {
  nip?: string
  nidn?: string
  type: string
  department?: string
}

export interface ClaimRolePayload {
  role_id: string
  reason?: string
  supporting_doc_url?: string
}

export interface ApproveRolePayload {
  request_id: string
  status: "approved" | "rejected"
  rejection_note?: string
}

// ======================================================================
// PAGE QUERY (untuk useUsers/pagination; backend belum expose endpoint
// list user sehingga hook di-nonaktifkan sampai tersedia.)
// ======================================================================

export interface PageQuery {
  page?: number
  page_size?: number
  q?: string
}

export interface User {
  id: string
  username: string
  email: string
  full_name: string
  first_name?: string | null
  last_name?: string | null
  gender?: string | null
  birth_date?: string | null
  phone?: string | null
  address?: string | null
  year_enrolled?: number | null
  avatar_url?: string | null
  institution?: string | null
  institution_id?: string | null
  status_id?: string | null
  status_code?: string | null
  status_name?: string | null
}

export interface UserRole {
  id: string
  code: string
  name: string
  description?: string | null
}

/** Bentuk respons dari GET /api/users/login-history (lihat users/repository.py:add_login_history / get_login_history). */
export interface LoginHistoryRow {
  login_at: number
  ip_address: string | null
  device: string | null
}

/** Bentuk respons dari GET /api/users/pending-approvals (lihat users/repository.py). */
export interface RoleRequestRow {
  id: string
  user_id: string
  role_id: string
  status: "pending" | "approved" | "rejected" | string
  supporting_doc_url?: string | null
  reason?: string | null
  reviewed_by?: string | null
  reviewed_at?: number | null
  rejection_note?: string | null
  created_at: number
  /** Beberapa handler backend join Role; field ini opsional. */
  role_name?: string | null
  role_code?: string | null
  /** ID approver_role dari Role.approver_role_id (string UUID), null jika tanpa approver. */
  role_approver_role_id?: string | null
  /** Info user pengaju (di-join backend sejak 2026-09). Opsional untuk backward compat. */
  user_username?: string | null
  user_full_name?: string | null
  user_email?: string | null
  /** Info reviewer/approver — hanya ada di endpoint processed-approvals
   *  (lihat repository.get_processed_role_requests). Null jika reviewer
   *  sudah dihapus dari DB. */
  reviewer_username?: string | null
  reviewer_full_name?: string | null
}

// ======================================================================
// PORTAL — HEALTH APLIKASI & PREFERENSI USER
// ======================================================================

/**
 * Status kesehatan satu aplikasi.
 *
 * Bentuk FE: camelCase tunggal. Backend mengirim snake_case
 * (`app_id`, `latency_ms`, ...); pemetaannya dilakukan di
 * `mapPortalAppHealth()` (layer API), jadi komponen FE hanya pernah
 * melihat nama field camelCase.
 */
export interface PortalAppHealth {
  /** Id aplikasi. */
  appId: string
  status: HealthStatus
  latencyMs: number | null
  httpStatus: number | null
  message: string
  target: string
  checkedAt: number
}

/** Envelope respons `GET /api/portal/apps/health`. */
export interface PortalHealthResponse {
  checkedAt: number
  results: PortalAppHealth[]
}

/** Bentuk mentah (snake_case) dari backend. */
interface RawPortalAppHealth {
  app_id?: string | null
  status?: string | null
  latency_ms?: number | null
  http_status?: number | null
  message?: string | null
  target?: string | null
  checked_at?: number | null
}

interface RawPortalHealthResponse {
  checked_at?: number | null
  results?: RawPortalAppHealth[] | null
}

/** Bentuk mentah (snake_case) preferensi dari backend. */
interface RawAppPreferences {
  categories?: unknown
  app_categories?: unknown
  favorites?: unknown
  sort_mode?: unknown
  view_mode?: unknown
}

function toHealthStatus(value: string | null | undefined): HealthStatus {
  if (
    value === "up" ||
    value === "degraded" ||
    value === "down" ||
    value === "maintenance"
  ) {
    return value
  }
  return "unknown"
}

/** Mapping raw backend (snake_case) → bentuk FE (camelCase). */
function mapPortalAppHealth(raw: RawPortalAppHealth): PortalAppHealth {
  const appId = raw.app_id ?? ""
  const latencyMs = raw.latency_ms ?? null
  const httpStatus = raw.http_status ?? null
  const checkedAt = raw.checked_at ?? 0
  return {
    appId,
    status: toHealthStatus(raw.status),
    latencyMs,
    httpStatus,
    message: raw.message ?? "",
    target: raw.target ?? "",
    checkedAt,
  }
}

/** Mapping raw backend (snake_case) → `AppPreferences` (camelCase). */
function mapAppPreferences(raw: RawAppPreferences): AppPreferences {
  const categories = Array.isArray(raw.categories)
    ? (raw.categories as AppPreferences["categories"])
    : []
  const appCategories =
    raw.app_categories && typeof raw.app_categories === "object"
      ? (raw.app_categories as Record<string, string>)
      : {}
  const favorites = Array.isArray(raw.favorites)
    ? (raw.favorites as string[])
    : []
  const sortMode =
    raw.sort_mode === "name-asc" || raw.sort_mode === "favorites"
      ? raw.sort_mode
      : "default"
  const viewMode = raw.view_mode === "list" ? "list" : "grid"

  return { categories, appCategories, favorites, sortMode, viewMode }
}

// ======================================================================
// HELPERS
// ======================================================================

function buildUrl(group: keyof typeof BACKEND_CONFIG.paths, key: string): string {
  // BACKEND_CONFIG.paths adalah nested object; kita hanya perlu prefix
  // (sesuai konvensi). Pemanggil tetap eksplisit soal path.
  void group
  void key
  // Placeholder — tidak dipakai karena endpoint langsung ditulis manual
  // (lihat method-method di bawah).
  return ""
}

function normalizeAuthUser(profile: AuthUser): AuthUser {
  // Backend tidak mengembalikan created_at/updated_at/user_type; FE butuh.
  // Sediakan default yang masuk akal agar UI tidak crash. Nilai asli
  // akan ditimpa saat endpoint /me diperluas.
  return {
    ...profile,
    user_type: profile.user_type ?? "Internal",
    // Pakai Date.now()/1000 sebagai fallback epoch detik agar UI tidak NaN.
    created_at: profile.created_at ?? Math.floor(Date.now() / 1000),
    updated_at: profile.updated_at ?? Math.floor(Date.now() / 1000),
  }
}

function persistTokens(tokens: KeycloakTokenResponse): void {
  writeCookie(AUTH_COOKIE.accessToken, tokens.access_token, {
    maxAgeSec: tokens.expires_in ?? 900,
  })
  if (tokens.refresh_token) {
    writeCookie(AUTH_COOKIE.refreshToken, tokens.refresh_token, {
      maxAgeSec: tokens.refresh_expires_in ?? 7 * 24 * 60 * 60,
    })
  }
}

// ======================================================================
// SERVICE
// ======================================================================

export const apiService = {
  paths: BACKEND_CONFIG.paths,
  buildUrl,

  // ----- AVAILABILITY (publik, untuk validasi real-time di form) -----

  /**
   * Cek ketersediaan email. Backend: GET /api/auth/check-email?email=...
   * Response: { available: boolean, reason: 'free'|'taken'|'invalid', message: string }
   */
  async checkEmail(email: string): Promise<AvailabilityCheckResult> {
    const { data } = await authApi.get<AvailabilityCheckResult>("/auth/check-email", {
      params: { email },
      timeout: 4000,
    })
    return data
  },

  /**
   * Cek ketersediaan username. Backend: GET /api/auth/check-username?username=...
   */
  async checkUsername(username: string): Promise<AvailabilityCheckResult> {
    const { data } = await authApi.get<AvailabilityCheckResult>("/auth/check-username", {
      params: { username },
      timeout: 4000,
    })
    return data
  },

  // ----- AUTH ----------------------------------------------------------

  /**
   * Login via identifier (username/email) + password.
   * Backend SINF: POST /api/auth/login → Keycloak tokens.
   * Setelah dapat token, FE panggil /api/users/me untuk profile.
   */
  async login(payload: LoginPayload): Promise<LoginResult> {
    // CATATAN: Terkadang library axios membungkus respon, pastikan 'tokens' benar-benar objek
    const response = await authApi.post<KeycloakTokenResponse>(
      BACKEND_CONFIG.paths.auth.login,
      {
        username: payload.identifier,
        password: payload.password,
      },
    )
    
    // Pastikan Anda mengambil dari response.data
    const tokens = response.data; 

    persistTokens(tokens); // Jika tokens *undefined*, writeCookie tidak akan error tapi cookie tetap kosong

    resetSessionExpiredFlag()
    resetExplicitLogout()
    const profile = await this.getMe()
    authBroadcaster.publish({ 
      type: "login", 
      userId: profile.id, 
      ts: Date.now() 
    })
    
   
    return { user: profile, tokens }
  },

  async register(payload: RegisterPayload): Promise<{ message: string }> {
    const { data } = await authApi.post<{ message: string; user_id: string }>(
      BACKEND_CONFIG.paths.auth.register,
      payload,
    )
    return { message: data.message }
  },

  async logout(payload: LogoutPayload = {}): Promise<LogoutResult> {
    /**
     * Logout lokal + Keycloak SSO.
     *
     * Alur:
     *   1. POST /auth/logout — BE invalidate refresh_token (back-channel) dan
     *      membangun URL Keycloak end-session (front-channel).
     *   2. Caller (useLogout hook) navigate `keycloak_end_session_url` —
     *      Keycloak terminate sesi SSO lalu redirect balik ke FE.
     *
     * Kalau `refresh_token` ada di cookie, kirim supaya BE bisa invalidate.
     * Kalau tidak ada (mis. cookie sudah kadaluarsa), back-channel di-skip
     * dan FE tetap lanjut ke front-channel.
     */
    const refreshToken = payload.refresh_token ?? readCookie(AUTH_COOKIE.refreshToken)
    const { data } = await authApi.post<LogoutResult>(
      BACKEND_CONFIG.paths.auth.logout,
      {
        refresh_token: refreshToken || null,
        next: payload.next || "/login",
      },
    )
    
    // 2. Beritahu tab lain bahwa sesi telah diakhiri
    authBroadcaster.publish({ 
      type: "logout", 
      ts: Date.now() 
    })
    
    return data
  },

  /**
   * Refresh access token. Backend belum expose endpoint refresh terpisah;
   * implementasinya adalah guard agar kode FE siap saat backend
   * menambahkannya (lihat client.ts:doRefresh). Untuk sekarang return null
   * agar caller tidak crash.
   */
  async refresh(_refreshToken: string): Promise<KeycloakTokenResponse | null> {
    try {
      const { data } = await authApi.post<KeycloakTokenResponse>(
        "/auth/refresh",
        { refresh_token: _refreshToken },
      )
      persistTokens(data)
      return data
    } catch (err) {
      if (err instanceof AxiosError && err.response?.status === 404) {
        // Endpoint belum ada di backend → anggap sebagai "tidak refresh-able".
        return null
      }
      throw err
    }
  },

  async forgotPassword(payload: ForgotPasswordPayload): Promise<{ message: string }> {
    const { data } = await authApi.post<{ message: string }>(
      BACKEND_CONFIG.paths.auth.forgot,
      payload,
    )
    return data
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<{ message: string }> {
    const { data } = await authApi.post<{ message: string }>(
      BACKEND_CONFIG.paths.auth.reset,
      payload,
    )
    return data
  },

  async verifyOtp(payload: VerifyOtpPayload): Promise<{ message: string; assigned_role?: string }> {
    const { data } = await authApi.post<{ message: string; assigned_role?: string }>(
      BACKEND_CONFIG.paths.auth.verifyOtp,
      payload,
    )
    return data
  },

  /**
   * Verifikasi via magic link — user klik tautan dari email dan FE
   * otomatis submit token. Backend BELUM punya endpoint khusus (lihat
   * catatan "magic link" di folder docs/). Untuk sekarang kita pakai
   * endpoint verify-otp yang sama dengan `otp_code` = token link. Jika
   * backend nanti menyediakan endpoint eksplisit (mis.
   * POST /api/auth/verify-link), cukup ganti path di sini.
   */
  async verifyLink(payload: { email: string; token: string }): Promise<{ message: string; assigned_role?: string }> {
    const { data } = await authApi.post<{ message: string; assigned_role?: string }>(
      BACKEND_CONFIG.paths.auth.verifyOtp,
      { email: payload.email, otp_code: payload.token },
    )
    return data
  },

  /**
   * Minta backend kirim ulang magic link / OTP ke email.
   * Backend: POST /api/auth/resend-otp { email, purpose: "register" | "reset" }.
   * Untuk registrasi (aktivasi akun) dan reset password keduanya pakai
   * endpoint yang sama; `purpose` membedakan.
   */
  async resendOtp(payload: ResendOtpPayload): Promise<{ message: string }> {
    const { data } = await authApi.post<{ message: string }>(
      BACKEND_CONFIG.paths.auth.resendOtp,
      payload,
    )
    return data
  },

  async claimRole(payload: ClaimRolePayload): Promise<unknown> {
    const { data } = await api.post(BACKEND_CONFIG.paths.auth.claimRole, payload)
    return data
  },

  // ----- USERS ---------------------------------------------------------

  async getMe(): Promise<AuthUser> {
    const { data } = await api.get<AuthUser>(BACKEND_CONFIG.paths.users.me, {
      timeout: 1500
    })
    return normalizeAuthUser(data)
  },

  async getRoles(): Promise<UserRole[]> {
    const { data } = await api.get<UserRole[]>(BACKEND_CONFIG.paths.users.roles)
    return data
  },

  async getPendingApprovals(): Promise<RoleRequestRow[]> {
    const { data } = await api.get<RoleRequestRow[]>(BACKEND_CONFIG.paths.users.pendingApprovals)
    return data
  },

  async getMyRoleRequests(): Promise<RoleRequestRow[]> {
    const { data } = await api.get<RoleRequestRow[]>(
      BACKEND_CONFIG.paths.users.myRoleRequests,
    )
    return data
  },

  async getLoginHistory(limit = 10): Promise<LoginHistoryRow[]> {
    const { data } = await api.get<LoginHistoryRow[]>(
      BACKEND_CONFIG.paths.users.loginHistory,
      { params: { limit } },
    )
    return data
  },

  async getProcessedApprovals(): Promise<RoleRequestRow[]> {
    const { data } = await api.get<RoleRequestRow[]>("/users/processed-approvals")
    return data
  },

  async approveRole(payload: ApproveRolePayload): Promise<unknown> {
    const { data } = await api.post(BACKEND_CONFIG.paths.users.approveRole, payload)
    return data
  },

  async saveStudentProfile(payload: StudentProfilePayload): Promise<{ message: string }> {
    const { data } = await api.post<{ message: string }>(
      BACKEND_CONFIG.paths.users.profileStudent,
      payload,
    )
    return data
  },

  async saveEmployeeProfile(payload: EmployeeProfilePayload): Promise<{ message: string }> {
    const { data } = await api.post<{ message: string }>(
      BACKEND_CONFIG.paths.users.profileEmployee,
      payload,
    )
    return data
  },

  /**
   * Backend SINF belum punya endpoint ganti-password. FE pakai alur
   * password/reset OTP. Method ini sementara melempar error eksplisit
   * agar caller (useChangePassword) tahu opsi ini belum tersedia.
   *
   * Untuk mengaktifkannya nanti: tambahkan endpoint
   * POST /api/users/me/password di backend dan hapus throw ini.
   */
  async changePassword(_oldPassword: string, _newPassword: string): Promise<{ message: string }> {
    throw new Error(
      "Endpoint ganti password belum tersedia di backend. Gunakan Reset Password untuk sementara.",
    )
  },

  // ----- PORTAL --------------------------------------------------------

  /**
   * Daftar aplikasi yang boleh diakses user.
   *
   * Field metadata (versi, deskripsi singkat/lengkap) masih opsional —
   * backend belum tentu mengirimnya untuk semua aplikasi, jadi FE memakai
   * fallback kalau kosong.
   */
  async getPortalApps(): Promise<
    Array<{
      id: string
      name: string
      slug: string
      app_url: string
      icon_url?: string | null
      display_order: number
      /** Versi rilis aplikasi, mis. "v2.4.0". */
      version?: string | null
      /** Ringkasan singkat — tampil di bawah judul aplikasi. */
      short_description?: string | null
      /** Deskripsi lengkap / panduan — tampil di modal info. */
      full_description?: string | null
      /**
       * Status manual dari admin: "maintenance" | "info" | null.
       * Kalau "maintenance", tampilan mengutamakan status ini di atas
       * hasil health check.
       */
      manual_status?: string | null
      /** Pesan status manual (mis. jadwal maintenance). */
      status_message?: string | null
      /** Backend belum mengirim ini; FE fallback ke "Lainnya". */
      category?: string | null
      /**
       * Daftar role.code yang diizinkan untuk app ini. FE pakai ini
       * untuk defensive filter: kalau backend mengembalikan app tanpa
       * role user di daftar ini, FE drop. Kalau field tidak dikirim,
       * FE tidak filter (default-allow; sesuai jawaban backend).
       */
      allowed_role_codes?: string[]
    }>
  > {
    const { data } = await api.get(BACKEND_CONFIG.paths.portal.apps, {
      // Timeout 1500ms (nilai lama) membuat aplikasi "hilang" setelah web
      // aktif lama — request lambat dianggap gagal. 10 detik cukup untuk
      // backend yang sedang sibuk.
      timeout: 10000
    })
    return data
  },

  /**
   * Status kesehatan aplikasi yang bisa diakses caller.
   *
   * Backend TIDAK lagi mem-probe aplikasi saat request ini masuk —
   * probe dijalankan background monitor setiap `alert.interval_minutes`
   * menit (default 5) dan hasilnya dibaca dari tabel `app_health_states`.
   * Param `refresh` karena itu tidak lagi dikirim ke server; trigger-nya
   * hanya memuat ulang data dari DB.
   */
  async getPortalAppsHealth(_refresh = false): Promise<PortalHealthResponse> {
    const { data } = await api.get<RawPortalHealthResponse>(
      BACKEND_CONFIG.paths.portal.health,
      { timeout: 10000 },
    )
    const raw = data ?? {}
    const checkedAt = raw.checked_at ?? 0
    return {
      checkedAt,
      results: (raw.results ?? []).map(mapPortalAppHealth),
    }
  },

  /** Preferensi tampilan aplikasi milik caller. */
  async getAppPreferences(): Promise<AppPreferences> {
    const { data } = await api.get<RawAppPreferences>(
      BACKEND_CONFIG.paths.users.appPreferences,
      { timeout: 10000 },
    )
    return mapAppPreferences(data ?? {})
  },

  /** Simpan (partial update) preferensi tampilan aplikasi milik caller. */
  async saveAppPreferences(payload: Partial<AppPreferences>): Promise<AppPreferences> {
    const body = {
      ...(payload.categories !== undefined ? { categories: payload.categories } : {}),
      ...(payload.appCategories !== undefined ? { app_categories: payload.appCategories } : {}),
      ...(payload.favorites !== undefined ? { favorites: payload.favorites } : {}),
      ...(payload.sortMode !== undefined ? { sort_mode: payload.sortMode } : {}),
      ...(payload.viewMode !== undefined ? { view_mode: payload.viewMode } : {}),
    }
    const { data } = await api.put<RawAppPreferences>(
      BACKEND_CONFIG.paths.users.appPreferences,
      body,
      { timeout: 10000 },
    )
    return mapAppPreferences(data ?? {})
  },
}
