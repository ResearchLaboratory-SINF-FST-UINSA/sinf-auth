/**
 * @api/endpoints/deployment.service
 *
 * Service untuk modul Service Form — App Deployment.
 *
 * Skema payload selaras dengan
 * `backend/app/modules/deployments/schemas.py`.
 *
 * Catatan penting:
 *   - Nilai `env_vars` untuk baris private (`is_private: true`) TIDAK pernah
 *     dikirim dari backend — hanya key, flag, dan nomor versinya.
 *   - Waktu disimpan sebagai epoch detik (UTC) dan sudah menyiapkan string
 *     WIB (`*_wib`) untuk ditampilkan.
 */

import { api } from "../client"
import { BACKEND_CONFIG } from "../config"

// ======================================================================
// TYPES
// ======================================================================

// ======================================================================
// KONFIGURASI DEPLOYMENT (admin)
// ======================================================================

export type DeployTarget = "portainer" | "vm"

/** Environment Portainer yang bisa jadi target deployment. */
export interface PortainerEndpoint {
  id: number
  name: string
  type: "standalone" | "swarm"
  status: number | null
  url: string
}
export type SecretDelivery = "env" | "docker_file"
export type VmAuthType = "password" | "ssh_key"

/** Konfigurasi runtime modul deployment (tanpa nilai secret). */
export interface DeploymentConfig {
  vm: {
    host: string
    port: number
    username: string
    auth_type: VmAuthType
    password_configured: boolean
    private_key_configured: boolean
    configured: boolean
  }
  db: { url_configured: boolean; admin_url_configured: boolean }
  portainer: {
    endpoint_id: number | null
    url: string
    verify_tls: boolean
  }
  docker_secret: { dir: string }
  target: DeployTarget
  secret_delivery: SecretDelivery
  keys: string[]
}

/** Payload simpan konfigurasi. Secret kosong = biarkan, "" = hapus. */
export interface DeploymentConfigPayload {
  "deploy.target"?: DeployTarget
  "deploy.vm.host"?: string
  "deploy.vm.port"?: number
  "deploy.vm.username"?: string
  "deploy.vm.auth_type"?: VmAuthType
  "deploy.vm.password"?: string
  "deploy.vm.private_key"?: string
  "deploy.db.url"?: string
  "deploy.db.admin_url"?: string
  "deploy.portainer.endpoint_id"?: number
  "deploy.portainer.url"?: string
  "deploy.portainer.verify_tls"?: string
  "deploy.docker_secret.dir"?: string
  "deploy.secret_delivery"?: SecretDelivery
}


export type ProjectCategory = "tugas" | "penelitian" | "praktikum" | "mandiri"
export type ProjectScheme = "individual" | "kelompok"
export type UserEstimate = "lt_50" | "50_200" | "gt_200"
export type Architecture = "single" | "frontend_backend" | "with_worker"
export type BuildMethod = "dockerfile" | "docker-compose" | "nixpacks" | "static"
export type ServiceName = "frontend" | "backend" | "worker"

export type ProjectStatus =
  | "draft"
  | "pending_approval"
  | "provisioning"
  | "rejected"
  | "repo_ready"
  | "ready_to_deploy"
  | "deploying"
  | "deployed"
  | "suspended"
  | "archived"

export interface DeploymentApproval {
  id: string
  stage: number
  approver_id?: string | null
  /** "supervisor" (dosen pembimbing) atau "admin" (persetujuan akhir). */
  approver_type?: string | null
  decision: string
  note?: string | null
  decided_at?: number | null
}

export interface DeploymentMember {
  id: string
  user_id: string
  username?: string | null
  full_name?: string | null
  email?: string | null
  is_leader: boolean
  removed_at?: number | null
}

export interface DeploymentService {
  id: string
  name: ServiceName
  display_name: string
  build_file?: string | null
  internal_port?: number | null
  health_url?: string | null
  health_path: string
  health_timeout_ms: number
  persistent_volume: boolean
  volume_path?: string | null
  volume_size_mb?: number | null
  cpu_limit?: number | null
  memory_limit_mb?: number | null
}

export interface DeploymentEnvVar {
  key: string
  is_private: boolean
  is_system: boolean
  current_version: number
  /** Hanya terisi untuk baris non-private. */
  value?: string | null
}

export interface DeploymentEnvVersion {
  version: number
  changed_keys: string[]
  actor_id?: string | null
  created_at: number
}

export interface DeploymentUserSearchResult {
  username: string
  full_name: string
  email: string
  roles: string[]
}

export interface ProjectDatabaseCredentials {
  host?: string | null
  port?: number | null
  name?: string | null
  user?: string | null
  password?: string | null
  url?: string | null
}

export interface ProjectStorageCredentials {
  endpoint?: string | null
  region?: string | null
  bucket?: string | null
  access_key?: string | null
  secret_key?: string | null
}

export interface ProjectCredentials {
  database?: ProjectDatabaseCredentials | null
  storage?: ProjectStorageCredentials | null
}

export interface DeploymentProject {
  id: string
  app_name: string
  category: ProjectCategory
  scheme: ProjectScheme
  course_code?: string | null
  course_name?: string | null
  project_year: number
  purpose: string
  target_users: string[]
  user_estimate: UserEstimate
  benefits: string[]
  features: string[]

  start_date: number
  end_date: number
  deadline: number
  start_date_wib?: string | null
  end_date_wib?: string | null
  deadline_wib?: string | null

  repo_source: string
  github_username?: string | null
  repo_url?: string | null
  repo_name: string
  repo_branch: string

  db_types: string[]
  storage_types: string[]
  db_name?: string | null
  db_user?: string | null
  db_host?: string | null
  db_port?: number | null
  bucket_name?: string | null
  s3_user?: string | null

  requester_id: string
  requester_name?: string | null
  group_leader_id?: string | null
  supervisor_id?: string | null
  supervisor_name?: string | null
  supervisors?: {
    id: string
    user_id: string
    username?: string | null
    full_name?: string | null
    email?: string | null
  }[]

  status: ProjectStatus
  rejection_reason?: string | null
  always_active: boolean
  is_imported: boolean
  total_extension_days: number

  architecture?: Architecture | null
  build_method?: BuildMethod | null
  build_file?: string | null
  subdomain?: string | null
  custom_domain?: string | null
  icon_url?: string | null
  host?: string | null
  host_port?: number | null
  portainer_endpoint_id?: number | null
  tunnel_status: string
  cors_origins: string[]

  demo_username?: string | null
  demo_role?: string | null
  has_demo_password: boolean
  demo_notes?: string | null
  admin_notes?: string | null

  members: DeploymentMember[]
  services: DeploymentService[]
  env_vars: DeploymentEnvVar[]

  created_at: number
  updated_at: number
}

export interface DeploymentAuditLog {
  id: string
  entity: string
  entity_id?: string | null
  action: string
  actor_id?: string | null
  changes?: Record<string, unknown> | null
  created_at: number
}

export interface DeploymentExtension {
  id: string
  project_id: string
  days: number
  reason: string
  status: string
  supervisor_decision?: string | null
  admin_decision?: string | null
  requested_by?: string | null
  created_at: number
}

export interface ServiceHealthItem {
  id: string
  name: string
  status: "up" | "degraded" | "down" | "unknown"
  latency_ms?: number | null
  http_status?: number | null
  message: string
  target: string
}

export interface DeploymentHealth {
  status: "up" | "degraded" | "down" | "unknown"
  checked_at: number
  services: ServiceHealthItem[]
}

export interface CourseCode {
  code: string
  name: string
  short_code?: string | null
}

export interface DeploymentMeta {
  categories: Record<string, string>
  schemes: Record<string, string>
  user_estimates: Record<string, string>
  architectures: Record<string, string>
  build_methods: Record<string, string>
  services: Record<string, string>
  statuses: Record<string, string>
}

export interface RepoNamePreview {
  repo_name: string
  db_name?: string | null
  bucket_name?: string | null
}

// ======================================================================
// PAYLOAD
// ======================================================================

export interface Stage1Payload {
  category: ProjectCategory
  scheme: ProjectScheme
  course_code?: string | null
  /** Username akun SINF Gate anggota kelompok. */
  member_usernames: string[]
  /** Username akun SINF Gate dosen pembimbing. */
  supervisor_username?: string | null
  /** Username SINF Gate dosen pembimbing (boleh lebih dari satu). */
  supervisor_usernames?: string[]
  project_year?: number | null
  app_name: string
  purpose?: string
  target_users: string[]
  user_estimate: UserEstimate
  benefits: string[]
  features: string[]
  start_date: number
  end_date: number
  deadline?: number | null
  repo_source: string
  github_username?: string | null
  repo_url?: string | null
  repo_branch?: string
  db_types: string[]
  storage_types: string[]
  is_imported?: boolean
}

export type Stage1UpdatePayload = Partial<Stage1Payload>

export interface ServiceInput {
  name: ServiceName
  display_name?: string | null
  build_file?: string | null
  internal_port?: number | null
  health_url?: string | null
  health_path?: string
  health_timeout_ms?: number
  persistent_volume?: boolean
  volume_path?: string | null
  volume_size_mb?: number | null
  cpu_limit?: number | null
  memory_limit_mb?: number | null
}

export interface EnvInput {
  key: string
  value?: string | null
}

export interface Stage2Payload {
  architecture?: Architecture | null
  build_method?: BuildMethod | null
  build_file?: string | null
  subdomain?: string | null
  custom_domain?: string | null
  icon_url?: string | null
  cors_origins: string[]
  portainer_endpoint_id?: number | null
  services: ServiceInput[]
  env_private: EnvInput[]
  env_system: EnvInput[]
  demo_username?: string | null
  demo_role?: string | null
  demo_password?: string | null
  demo_notes?: string | null
  admin_notes?: string | null
}

// ======================================================================
// SERVICE
// ======================================================================

export const deploymentService = {
  // ----- Master data -------------------------------------------------

  async meta(): Promise<DeploymentMeta> {
    const { data } = await api.get<DeploymentMeta>(BACKEND_CONFIG.paths.deployments.meta)
    return data
  },

  async courseCodes(): Promise<CourseCode[]> {
    const { data } = await api.get<CourseCode[]>(
      BACKEND_CONFIG.paths.deployments.courseCodes,
    )
    return data
  },

  async previewRepoName(params: {
    category: string
    scheme: string
    app_name: string
    year: number
    course_code?: string | null
  }): Promise<RepoNamePreview> {
    const { data } = await api.get<RepoNamePreview>(
      BACKEND_CONFIG.paths.deployments.repoNamePreview,
      { params },
    )
    return data
  },

  // ----- List & detail ------------------------------------------------

  async list(status?: string): Promise<DeploymentProject[]> {
    const { data } = await api.get<DeploymentProject[]>(
      BACKEND_CONFIG.paths.deployments.list,
      { params: status ? { status } : {} },
    )
    return data
  },

  async get(id: string): Promise<DeploymentProject> {
    const { data } = await api.get<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.detail(id),
    )
    return data
  },

  // ----- Tahap 1 ------------------------------------------------------

  async create(payload: Stage1Payload): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.list,
      payload,
    )
    return data
  },

  async update(id: string, payload: Stage1UpdatePayload): Promise<DeploymentProject> {
    const { data } = await api.put<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.detail(id),
      payload,
    )
    return data
  },

  async submitStage1(id: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.submitStage1(id),
    )
    return data
  },

  async approve(id: string, note?: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.approve(id),
      { note: note ?? null },
    )
    return data
  },

  async reject(id: string, reason: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.reject(id),
      { reason },
    )
    return data
  },

  // ----- Tahap 2 ------------------------------------------------------

  async saveStage2(id: string, payload: Stage2Payload): Promise<DeploymentProject> {
    const { data } = await api.put<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.stage2(id),
      payload,
    )
    return data
  },

  async submitStage2(id: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.submitStage2(id),
    )
    return data
  },

  // ----- Env ----------------------------------------------------------

  async listEnv(id: string): Promise<DeploymentEnvVar[]> {
    const { data } = await api.get<DeploymentEnvVar[]>(
      BACKEND_CONFIG.paths.deployments.env(id),
    )
    return data
  },

  async setEnv(
    id: string,
    key: string,
    value: string,
    isPrivate = true,
  ): Promise<DeploymentEnvVar[]> {
    const { data } = await api.put<DeploymentEnvVar[]>(
      BACKEND_CONFIG.paths.deployments.envKey(id, key),
      null,
      { params: { value, is_private: isPrivate } },
    )
    return data
  },

  async deleteEnv(id: string, key: string): Promise<DeploymentEnvVar[]> {
    const { data } = await api.delete<DeploymentEnvVar[]>(
      BACKEND_CONFIG.paths.deployments.envKey(id, key),
    )
    return data
  },

  async envVersions(id: string): Promise<DeploymentEnvVersion[]> {
    const { data } = await api.get<DeploymentEnvVersion[]>(
      BACKEND_CONFIG.paths.deployments.envVersions(id),
    )
    return data
  },

  // ----- Anggota -------------------------------------------------------

  async addMember(id: string, userId: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.members(id),
      { user_id: userId },
    )
    return data
  },

  async removeMember(id: string, userId: string): Promise<DeploymentProject> {
    const { data } = await api.delete<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.member(id, userId),
    )
    return data
  },

  // ----- Perpanjangan ---------------------------------------------------

  async listExtensions(id: string): Promise<DeploymentExtension[]> {
    const { data } = await api.get<DeploymentExtension[]>(
      BACKEND_CONFIG.paths.deployments.extensions(id),
    )
    return data
  },

  async requestExtension(
    id: string,
    days: number,
    reason: string,
  ): Promise<DeploymentExtension> {
    const { data } = await api.post<DeploymentExtension>(
      BACKEND_CONFIG.paths.deployments.extensions(id),
      { days, reason },
    )
    return data
  },

  async decideExtension(
    extensionId: string,
    decision: "approved" | "rejected",
    note?: string,
  ): Promise<DeploymentExtension> {
    const { data } = await api.post<DeploymentExtension>(
      BACKEND_CONFIG.paths.deployments.extensionDecision(extensionId),
      { decision, note: note ?? null },
    )
    return data
  },

  // ----- Health & audit -------------------------------------------------

  async health(id: string): Promise<DeploymentHealth> {
    const { data } = await api.get<DeploymentHealth>(
      BACKEND_CONFIG.paths.deployments.health(id),
    )
    return data
  },

  async approvals(id: string): Promise<DeploymentApproval[]> {
    const { data } = await api.get<DeploymentApproval[]>(
      BACKEND_CONFIG.paths.deployments.approvals(id),
    )
    return data
  },

  async audit(id: string): Promise<DeploymentAuditLog[]> {
    const { data } = await api.get<DeploymentAuditLog[]>(
      BACKEND_CONFIG.paths.deployments.audit(id),
    )
    return data
  },

  // ----- Admin -----------------------------------------------------------

  async deploy(id: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.adminDeploy(id),
    )
    return data
  },

  async suspend(id: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.adminSuspend(id),
    )
    return data
  },

  /** Hapus proyek (admin). Resource eksternal tidak ikut terhapus. */
  async remove(id: string): Promise<{ deleted: boolean; repo_name?: string | null }> {
    const { data } = await api.delete<{ deleted: boolean; repo_name?: string | null }>(
      BACKEND_CONFIG.paths.deployments.adminDelete(id),
    )
    return data
  },

  /** Hapus proyek milik sendiri (hanya draft/ditolak). */
  async removeOwn(id: string): Promise<{ deleted: boolean; repo_name?: string | null }> {
    const { data } = await api.delete<{ deleted: boolean; repo_name?: string | null }>(
      BACKEND_CONFIG.paths.deployments.detail(id),
    )
    return data
  },

  async archive(id: string): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.adminArchive(id),
    )
    return data
  },

  async setAlwaysActive(id: string, active: boolean): Promise<DeploymentProject> {
    const { data } = await api.post<DeploymentProject>(
      BACKEND_CONFIG.paths.deployments.adminAlwaysActive(id),
      null,
      { params: { active } },
    )
    return data
  },

  async importCourseCodes(file: File): Promise<{
    success_rows: number
    failed_rows: number
    errors: { row: number; reason: string }[]
  }> {
    const form = new FormData()
    form.append("file", file)
    const { data } = await api.post<{
      success_rows: number
      failed_rows: number
      errors: { row: number; reason: string }[]
    }>(BACKEND_CONFIG.paths.deployments.adminCourseCodesImport, form, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    return data
  },

  async syncApp(id: string): Promise<{ ok: boolean; app_slug: string | null }> {
    const { data } = await api.post<{ ok: boolean; app_slug: string | null }>(
      BACKEND_CONFIG.paths.deployments.adminSyncApp(id),
    )
    return data
  },

  async provision(id: string): Promise<{ ok: boolean; results: Record<string, unknown> }> {
    const { data } = await api.post<{ ok: boolean; results: Record<string, unknown> }>(
      BACKEND_CONFIG.paths.deployments.adminProvision(id),
    )
    return data
  },

  async searchUsers(params: {
    q?: string
    role?: string
  }): Promise<DeploymentUserSearchResult[]> {
    const { data } = await api.get<DeploymentUserSearchResult[]>(
      BACKEND_CONFIG.paths.deployments.userSearch,
      { params },
    )
    return data
  },

  async credentials(id: string): Promise<ProjectCredentials> {
    const { data } = await api.get<ProjectCredentials>(
      BACKEND_CONFIG.paths.deployments.credentials(id),
    )
    return data
  },

  async rotateCredentials(
    id: string,
    payload: { rotate_db_password?: boolean; rotate_storage_key?: boolean },
  ): Promise<ProjectCredentials> {
    const { data } = await api.put<ProjectCredentials>(
      BACKEND_CONFIG.paths.deployments.credentials(id),
      payload,
    )
    return data
  },

  async portainerEndpoints(): Promise<PortainerEndpoint[]> {
    const { data } = await api.get<{ endpoints: PortainerEndpoint[] }>(
      BACKEND_CONFIG.paths.deployments.adminPortainerEndpoints,
    )
    return data.endpoints
  },

  async integrations(): Promise<Record<string, boolean>> {
    const { data } = await api.get<Record<string, boolean>>(
      BACKEND_CONFIG.paths.deployments.adminIntegrations,
    )
    return data
  },

  async config(): Promise<DeploymentConfig> {
    const { data } = await api.get<DeploymentConfig>(
      BACKEND_CONFIG.paths.deployments.adminConfig,
    )
    return data
  },

  async updateConfig(
    payload: DeploymentConfigPayload,
  ): Promise<DeploymentConfig> {
    const { data } = await api.put<DeploymentConfig>(
      BACKEND_CONFIG.paths.deployments.adminConfig,
      payload,
    )
    return data
  },
}
