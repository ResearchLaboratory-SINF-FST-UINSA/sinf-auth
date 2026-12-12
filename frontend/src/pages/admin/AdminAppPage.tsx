/**
 * @pages/admin/AdminAppPage
 *
 * Halaman manajemen aplikasi eksternal. Menampilkan grid/tile daftar
 * aplikasi dengan fitur:
 *   - Tambah aplikasi baru
 *   - Edit aplikasi
 *   - Hapus aplikasi
 *   - Kelola akses peran (assign role ke aplikasi)
 *
 * Backend:
 *   GET    /api/admin/apps
 *   POST   /api/admin/apps
 *   PUT    /api/admin/apps/{id}
 *   DELETE /api/admin/apps/{id}
 *   PUT    /api/admin/apps/{id}/roles
 */

import { useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  AppWindow,
  ExternalLink,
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
  useAdminApps,
  useDeleteApp,
} from "@/api/hooks"
import { AppFormDialog } from "./components/AppFormDialog"
import { AssignRolesDialog } from "./components/AssignRolesDialog"
import { ConfirmDialog } from "./components/ConfirmDialog"
import type { ExternalApplication } from "@/api/endpoints/admin.service"
type FilterStatus = "all" | "active" | "inactive"

export default function AdminAppPage() {
  const appsQ = useAdminApps()
  const deleteMut = useDeleteApp()

  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<FilterStatus>("all")
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ExternalApplication | null>(null)
  const [assignTarget, setAssignTarget] =
    useState<ExternalApplication | null>(null)
  const [confirmTarget, setConfirmTarget] =
    useState<ExternalApplication | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let all = appsQ.data ?? []
    if (filter === "active") all = all.filter((a) => a.is_active)
    else if (filter === "inactive") all = all.filter((a) => !a.is_active)
    if (!q) return all
    return all.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.app_url.toLowerCase().includes(q),
    )
  }, [appsQ.data, search, filter])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(app: ExternalApplication) {
    setEditing(app)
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
        setErrorMsg(body?.detail ?? "Gagal menghapus aplikasi.")
      } else {
        setErrorMsg("Gagal menghapus aplikasi.")
      }
    }
  }

  const isError = appsQ.isError
  const errorDetail =
    appsQ.error instanceof AxiosError
      ? (appsQ.error.response?.data as { detail?: string } | undefined)?.detail
      : undefined

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AppWindow className="h-4 w-4" /> Daftar Aplikasi
              </CardTitle>
              <CardDescription>
                {appsQ.isLoading
                  ? "Memuat aplikasi..."
                  : `${filtered.length} dari ${(appsQ.data ?? []).length} aplikasi ditampilkan.`}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
                {(["all", "active", "inactive"] as FilterStatus[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setFilter(s)}
                    className={`px-2.5 h-7 rounded-sm font-medium transition-colors ${
                      filter === s
                        ? "bg-background shadow-sm text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {s === "all" ? "Semua" : s === "active" ? "Aktif" : "Non-aktif"}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Cari aplikasi..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8 h-8 w-56"
                />
              </div>
              <Button onClick={openCreate} size="sm" className="gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                Tambah Aplikasi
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
                  <p className="font-medium">Gagal memuat daftar aplikasi.</p>
                  <p className="text-xs mt-0.5">
                    {errorDetail ?? "Periksa koneksi Anda atau hubungi admin."}
                  </p>
                </div>
              </div>
            </div>
          ) : appsQ.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-40 rounded-md bg-muted/40 animate-pulse" />
              ))}
            </div>
          ) : (appsQ.data ?? []).length === 0 ? (
            <div className="rounded-md border border-dashed p-8 text-center">
              <AppWindow className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                Belum ada aplikasi eksternal yang terdaftar.
              </p>
              <Button onClick={openCreate} size="sm" className="mt-3 gap-1.5">
                <Plus className="h-3.5 w-3.5" /> Tambah Aplikasi Pertama
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
              Tidak ada aplikasi yang cocok dengan filter saat ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filtered.map((app) => (
                <AppTile
                  key={app.id}
                  app={app}
                  onEdit={() => openEdit(app)}
                  onDelete={() => setConfirmTarget(app)}
                  onAssignRoles={() => setAssignTarget(app)}
                />
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </CardContent>
      </Card>

      <AppFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
      />

      <AssignRolesDialog
        open={Boolean(assignTarget)}
        onOpenChange={(open) => !open && setAssignTarget(null)}
        app={assignTarget}
      />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
        title="Hapus Aplikasi?"
        description={
          confirmTarget ? (
            <>
              Aplikasi <span className="font-medium">{confirmTarget.name}</span>{" "}
              (<code className="text-[11px] font-mono">{confirmTarget.slug}</code>)
              akan dihapus. Semua asosiasi peran untuk aplikasi ini juga akan
              terhapus. Tindakan ini tidak dapat dibatalkan.
            </>
          ) : null
        }
        pending={deleteMut.isPending}
        onConfirm={handleDelete}
      />
    </>
  )
}

interface AppTileProps {
  app: ExternalApplication
  onEdit: () => void
  onDelete: () => void
  onAssignRoles: () => void
}

function AppTile({ app, onEdit, onDelete, onAssignRoles }: AppTileProps) {
  const roleCount = app.allowed_roles?.length ?? 0
  const previewRoles = (app.allowed_roles ?? []).slice(0, 3)
  const moreRoles = roleCount - previewRoles.length

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4 space-y-3">
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className="h-12 w-12 rounded-lg bg-primary/10 flex items-center justify-center overflow-hidden border shrink-0">
            {app.icon_url ? (
              <img
                src={app.icon_url}
                alt={app.name}
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = "none"
                }}
              />
            ) : (
              <AppWindow className="h-6 w-6 text-primary" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="font-medium truncate">{app.name}</p>
              {app.is_active ? (
                <Badge
                  variant="secondary"
                  className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-transparent shrink-0"
                >
                  Aktif
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="text-[10px] text-muted-foreground shrink-0"
                >
                  Non-aktif
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground font-mono truncate">
              {app.slug}
            </p>
          </div>
        </div>

        {/* URL */}
        <a
          href={app.app_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline truncate max-w-full"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate">{app.app_url}</span>
        </a>

        {/* Roles */}
        <div className="rounded-md border bg-muted/20 px-2.5 py-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Akses Peran
            </span>
            <Badge variant="outline" className="text-[10px]">
              {roleCount}
            </Badge>
          </div>
          {roleCount === 0 ? (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Belum ada peran yang diizinkan.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {previewRoles.map((m) => (
                <Badge
                  key={m.id}
                  variant="secondary"
                  className="text-[10px] font-normal"
                >
                  {m.role.code.replace(/^SINF_Role_/, "")}
                </Badge>
              ))}
              {moreRoles > 0 && (
                <Badge variant="outline" className="text-[10px]">
                  +{moreRoles}
                </Badge>
              )}
            </div>
          )}
        </div>

        {/* Health */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
            Health Check
          </span>
          {app.health_enabled !== false ? (
            <Badge
              variant="secondary"
              className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-transparent"
            >
              Aktif
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              Non-aktif
            </Badge>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between gap-1 pt-1 border-t">
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <span>Order: {app.display_order}</span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              onClick={onAssignRoles}
              className="gap-1 text-primary"
              title="Atur peran yang boleh akses"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Akses
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onEdit}
              title="Edit aplikasi"
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onDelete}
              title="Hapus aplikasi"
              className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}