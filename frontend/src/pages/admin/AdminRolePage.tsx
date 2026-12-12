/**
 * @pages/admin/AdminRolePage
 *
 * Halaman manajemen peran (Role). Menampilkan tabel daftar peran dengan
 * fitur:
 *   - Pencarian (code / name / description)
 *   - Tambah peran baru
 *   - Edit peran
 *   - Hapus peran (dengan konfirmasi)
 *
 * Backend:
 *   GET    /api/admin/roles
 *   POST   /api/admin/roles
 *   PUT    /api/admin/roles/{id}
 *   DELETE /api/admin/roles/{id}
 *
 * Endpoint ini dilindungi Keycloak (SINF_Role_SysAdmin). Error 403/401 dari
 * backend ditampilkan apa adanya di toast/inline-message.
 */

import { useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  useAdminRoles,
  useDeleteRole,
} from "@/api/hooks"
import { RoleFormDialog } from "./components/RoleFormDialog"
import { ConfirmDialog } from "./components/ConfirmDialog"
import type { Role } from "@/api/endpoints/admin.service"

export default function AdminRolePage() {
  const rolesQ = useAdminRoles()
  const deleteMut = useDeleteRole()

  const [search, setSearch] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Role | null>(null)
  const [confirmTarget, setConfirmTarget] = useState<Role | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const all = rolesQ.data ?? []
    if (!q) return all
    return all.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q),
    )
  }, [rolesQ.data, search])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(role: Role) {
    setEditing(role)
    setFormOpen(true)
  }

  async function handleDelete() {
    if (!confirmTarget) return
    setErrorMsg(null)
    try {
      await deleteMut.mutateAsync(confirmTarget.id)
      setConfirmTarget(null)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrorMsg(body?.detail ?? "Gagal menghapus peran.")
      } else {
        setErrorMsg("Gagal menghapus peran.")
      }
    }
  }

  const isError = rolesQ.isError
  const errorDetail =
    rolesQ.error instanceof AxiosError
      ? (rolesQ.error.response?.data as { detail?: string } | undefined)?.detail
      : undefined

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" /> Daftar Peran
              </CardTitle>
              <CardDescription>
                {rolesQ.isLoading
                  ? "Memuat peran..."
                  : `${filtered.length} dari ${(rolesQ.data ?? []).length} peran ditampilkan.`}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Cari peran..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8 h-8 w-56"
                />
              </div>
              <Button onClick={openCreate} size="sm" className="gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                Tambah Peran
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isError ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              <div className="flex items-start gap-2">
                <TriangleAlert className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium">Gagal memuat daftar peran.</p>
                  <p className="text-xs mt-0.5">
                    {errorDetail ?? "Periksa koneksi Anda atau hubungi admin."}
                  </p>
                </div>
              </div>
            </div>
          ) : rolesQ.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-12 rounded-md bg-muted/40 animate-pulse" />
              ))}
            </div>
          ) : (rolesQ.data ?? []).length === 0 ? (
            <div className="rounded-md border border-dashed p-8 text-center">
              <ShieldCheck className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                Belum ada peran yang terdaftar di sistem.
              </p>
              <Button onClick={openCreate} size="sm" className="mt-3 gap-1.5">
                <Plus className="h-3.5 w-3.5" /> Tambah Peran Pertama
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
              Tidak ada peran yang cocok dengan "{search}".
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-3 font-semibold">Nama</th>
                    <th className="py-2 pr-3 font-semibold">Kode</th>
                    <th className="py-2 pr-3 font-semibold">Deskripsi</th>
                    <th className="py-2 pr-3 font-semibold">Klaim</th>
                    <th className="py-2 pr-3 font-semibold">Keycloak Group</th>
                    <th className="py-2 pr-0 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr
                      key={r.id}
                      className="border-b last:border-b-0 hover:bg-muted/30 transition-colors"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-medium">{r.name}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {r.code}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 max-w-[280px]">
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {r.description || "—"}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        {r.is_self_claimable ? (
                          <Badge
                            variant="secondary"
                            className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-transparent"
                          >
                            Self-claim
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[10px] text-muted-foreground"
                          >
                            Perlu approval
                          </Badge>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        {r.keycloak_group_id ? (
                          <code className="text-[10px] text-muted-foreground font-mono">
                            {r.keycloak_group_id.slice(0, 8)}…
                          </code>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-0">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => openEdit(r)}
                            title="Edit peran"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setConfirmTarget(r)}
                            title="Hapus peran"
                            className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {errorMsg && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </CardContent>
      </Card>

      <RoleFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
      />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
        title="Hapus Peran?"
        description={
          confirmTarget ? (
            <>
              Peran <span className="font-medium">{confirmTarget.name}</span> (
              <code className="text-[11px] font-mono">{confirmTarget.code}</code>)
              akan dihapus. Tindakan ini tidak dapat dibatalkan.
            </>
          ) : null
        }
        pending={deleteMut.isPending}
        onConfirm={handleDelete}
      />
    </>
  )
}