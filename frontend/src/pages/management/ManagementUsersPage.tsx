/**
 * @pages/management/ManagementUsersPage
 *
 * Halaman manajemen pengguna. Dipakai oleh SysAdmin (via /admin/users)
 * dan KetuaProdi/KetuaLaboratorium (via /manage/users).
 *
 * Backend:
 *   GET  /api/users/management/list?q=&limit=&offset=
 *   GET  /api/users/management/{user_id}
 *   PUT  /api/users/management/{user_id}/profile/student
 *   PUT  /api/users/management/{user_id}/profile/employee
 *
 * Backend sudah menyaring user berdasarkan scope caller (admin / kaprodi /
 * ketua_lab). FE hanya menampilkan apa yang dikirim. 403 akan dilempar
 * kalau caller tidak punya scope — ditampilkan sebagai pesan error.
 */

import { useEffect, useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  Pencil,
  Search,
  ShieldAlert,
  TriangleAlert,
  Users,
} from "lucide-react"

import { PageHeader } from "@/components/PageHeader"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

import { useManagementUsers } from "@/api/hooks"
import { useAppName } from "@/components/providers/SettingsProvider"
import { UserProfileDialog } from "./components/UserProfileDialog"
import { readAuthRoles, describeManagementScope } from "@/lib/permissions"
import type { ManagementUser } from "@/api/endpoints/management.service"

export default function ManagementUsersPage() {
  const appName = useAppName()
  const userRoles = useMemo(() => readAuthRoles().all, [])
  const scope = useMemo(() => describeManagementScope(userRoles), [userRoles])

  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [editingUserId, setEditingUserId] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  // Debounce 300ms supaya tidak hit BE setiap ketukan.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  const listQ = useManagementUsers({
    q: search || undefined,
    limit: 50,
  })

  const items = listQ.data?.items ?? []
  const total = listQ.data?.total ?? 0
  const scopeFromServer = listQ.data?.scope

  function openEdit(user: ManagementUser) {
    setEditingUserId(user.id)
    setDialogOpen(true)
  }

  const isForbidden =
    listQ.error instanceof AxiosError &&
    (listQ.error.response?.status === 403 || listQ.error.response?.status === 401)

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Manajemen Pengguna" },
        ]}
        title="Manajemen Pengguna"
        description={
          scopeFromServer === "admin" || scope.scope === "admin"
            ? "Anda login sebagai Admin — semua pengguna ditampilkan."
            : scopeFromServer === "ketua_prodi"
              ? `Anda login sebagai Ketua Program Studi — menampilkan pengguna untuk ${listQ.data?.managed_scope ?? "scope Anda"}.`
              : scopeFromServer === "ketua_lab"
                ? `Anda login sebagai Ketua Laboratorium — menampilkan pengguna untuk ${listQ.data?.managed_lab ?? "scope Anda"}.`
                : "Hanya SysAdmin, KetuaProdi, atau KetuaLaboratorium yang dapat membuka halaman ini."
        }
      />

      {isForbidden ? (
        <Card className="border-red-200/60 dark:border-red-900/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-600">
              <ShieldAlert className="h-4 w-4" /> Akses Ditolak
            </CardTitle>
            <CardDescription>
              Anda tidak memiliki wewenang untuk halaman manajemen pengguna.
              Hubungi admin sistem jika Anda merasa ini keliru.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4" /> Daftar Pengguna
                </CardTitle>
                <CardDescription>
                  {listQ.isLoading
                    ? "Memuat pengguna..."
                    : `${items.length} dari ${total} pengguna ditampilkan.`}
                </CardDescription>
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Cari nama, username, atau email..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="pl-8 h-8 w-72"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {listQ.isError && !isForbidden ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
                <div className="flex items-start gap-2">
                  <TriangleAlert className="h-4 w-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium">Gagal memuat daftar pengguna.</p>
                    <p className="text-xs mt-0.5">
                      {(() => {
                        const e = listQ.error
                        if (e instanceof AxiosError) {
                          const body = e.response?.data as
                            | { detail?: string }
                            | undefined
                          return body?.detail ?? "Periksa koneksi Anda."
                        }
                        return "Periksa koneksi Anda."
                      })()}
                    </p>
                  </div>
                </div>
              </div>
            ) : listQ.isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-12 rounded-md bg-muted/40 animate-pulse"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-md border border-dashed p-8 text-center">
                <Users className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-sm text-muted-foreground">
                  {search
                    ? `Tidak ada pengguna yang cocok dengan "${search}".`
                    : "Belum ada pengguna yang ditampilkan untuk scope Anda."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 pr-3 font-semibold">Nama</th>
                      <th className="py-2 pr-3 font-semibold">Username</th>
                      <th className="py-2 pr-3 font-semibold">Email</th>
                      <th className="py-2 pr-3 font-semibold">Tipe</th>
                      <th className="py-2 pr-3 font-semibold">Prodi/Departemen</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 pr-0 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((u) => (
                      <tr
                        key={u.id}
                        className="border-b last:border-b-0 hover:bg-muted/30 transition-colors"
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{u.full_name}</div>
                          {!u.is_email_verified && (
                            <p className="text-[10px] text-amber-600">
                              Email belum diverifikasi
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <code className="text-[11px] font-mono text-muted-foreground">
                            {u.username}
                          </code>
                        </td>
                        <td className="py-2.5 pr-3 max-w-[220px] truncate">
                          <span className="text-xs">{u.email}</span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <UserTypeBadge user={u} />
                        </td>
                        <td className="py-2.5 pr-3 max-w-[200px] truncate">
                          <span className="text-xs">
                            {u.student_profile?.study_program ||
                              u.employee_profile?.department ||
                              "—"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusBadge status={u.status} />
                        </td>
                        <td className="py-2.5 pr-0">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => openEdit(u)}
                              title="Lihat & edit profil"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <UserProfileDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditingUserId(null)
        }}
        userId={editingUserId}
      />
    </div>
  )
}

function UserTypeBadge({ user }: { user: ManagementUser }) {
  if (user.student_profile) {
    return (
      <Badge
        variant="secondary"
        className="text-[10px] bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border-transparent"
      >
        Mahasiswa
      </Badge>
    )
  }
  if (user.employee_profile) {
    const t = user.employee_profile.type
    return (
      <Badge
        variant="secondary"
        className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-transparent"
      >
        {t}
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="text-[10px] text-muted-foreground">
      —
    </Badge>
  )
}

function StatusBadge({ status }: { status: string }) {
  if (status === "ACTIVE") {
    return (
      <Badge
        variant="secondary"
        className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-transparent"
      >
        Aktif
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="text-[10px] text-muted-foreground">
      {status}
    </Badge>
  )
}
