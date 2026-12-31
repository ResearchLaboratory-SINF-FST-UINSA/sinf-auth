/**
 * @api/hooks
 *
 * React Query hooks tipis di atas apiService. Dipakai oleh halaman & store.
 *
 * qkAuth (query keys): gunakan konstanta agar key konsisten saat
 * invalidate/remove dari tempat lain (lihat useAuthSync.ts).
 */

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query"

import {
  apiService,
  type AuthUser,
  type AvailabilityCheckResult,
  type ClaimRolePayload,
  type ForgotPasswordPayload,
  type LoginPayload,
  type PageQuery,
  type PortalHealthResponse,
  type RegisterPayload,
  type ResetPasswordPayload,
  type ResendOtpPayload,
  type StudentProfilePayload,
  type EmployeeProfilePayload,
  type VerifyOtpPayload,
  type User,
} from "./endpoints/api.service"
import {
  adminService,
  type AppCreatePayload,
  type AppUpdatePayload,
  type AssignRolesToAppPayload,
  type ExternalApplication,
  type Role,
  type RoleCreatePayload,
  type RoleUpdatePayload,
  type Setting,
  type SettingCreatePayload,
  type SettingUpdatePayload,
} from "./endpoints/admin.service"
import {
  managementService,
  type ListUsersParams,
  type ManagementListResponse,
  type ManagementUser,
  type UpsertEmployeeProfilePayload,
  type UpsertStudentProfilePayload,
} from "./endpoints/management.service"
import {
  gatewayService,
  type AdminGatewayListParams,
  type Gateway,
  type GatewayAuditLog,
  type GatewayCreatePayload,
  type GatewayListParams,
  type GatewayShare,
  type GatewayUpdatePayload,
} from "./endpoints/gateway.service"
import {
  deploymentService,
  type CourseCode,
  type DeploymentAuditLog,
  type DeploymentApproval,
  type DeploymentConfig,
  type DeploymentConfigPayload,
  type DeploymentEnvVersion,
  type DeploymentExtension,
  type DeploymentHealth,
  type DeploymentMeta,
  type DeploymentProject,
  type DeploymentUserSearchResult,
  type PortainerEndpoint,
  type ProjectCredentials,
  type Stage1Payload,
  type Stage1UpdatePayload,
  type Stage2Payload,
} from "./endpoints/deployment.service"
import { clearCookie, readCookie, AUTH_COOKIE } from "@/lib/cookies"
import { markExplicitLogout } from "./client"
import type { AppPreferences } from "@/lib/appPreferences"
import {
  wolService,
  type WolDevice,
  type WolDeviceCreatePayload,
  type WolDeviceUpdatePayload,
  type WolSettings,
  type WolSettingsUpdate,
  type WolStatus,
  type WolUser,
} from "./endpoints/wol.service"

/**
 * Hook role reaktif diekspor juga dari sini supaya halaman cukup mengimpor
 * satu modul API. Implementasinya ada di `@/hooks/useAuthRoles`.
 */
export { useAuthRoles } from "@/hooks/useAuthRoles"


// ======================================================================
// QUERY KEYS
// ======================================================================

export const qkAuth = {
  me: ["auth", "me"] as const,
}

export const qkUsers = {
  list: (params?: PageQuery) => ["users", "list", params ?? {}] as const,
  roles: ["users", "roles"] as const,
  pendingApprovals: ["users", "pending-approvals"] as const,
  processedApprovals: ["users", "processed-approvals"] as const,
  appPreferences: ["users", "app-preferences"] as const,
}

export const qkPortal = {
  apps: ["portal", "apps"] as const,
  health: ["portal", "apps", "health"] as const,
  /**
   * Key terpisah untuk hasil "refresh manual" (queryFn berbeda dari
   * query hook biasa → key berbeda, lihat aturan cache React Query).
   */
  healthRefresh: ["portal", "apps", "health", "refresh"] as const,
}

export const qkAuthCheck = {
  email: (email: string) => ["auth", "check-email", email] as const,
  username: (username: string) => ["auth", "check-username", username] as const,
}

export const qkAdmin = {
  roles: ["admin", "roles"] as const,
  apps: ["admin", "apps"] as const,
  settings: ["admin", "settings"] as const,
}

export const qkPublicSettings = ["public", "settings"] as const

// ======================================================================
// AUTH
// ======================================================================

export function useMe(
  options?: Omit<UseQueryOptions<{ user: AuthUser }>, "queryKey" | "queryFn"> & { skip?: boolean },
) {
  const { skip, ...rest } = options ?? {}
  
  // Baca cookie langsung di dalam hook untuk memastikan token ada
  // const hasToken = !!readCookie(AUTH_COOKIE.accessToken)

  return useQuery<{ user: AuthUser }>({
    queryKey: qkAuth.me,
    queryFn: async () => ({ user: await apiService.getMe() }),
    // Gunakan kombinasi kondisi skip dan ketersediaan token
    enabled: !skip, 
    staleTime: 30_000,
    retry: (count, err) => {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 401 || status === 403) return false
      return count < 1
    },
    ...rest,
  })
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: LoginPayload) => apiService.login(payload),
    onSuccess: ({ user }) => {
      // 1. Simpan data user ke cache
      qc.setQueryData(qkAuth.me, { user })
      
      // 2. Beri tahu React Query bahwa status autentikasi berubah
      // Paksa refetch query lain yang sebelumnya diblokir (seperti portal apps)
      qc.invalidateQueries({ queryKey: qkPortal.apps })
    },
  })
}

export function useRegister() {
  return useMutation({
    mutationFn: (payload: RegisterPayload) => apiService.register(payload),
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => {
      markExplicitLogout(); // Beri tahu interceptor ini logout disengaja
      const rt = readCookie(AUTH_COOKIE.refreshToken);
      return apiService.logout({ refresh_token: rt });
    },
    onSettled: (data) => {

      clearCookie(AUTH_COOKIE.accessToken)
      clearCookie(AUTH_COOKIE.refreshToken)
      
      // 2. Bersihkan cache memori React Query
      qc.removeQueries({ queryKey: qkAuth.me })
      qc.clear()

      // 3. Lanjutkan redirect ke Keycloak
      if (data?.keycloak_end_session_url) {
        window.location.assign(data.keycloak_end_session_url)
      }
    },
  })
}

export function useRefresh() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      // Tanpa argumen; client.ts sudah baca refresh_token dari cookie.
      // Kita panggil endpoint refresh jika ada, kalau tidak return null.
      return null
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAuth.me })
    },
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (vars: { old_password: string; new_password: string }) =>
      apiService.changePassword(vars.old_password, vars.new_password),
  })
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (payload: ForgotPasswordPayload) => apiService.forgotPassword(payload),
  })
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (payload: ResetPasswordPayload) => apiService.resetPassword(payload),
  })
}

export function useVerifyOtp() {
  return useMutation({
    mutationFn: (payload: VerifyOtpPayload) => apiService.verifyOtp(payload),
  })
}

export function useVerifyLink() {
  return useMutation({
    mutationFn: (payload: { email: string; token: string }) => apiService.verifyLink(payload),
  })
}

export function useResendOtp() {
  return useMutation({
    mutationFn: (payload: ResendOtpPayload) => apiService.resendOtp(payload),
  })
}

/**
 * Validasi real-time email (debounced dari caller). Aktif hanya kalau
 * `enabled=true` dan email minimal 5 karakter (filter cepat di FE untuk
 * hemat request). staleTime pendek karena tipikal dipakai saat pengguna
 * sedang mengetik.
 */
export function useCheckEmail(email: string, enabled: boolean) {
  return useQuery<AvailabilityCheckResult>({
    queryKey: qkAuthCheck.email(email),
    queryFn: () => apiService.checkEmail(email),
    enabled: enabled && email.length >= 5,
    staleTime: 5_000,
    retry: false,
  })
}

/** Sama dengan useCheckEmail tapi untuk username (min 3 char). */
export function useCheckUsername(username: string, enabled: boolean) {
  return useQuery<AvailabilityCheckResult>({
    queryKey: qkAuthCheck.username(username),
    queryFn: () => apiService.checkUsername(username),
    enabled: enabled && username.length >= 3,
    staleTime: 5_000,
    retry: false,
  })
}

export function useClaimRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: ClaimRolePayload) => apiService.claimRole(payload),
    onSuccess: () => {
      // Setelah klaim, pending-approvals user akan berubah.
      qc.invalidateQueries({ queryKey: qkUsers.pendingApprovals })
      qc.invalidateQueries({ queryKey: qkUsers.roles })
    },
  })
}

// ======================================================================
// USERS / ROLES
// ======================================================================

export function useRoles() {
  return useQuery({
    queryKey: qkUsers.roles,
    queryFn: () => apiService.getRoles(),
    staleTime: 60_000,
  })
}

export function usePendingApprovals() {
  return useQuery({
    queryKey: qkUsers.pendingApprovals,
    queryFn: () => apiService.getPendingApprovals(),
  })
}

export function useMyRoleRequests() {
  return useQuery({
    queryKey: ["users", "role-requests", "mine"],
    queryFn: () => apiService.getMyRoleRequests(),
  })
}

export function useLoginHistory(limit = 10) {
  return useQuery({
    queryKey: ["users", "login-history", limit],
    queryFn: () => apiService.getLoginHistory(limit),
    staleTime: 30_000,
  })
}

export function useProcessedApprovals() {
  return useQuery({
    queryKey: qkUsers.processedApprovals,
    queryFn: () => apiService.getProcessedApprovals(),
  })
}

export function useApproveRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: apiService.approveRole.bind(apiService),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkUsers.pendingApprovals })
    },
  })
}

export function useSaveStudentProfile() {
  return useMutation({
    mutationFn: (payload: StudentProfilePayload) => apiService.saveStudentProfile(payload),
  })
}

export function useSaveEmployeeProfile() {
  return useMutation({
    mutationFn: (payload: EmployeeProfilePayload) => apiService.saveEmployeeProfile(payload),
  })
}

// ======================================================================
// USER STORE (page-ready). Backend belum expose GET /users, jadi hook di
// sini memakai endpoint yang tersedia (/users/me sebagai fallback list
// 1 user). Ganti ketika endpoint list user tersedia.
// ======================================================================

interface UserListResponse {
  data: User[]
  total: number
  totalPage: number
}

export function useUsers(_params?: PageQuery) {
  // Backend SINF belum menyediakan endpoint list user. Supaya UI tidak
  // crash, kita kembalikan list kosong + isLoading=false sampai endpoint
  // tersedia.
  return useQuery<UserListResponse>({
    queryKey: qkUsers.list(_params),
    queryFn: async () => ({ data: [], total: 0, totalPage: 1 }),
    enabled: false,
    staleTime: Infinity,
  })
}

export function useCreateUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (_data: Omit<User, "id">) => {
      throw new Error("Endpoint create user belum tersedia di backend.")
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users", "list"] })
    },
  })
}

export function useUpdateUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (_vars: { id: string; data: Partial<User> }) => {
      throw new Error("Endpoint update user belum tersedia di backend.")
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users", "list"] })
    },
  })
}

export function useDeleteUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (_id: string) => {
      throw new Error("Endpoint delete user belum tersedia di backend.")
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users", "list"] })
    },
  })
}

// ======================================================================
// PORTAL
// ======================================================================

/**
 * Daftar aplikasi yang boleh diakses user di portal.
 *
 * Catatan (fix bug "aplikasi hilang"):
 *   - `placeholderData: (previous) => previous` → saat refetch (mis. karena
 *     token di-refresh atau focus kembali ke tab), data lama tetap tampil
 *     alih-alih sempat kosong → tidak ada kedipan "aplikasi hilang".
 *   - `refetchOnWindowFocus` + `refetchInterval` → daftar aplikasi cepat
 *     sinkron dengan perubahan role/akses di server.
 *   - `retry: 2` → request yang gagal sesaat (timeout/network blip) tidak
 *     langsung menghasilkan daftar kosong.
 */
export function usePortalApps(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: qkPortal.apps,
    queryFn: () => apiService.getPortalApps(),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
    retry: 2,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
    enabled: options?.enabled ?? true,
  })
}

/**
 * Status kesehatan aplikasi portal.
 *
 * Status diambil dari DB (`app_health_states`), diisi background monitor
 * backend setiap `alert.interval_minutes` menit (default 5). Query ini
 * hanya membaca, jadi polling 30 detik aman dan ringan.
 * Untuk memuat ulang manual pakai `useRefreshPortalAppsHealth()`.
 */
export function usePortalAppsHealth(options?: { enabled?: boolean }) {
  return useQuery<PortalHealthResponse>({
    queryKey: qkPortal.health,
    queryFn: () => apiService.getPortalAppsHealth(false),
    staleTime: 20_000,
    refetchInterval: 30_000,
    enabled: options?.enabled ?? true,
  })
}

/**
 * Refresh manual health check.
 *
 * WAJIB bypass cache React Query: `fetchQuery` dengan `staleTime: 0`
 * supaya request benar-benar dikirim ke backend (bukan dilayani dari
 * cache). Hasilnya kemudian ditulis ke key utama `qkPortal.health`
 * supaya UI yang memakai `usePortalAppsHealth()` ikut ter-update.
 *
 * Catatan: backend sudah tidak mem-probe aplikasi saat request ini
 * masuk — status tetap dibaca dari DB.
 */
export function useRefreshPortalAppsHealth() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      qc.fetchQuery({
        queryKey: qkPortal.healthRefresh,
        queryFn: () => apiService.getPortalAppsHealth(true),
        staleTime: 0,
      }),
    onSuccess: (data) => {
      qc.setQueryData(qkPortal.health, data)
    },
  })
}

/** Preferensi tampilan aplikasi milik user (disimpan di server). */
export function useAppPreferences(options?: { enabled?: boolean }) {
  return useQuery<AppPreferences>({
    queryKey: qkUsers.appPreferences,
    queryFn: () => apiService.getAppPreferences(),
    staleTime: 300_000,
    enabled: options?.enabled ?? true,
  })
}

/** Simpan preferensi (partial update). Cache lokal langsung di-overwrite. */
export function useSaveAppPreferences() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<AppPreferences>) => apiService.saveAppPreferences(payload),
    onSuccess: (data) => {
      qc.setQueryData(qkUsers.appPreferences, data)
    },
  })
}

/** Alias dari `useSaveAppPreferences` (nama lain untuk mutation preferensi). */
export function useUpdateAppPreferences() {
  return useSaveAppPreferences()
}

// ======================================================================
// ADMIN — Roles
// ======================================================================

export function useAdminRoles() {
  return useQuery<Role[]>({
    queryKey: qkAdmin.roles,
    queryFn: () => adminService.listRoles(),
    staleTime: 30_000,
  })
}

export function useCreateRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: RoleCreatePayload) => adminService.createRole(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.roles })
      qc.invalidateQueries({ queryKey: qkUsers.roles })
    },
  })
}

export function useUpdateRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; payload: RoleUpdatePayload }) =>
      adminService.updateRole(vars.id, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.roles })
      qc.invalidateQueries({ queryKey: qkUsers.roles })
    },
  })
}

export function useDeleteRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminService.deleteRole(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.roles })
      qc.invalidateQueries({ queryKey: qkUsers.roles })
    },
  })
}

// ======================================================================
// ADMIN — External Apps
// ======================================================================

export function useAdminApps() {
  return useQuery<ExternalApplication[]>({
    queryKey: qkAdmin.apps,
    queryFn: () => adminService.listApps(),
    staleTime: 30_000,
  })
}

export function useCreateApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: AppCreatePayload) => adminService.createApp(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.apps })
      qc.invalidateQueries({ queryKey: qkPortal.apps })
    },
  })
}

export function useUpdateApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; payload: AppUpdatePayload }) =>
      adminService.updateApp(vars.id, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.apps })
      qc.invalidateQueries({ queryKey: qkPortal.apps })
    },
  })
}

export function useDeleteApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminService.deleteApp(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.apps })
      qc.invalidateQueries({ queryKey: qkPortal.apps })
    },
  })
}

// ======================================================================
// ADMIN — Settings (konfigurasi live)
// ======================================================================

export function useAdminSettings() {
  return useQuery<Setting[]>({
    queryKey: qkAdmin.settings,
    queryFn: () => adminService.listSettings(),
    staleTime: 10_000,
  })
}

export function useCreateSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: SettingCreatePayload) => adminService.createSetting(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.settings })
      qc.invalidateQueries({ queryKey: qkPublicSettings })
    },
  })
}

export function useUpdateSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; payload: SettingUpdatePayload }) =>
      adminService.updateSetting(vars.id, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.settings })
      qc.invalidateQueries({ queryKey: qkPublicSettings })
    },
  })
}

export function useUpsertSettingByKey() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { key: string; payload: SettingUpdatePayload }) =>
      adminService.upsertSettingByKey(vars.key, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.settings })
      qc.invalidateQueries({ queryKey: qkPublicSettings })
    },
  })
}

export function useDeleteSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminService.deleteSetting(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.settings })
      qc.invalidateQueries({ queryKey: qkPublicSettings })
    },
  })
}

export function usePublicSettings(keys?: string[]) {
  return useQuery<Record<string, string | null>>({
    queryKey: [...qkPublicSettings, ...(keys ?? [])],
    queryFn: () => adminService.getPublicSettings(keys),
    staleTime: 60_000,
  })
}

// ======================================================================
// USER MANAGEMENT (Admin / Kaprodi / Ketua Lab).
// BE menyaring berdasarkan scope caller (lihat
// backend/app/modules/users/management_router.py).
// ======================================================================

export const qkManagement = {
  list: (params?: ListUsersParams) => ["management", "users", params ?? {}] as const,
  user: (id: string) => ["management", "user", id] as const,
}

export function useManagementUsers(params: ListUsersParams = {}) {
  return useQuery<ManagementListResponse>({
    queryKey: qkManagement.list(params),
    queryFn: () => managementService.listUsers(params),
    staleTime: 30_000,
  })
}

export function useManagementUser(userId: string | null) {
  return useQuery<ManagementUser>({
    queryKey: qkManagement.user(userId ?? "_"),
    queryFn: () => managementService.getUser(userId as string),
    enabled: Boolean(userId),
    staleTime: 30_000,
  })
}

export function useUpdateStudentProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; payload: UpsertStudentProfilePayload }) =>
      managementService.updateStudentProfile(vars.userId, vars.payload),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["management", "users"] })
      qc.invalidateQueries({ queryKey: qkManagement.user(vars.userId) })
    },
  })
}

export function useUpdateEmployeeProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { userId: string; payload: UpsertEmployeeProfilePayload }) =>
      managementService.updateEmployeeProfile(vars.userId, vars.payload),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["management", "users"] })
      qc.invalidateQueries({ queryKey: qkManagement.user(vars.userId) })
    },
  })
}

export function useAssignRolesToApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { appId: string; payload: AssignRolesToAppPayload }) =>
      adminService.assignRolesToApp(vars.appId, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkAdmin.apps })
    },
  })
}

// ======================================================================
// REMOTE GATEWAY
// ======================================================================

export const qkGateways = {
  list: (params?: GatewayListParams) => ["gateways", "list", params ?? {}] as const,
  detail: (id: string) => ["gateways", "detail", id] as const,
  shares: (id: string) => ["gateways", "shares", id] as const,
  audit: (id: string) => ["gateways", "audit", id] as const,
}

export const qkAdminGateways = {
  list: (params?: AdminGatewayListParams) =>
    ["admin", "gateways", "list", params ?? {}] as const,
}

export function useGateways(params: GatewayListParams = {}) {
  return useQuery<Gateway[]>({
    queryKey: qkGateways.list(params),
    queryFn: () => gatewayService.list(params),
    staleTime: 20_000,
  })
}

export function useCreateGateway() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: GatewayCreatePayload) => gatewayService.create(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}

export function useUpdateGateway() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; payload: GatewayUpdatePayload }) =>
      gatewayService.update(vars.id, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}

export function useDeleteGateway() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => gatewayService.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
    },
  })
}

export function useRevealCredential() {
  return useMutation({
    mutationFn: (id: string) => gatewayService.revealCredential(id),
  })
}

export function useRotateCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => gatewayService.rotateCredential(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}

export function useGatewayShares(id: string | null) {
  return useQuery<GatewayShare[]>({
    queryKey: qkGateways.shares(id ?? ""),
    queryFn: () => gatewayService.listShares(id as string),
    enabled: Boolean(id),
    staleTime: 20_000,
  })
}

export function useShareGateway() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; username: string }) =>
      gatewayService.share(vars.id, vars.username),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}

export function useUnshareGateway() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; shareId: string }) =>
      gatewayService.unshare(vars.id, vars.shareId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}

export function useGatewayAudit(id: string | null) {
  return useQuery<GatewayAuditLog[]>({
    queryKey: qkGateways.audit(id ?? ""),
    queryFn: () => gatewayService.listAudit(id as string),
    enabled: Boolean(id),
    staleTime: 20_000,
  })
}

export function useCreateGatewaySession() {
  return useMutation({
    mutationFn: (id: string) => gatewayService.createSession(id),
  })
}

export function useAdminGateways(params: AdminGatewayListParams = {}) {
  return useQuery<Gateway[]>({
    queryKey: qkAdminGateways.list(params),
    queryFn: () => gatewayService.adminList(params),
    staleTime: 20_000,
  })
}

export function useAdminResetCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => gatewayService.adminResetCredential(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
    },
  })
}

export function useAdminRevokeSessions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => gatewayService.adminRevokeSessions(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
    },
  })
}

export function useAdminGatewayShares(id: string | null) {
  return useQuery<GatewayShare[]>({
    queryKey: ["admin", "gateways", "shares", id ?? ""],
    queryFn: () => gatewayService.adminListShares(id as string),
    enabled: Boolean(id),
    staleTime: 20_000,
  })
}

export function useAdminUnshareGateway() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; shareId: string }) =>
      gatewayService.adminUnshare(vars.id, vars.shareId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
    },
  })
}

export function useAdminGatewaySession() {
  return useMutation({
    mutationFn: (id: string) => gatewayService.adminCreateSession(id),
  })
}

// ======================================================================
// MODULE SERVICE FORM — APP DEPLOYMENT
// ======================================================================

export const qkDeployments = {
  list: (status?: string) => ["deployments", "list", status ?? ""] as const,
  detail: (id: string) => ["deployments", "detail", id] as const,
  meta: ["deployments", "meta"] as const,
  courseCodes: ["deployments", "course-codes"] as const,
  health: (id: string) => ["deployments", "health", id] as const,
  audit: (id: string) => ["deployments", "audit", id] as const,
  approvals: (id: string) => ["deployments", "approvals", id] as const,
  envVersions: (id: string) => ["deployments", "env-versions", id] as const,
  extensions: (id: string) => ["deployments", "extensions", id] as const,
  integrations: ["deployments", "integrations"] as const,
  config: ["deployments", "config"] as const,
  portainerEndpoints: ["deployments", "portainer-endpoints"] as const,
  credentials: (id: string) => ["deployments", "credentials", id] as const,
  userSearch: (q: string, role: string) =>
    ["deployments", "user-search", q, role] as const,
}

export function useDeploymentMeta() {
  return useQuery<DeploymentMeta>({
    queryKey: qkDeployments.meta,
    queryFn: () => deploymentService.meta(),
    staleTime: 60 * 60 * 1000,
  })
}

export function useCourseCodes() {
  return useQuery<CourseCode[]>({
    queryKey: qkDeployments.courseCodes,
    queryFn: () => deploymentService.courseCodes(),
    staleTime: 60 * 60 * 1000,
  })
}

export function useDeployments(status?: string) {
  return useQuery<DeploymentProject[]>({
    queryKey: qkDeployments.list(status),
    queryFn: () => deploymentService.list(status),
    staleTime: 20_000,
    // Poll selama ada proyek yang provisioning-nya masih berjalan.
    refetchInterval: (query) => {
      const list = query.state.data
      if (!Array.isArray(list)) return false
      return list.some((p) => p.status === "provisioning") ? 5_000 : false
    },
  })
}

export function useDeployment(id: string | null) {
  return useQuery<DeploymentProject>({
    queryKey: qkDeployments.detail(id ?? ""),
    queryFn: () => deploymentService.get(id as string),
    enabled: Boolean(id),
    // Saat provisioning berjalan di latar belakang, status bisa saja
    // berubah dari `provisioning` ke `repo_ready` — poll sampai selesai.
    refetchInterval: (query) =>
      query.state.data?.status === "provisioning" ? 5_000 : false,
  })
}

export function useDeploymentHealth(id: string | null, enabled = true) {
  return useQuery<DeploymentHealth>({
    queryKey: qkDeployments.health(id ?? ""),
    queryFn: () => deploymentService.health(id as string),
    enabled: Boolean(id) && enabled,
    refetchInterval: 60_000,
  })
}

export function useDeploymentApprovals(id: string | null) {
  return useQuery<DeploymentApproval[]>({
    queryKey: qkDeployments.approvals(id ?? ""),
    queryFn: () => deploymentService.approvals(id as string),
    enabled: Boolean(id),
  })
}

export function useDeploymentAudit(id: string | null) {
  return useQuery<DeploymentAuditLog[]>({
    queryKey: qkDeployments.audit(id ?? ""),
    queryFn: () => deploymentService.audit(id as string),
    enabled: Boolean(id),
  })
}

export function useDeploymentEnvVersions(id: string | null) {
  return useQuery<DeploymentEnvVersion[]>({
    queryKey: qkDeployments.envVersions(id ?? ""),
    queryFn: () => deploymentService.envVersions(id as string),
    enabled: Boolean(id),
  })
}

export function useDeploymentExtensions(id: string | null) {
  return useQuery<DeploymentExtension[]>({
    queryKey: qkDeployments.extensions(id ?? ""),
    queryFn: () => deploymentService.listExtensions(id as string),
    enabled: Boolean(id),
  })
}

export function useIntegrationStatus(enabled = false) {
  return useQuery<Record<string, boolean>>({
    queryKey: qkDeployments.integrations,
    queryFn: () => deploymentService.integrations(),
    enabled,
    staleTime: 60_000,
  })
}

export function useUserSearch(
  q: string,
  role = "",
  enabled = true,
) {
  return useQuery<DeploymentUserSearchResult[]>({
    queryKey: qkDeployments.userSearch(q, role),
    queryFn: () => deploymentService.searchUsers({ q, role }),
    enabled,
    staleTime: 30_000,
  })
}

export function useProjectCredentials(id: string | null, enabled = true) {
  return useQuery<ProjectCredentials>({
    queryKey: qkDeployments.credentials(id ?? ""),
    queryFn: () => deploymentService.credentials(id as string),
    enabled: Boolean(id) && enabled,
    retry: false,
  })
}

export function useRotateCredentials() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      rotateDbPassword,
      rotateStorageKey,
    }: {
      id: string
      rotateDbPassword?: boolean
      rotateStorageKey?: boolean
    }) =>
      deploymentService.rotateCredentials(id, {
        rotate_db_password: rotateDbPassword,
        rotate_storage_key: rotateStorageKey,
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: qkDeployments.credentials(vars.id) })
    },
  })
}

export function useDeploymentConfig(enabled = false) {
  return useQuery<DeploymentConfig>({
    queryKey: qkDeployments.config,
    queryFn: () => deploymentService.config(),
    enabled,
    staleTime: 60_000,
  })
}

/** Daftar environment Portainer — dipakai dropdown target deployment. */
export function usePortainerEndpoints(enabled = false) {
  return useQuery<PortainerEndpoint[]>({
    queryKey: qkDeployments.portainerEndpoints,
    queryFn: () => deploymentService.portainerEndpoints(),
    enabled,
    staleTime: 60_000,
  })
}

export function useProvisionProjectResources() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.provision(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deployments"] })
    },
  })
}

export function useSyncDeploymentApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.syncApp(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deployments"] })
      qc.invalidateQueries({ queryKey: ["admin", "apps"] })
    },
  })
}

export function useUpdateDeploymentConfig() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: DeploymentConfigPayload) =>
      deploymentService.updateConfig(payload),
    onSuccess: (data) => {
      qc.setQueryData(qkDeployments.config, data)
      qc.invalidateQueries({ queryKey: qkDeployments.integrations })
    },
  })
}

/** Invalidate semua query modul deployment — dipakai setelah mutasi apa pun. */
function invalidateDeployments(qc: ReturnType<typeof useQueryClient>, id?: string) {
  qc.invalidateQueries({ queryKey: ["deployments"] })
  if (id) qc.invalidateQueries({ queryKey: qkDeployments.detail(id) })
}

export function useCreateDeployment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Stage1Payload) => deploymentService.create(payload),
    onSuccess: () => invalidateDeployments(qc),
  })
}

export function useUpdateDeployment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; payload: Stage1UpdatePayload }) =>
      deploymentService.update(vars.id, vars.payload),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useSubmitStage1() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.submitStage1(id),
    onSuccess: (_d, id) => invalidateDeployments(qc, id),
  })
}

export function useApproveDeployment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; note?: string }) =>
      deploymentService.approve(vars.id, vars.note),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useRejectDeployment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; reason: string }) =>
      deploymentService.reject(vars.id, vars.reason),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useSaveStage2() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; payload: Stage2Payload }) =>
      deploymentService.saveStage2(vars.id, vars.payload),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useSubmitStage2() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.submitStage2(id),
    onSuccess: (_d, id) => invalidateDeployments(qc, id),
  })
}

export function useSetEnvVar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: {
      id: string
      key: string
      value: string
      is_private?: boolean
    }) =>
      deploymentService.setEnv(
        vars.id,
        vars.key,
        vars.value,
        vars.is_private ?? true,
      ),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useDeleteEnvVar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; key: string }) =>
      deploymentService.deleteEnv(vars.id, vars.key),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useAddDeploymentMember() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; user_id: string }) =>
      deploymentService.addMember(vars.id, vars.user_id),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useRemoveDeploymentMember() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; user_id: string }) =>
      deploymentService.removeMember(vars.id, vars.user_id),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useRequestExtension() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; days: number; reason: string }) =>
      deploymentService.requestExtension(vars.id, vars.days, vars.reason),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useDecideExtension() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: {
      id: string
      decision: "approved" | "rejected"
      note?: string
    }) => deploymentService.decideExtension(vars.id, vars.decision, vars.note),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

export function useDeployProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.deploy(id),
    onSuccess: (_d, id) => invalidateDeployments(qc, id),
  })
}

export function useSuspendProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.suspend(id),
    onSuccess: (_d, id) => invalidateDeployments(qc, id),
  })
}

export function useArchiveProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deploymentService.archive(id),
    onSuccess: (_d, id) => invalidateDeployments(qc, id),
  })
}

export function useDeleteProject(admin: boolean) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      admin ? deploymentService.remove(id) : deploymentService.removeOwn(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deployments"] })
      qc.invalidateQueries({ queryKey: ["admin", "apps"] })
    },
  })
}

export function useSetAlwaysActive() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; active: boolean }) =>
      deploymentService.setAlwaysActive(vars.id, vars.active),
    onSuccess: (_d, vars) => invalidateDeployments(qc, vars.id),
  })
}

// ======================================================================
// WOL (Wake-on-LAN)
// ======================================================================

export const qkWol = {
  list: ["wol", "list"] as const,
  adminList: ["admin", "wol", "list"] as const,
  status: (ids: number[]) => ["wol", "status", ids.join(",")] as const,
  settings: ["wol", "settings"] as const,
  assignments: (id: number) => ["admin", "wol", "assignments", id] as const,
  users: (q: string) => ["admin", "wol", "users", q] as const,
}

/** USER SCOPE — perangkat yang boleh dilihat caller. */
export function useWolDevices() {
  return useQuery<WolDevice[]>({
    queryKey: qkWol.list,
    queryFn: () => wolService.list(),
    staleTime: 20_000,
  })
}

/** USER SCOPE — daftarkan perangkat milik sendiri. */
export function useCreateOwnWolDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: WolDeviceCreatePayload) => wolService.create(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkWol.list })
      qc.invalidateQueries({ queryKey: qkWol.adminList })
    },
  })
}

/** USER SCOPE — kirim magic packet ke satu perangkat. */
export function useWakeDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => wolService.wake(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkWol.list })
      qc.invalidateQueries({ queryKey: qkWol.adminList })
    },
  })
}

/**
 * USER SCOPE — status hidup beberapa perangkat.
 *
 * `intervalSeconds` = interval polling dari pengaturan admin. Kalau auto ping
 * dimatikan, query tidak jalan sama sekali (enabled: false).
 */
export function useWolStatus(ids: number[], intervalSeconds: number, enabled: boolean) {
  return useQuery<WolStatus[]>({
    queryKey: qkWol.status(ids),
    queryFn: () => wolService.statusBatch(ids),
    enabled: enabled && ids.length > 0,
    refetchInterval: enabled ? Math.max(2, intervalSeconds) * 1000 : false,
    staleTime: 0,
  })
}

/** USER SCOPE — cek manual satu perangkat (tombol "Cek"). */
export function useCheckWolDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => wolService.status(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wol", "status"] })
    },
  })
}

/** Pengaturan auto ping & interval polling (dibaca semua user). */
export function useWolSettings() {
  return useQuery<WolSettings>({
    queryKey: qkWol.settings,
    queryFn: () => wolService.settings(),
    staleTime: 30_000,
  })
}

/** ADMIN SCOPE — semua perangkat, termasuk non-aktif & privat milik user. */
export function useAdminWolDevices() {
  return useQuery<WolDevice[]>({
    queryKey: qkWol.adminList,
    queryFn: () => wolService.adminList(),
    staleTime: 20_000,
  })
}

export function useAdminCreateWolDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: WolDeviceCreatePayload) =>
      wolService.adminCreate(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkWol.adminList })
    },
  })
}

export function useUpdateWolDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: number; payload: WolDeviceUpdatePayload }) =>
      wolService.adminUpdate(vars.id, vars.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkWol.adminList })
      qc.invalidateQueries({ queryKey: qkWol.list })
    },
  })
}

export function useDeleteWolDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => wolService.adminRemove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkWol.adminList })
      qc.invalidateQueries({ queryKey: qkWol.list })
    },
  })
}

/** ADMIN SCOPE — user yang perangkat ini di-assign ke. */
export function useWolAssignments(deviceId: number | null) {
  return useQuery<WolUser[]>({
    queryKey: qkWol.assignments(deviceId ?? 0),
    queryFn: () => wolService.adminAssignments(deviceId as number),
    enabled: deviceId !== null,
    staleTime: 20_000,
  })
}

/** ADMIN SCOPE — ganti daftar user yang boleh melihat perangkat. */
export function useSetWolAssignments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { deviceId: number; userIds: string[] }) =>
      wolService.adminSetAssignments(vars.deviceId, vars.userIds),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: qkWol.assignments(vars.deviceId) })
      qc.invalidateQueries({ queryKey: qkWol.adminList })
      qc.invalidateQueries({ queryKey: qkWol.list })
    },
  })
}

/** ADMIN SCOPE — kandidat user untuk assignment. */
export function useWolAssignableUsers(q = "") {
  return useQuery<WolUser[]>({
    queryKey: qkWol.users(q),
    queryFn: () => wolService.adminUsers(q),
    staleTime: 60_000,
  })
}

/** ADMIN SCOPE — matikan mesin remote (Windows/Linux/Proxmox). */
export function useAdminShutdownDevice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => wolService.adminShutdown(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wol", "status"] })
    },
  })
}

/** ADMIN SCOPE — simpan pengaturan auto ping & interval. */
export function useUpdateWolSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: WolSettingsUpdate) =>
      wolService.adminUpdateSettings(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qkWol.settings })
      qc.invalidateQueries({ queryKey: ["wol", "status"] })
    },
  })
}
