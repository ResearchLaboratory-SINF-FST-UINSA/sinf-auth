/**
 * @api/endpoints/management.service
 *
 * Service khusus endpoint manajemen pengguna. Dipakai oleh halaman
 * /admin/users (SysAdmin) dan /manage/users (Kaprodi/KetuaLab) — BE yang
 * melakukan filtering scope, FE hanya menampilkan apa yang dikirim.
 *
 * Skema payload selaras dengan
 * `backend/app/modules/users/management_router.py` dan
 * `backend/app/modules/users/schemas.py`.
 */

import { api } from "../client"
import { BACKEND_CONFIG } from "../config"

// ======================================================================
// TYPES — selaras dengan backend serializers.
// ======================================================================

export interface StudentProfileSummary {
  nim: string
  study_program: string
  batch_year: number
}

export interface EmployeeProfileSummary {
  nip: string | null
  nidn: string | null
  type: string // Dosen | Laboran | Staf
  department: string
}

export interface ManagementUser {
  id: string
  username: string
  email: string
  full_name: string
  phone: string | null
  user_type: string
  status: string
  is_email_verified: boolean
  created_at?: number
  student_profile: StudentProfileSummary | null
  employee_profile: EmployeeProfileSummary | null
}

export interface ManagementScope {
  scope: "admin" | "ketua_prodi" | "ketua_lab" | "none"
  managed_scope?: string | null
  managed_lab?: string | null
}

export interface ManagementListResponse {
  items: ManagementUser[]
  total: number
  limit: number
  offset: number
  scope: ManagementScope["scope"]
  managed_scope?: string | null
  managed_lab?: string | null
}

export interface ListUsersParams {
  q?: string
  limit?: number
  offset?: number
}

export interface UpsertStudentProfilePayload {
  nim: string
  study_program: string
  batch_year: number
}

export interface UpsertEmployeeProfilePayload {
  nip: string | null
  nidn: string | null
  type: string
  department: string
}

// ======================================================================
// SERVICE
// ======================================================================

export const managementService = {
  listUsers: async (params: ListUsersParams = {}): Promise<ManagementListResponse> => {
    const { data } = await api.get<ManagementListResponse>(
      BACKEND_CONFIG.paths.management.list,
      { params },
    )
    return data
  },

  getUser: async (userId: string): Promise<ManagementUser> => {
    const { data } = await api.get<ManagementUser>(
      BACKEND_CONFIG.paths.management.user(userId),
    )
    return data
  },

  updateStudentProfile: async (
    userId: string,
    payload: UpsertStudentProfilePayload,
  ): Promise<{ message: string }> => {
    const { data } = await api.put<{ message: string }>(
      BACKEND_CONFIG.paths.management.studentProfile(userId),
      payload,
    )
    return data
  },

  updateEmployeeProfile: async (
    userId: string,
    payload: UpsertEmployeeProfilePayload,
  ): Promise<{ message: string }> => {
    const { data } = await api.put<{ message: string }>(
      BACKEND_CONFIG.paths.management.employeeProfile(userId),
      payload,
    )
    return data
  },
}
