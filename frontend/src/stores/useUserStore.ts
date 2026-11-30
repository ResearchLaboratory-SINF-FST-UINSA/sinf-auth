/**
 * useUserStore
 * ------------
 * Backward-compatible facade di atas API hooks.
 * Pages pakai hook ini seperti biasa — semua state + CRUD
 * sekarang lewat backend Go Fiber, bukan localStorage.
 *
 * Field translation:
 *   - `status_id` di FE = status_code ("ACTIVE"/"INACTIVE"/dst) untuk
 *     konsistensi dengan UI badge yang saat ini ber-asumsi pada kode
 *     string. Backend menyimpan status_id sebagai UUID dan menyediakan
 *     `status_code` lewat join — kita salin ke `status_id` supaya
 *     halaman tidak perlu diubah.
 *   - `gender` dibiarkan string (sesuai backend) — FE form sudah pilih
 *     "" | "L" | "P" saja.
 *
 * Server-side pagination: hook menerima `params` (page, page_size).
 */

import { useMemo } from "react"
import type { PageQuery, User } from "@/api/endpoints/api.service"
import {
  useCreateUser,
  useDeleteUser,
  useUpdateUser,
  useUsers,
} from "@/api/hooks"

type CoerceNullable<T> = {
  [K in keyof T]: null extends T[K] ? Exclude<T[K], null> | undefined : T[K]
}

export type UserItem = CoerceNullable<User> & {
  status_id?: string
}

function toFE(u: User): UserItem {
  const {
    status_code,
    status_id,
    first_name,
    last_name,
    gender,
    birth_date,
    phone,
    address,
    year_enrolled,
    avatar_url,
    institution,
    institution_id,
    status_name,
    ...rest
  } = u
  return {
    ...rest,
    first_name: first_name ?? undefined,
    last_name: last_name ?? undefined,
    gender: gender ?? undefined,
    birth_date: birth_date ?? undefined,
    phone: phone ?? undefined,
    address: address ?? undefined,
    year_enrolled: year_enrolled ?? undefined,
    avatar_url: avatar_url ?? undefined,
    institution: institution ?? undefined,
    institution_id: institution_id ?? undefined,
    status_name: status_name ?? undefined,
    status_id: status_code ?? (status_id ?? undefined),
  }
}

export function useUserStore(params?: PageQuery) {
  const q = useUsers(params)
  const createM = useCreateUser()
  const updateM = useUpdateUser()
  const deleteM = useDeleteUser()

  return useMemo(
    () => ({
      users: (q.data?.data ?? []).map(toFE),
      total: q.data?.total ?? 0,
      totalPage: q.data?.totalPage ?? 1,
      isLoading: q.isLoading,
      isError: q.isError,
      refetch: () => q.refetch(),
      addUser: (data: Omit<UserItem, "id">) => createM.mutateAsync(data),
      updateUser: (id: string, data: Partial<UserItem>) =>
        updateM.mutateAsync({ id, data }),
      deleteUser: (id: string) => deleteM.mutateAsync(id),
    }),
    [q.data, q.isLoading, q.isError, q.refetch, createM, updateM, deleteM],
  )
}
