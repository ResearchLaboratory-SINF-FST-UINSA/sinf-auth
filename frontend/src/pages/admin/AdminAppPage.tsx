/**
 * @pages/admin/AdminAppPage
 *
 * Halaman manajemen aplikasi eksternal.
 *   - Tampilan Tabel (default): pilih banyak aplikasi, atur akses, aktif/nonaktif
 *     massal, dan ubah urutan dengan drag (saat tanpa filter/pencarian).
 *   - Tampilan Kartu: visual per aplikasi.
 *
 * Drag memakai pointer events + transisi CSS, sehingga baris lain bergeser
 * secara animasi selama drag dan baris yang dilepas meluncur ke posisi baru
 * sebelum urutan disimpan (display_order 1..N, hanya yang berubah dikirim).
 *
 * Backend:
 *   GET    /api/admin/apps
 *   POST   /api/admin/apps
 *   PUT    /api/admin/apps/{id}
 *   DELETE /api/admin/apps/{id}
 *   PUT    /api/admin/apps/{id}/roles
 */

import { useMemo, useRef, useState } from "react"
import { AxiosError } from "axios"
import {
  AppWindow,
  ExternalLink,
  GripVertical,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Rocket,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  X,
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
import { useAdminApps, useDeleteApp, useUpdateApp } from "@/api/hooks"
import { resolveAppVersion } from "@/lib/apps"
import { AppFormDialog } from "./components/AppFormDialog"
import { AssignRolesDialog } from "./components/AssignRolesDialog"
import { ConfirmDialog } from "./components/ConfirmDialog"
import type {
  AppUpdatePayload,
  ExternalApplication,
} from "@/api/endpoints/admin.service"

type ViewMode = "card" | "table"
type FilterStatus = "all" | "active" | "inactive"

interface BulkProgress {
  label: string
  done: number
  total: number
}

interface BulkJob {
  app: ExternalApplication
  payload: AppUpdatePayload
}

interface DragState {
  id: string
  /** Urutan id awal sebelum drag dimulai. */
  base: string[]
  startIndex: number
  startY: number
  rowH: number
  toIndex: number
  /** Pergeseran vertikal baris yang diseret (px). */
  dy: number
  /** true selama pointer masih ditekan; false saat animasi melepas. */
  live: boolean
}

const MAX_ROLE_PREVIEW = 3
const SETTLE_MS = 180
const SHIFT_TRANSITION = "transform 180ms cubic-bezier(0.2, 0, 0, 1)"

const FILTER_OPTIONS: { value: FilterStatus; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Non-aktif" },
]

function roleLabel(code: string) {
  return code.replace(/^SINF_Role_/, "")
}

function getErrorDetail(err: unknown): string | undefined {
  if (err instanceof AxiosError) {
    const detail = (err.response?.data as { detail?: unknown } | undefined)?.detail
    return typeof detail === "string" ? detail : undefined
  }
  return undefined
}

/** Bangun payload PUT lengkap dari data aplikasi saat ini, lalu timpa sebagian. */
function toPayload(
  app: ExternalApplication,
  patch: Partial<AppUpdatePayload> = {},
): AppUpdatePayload {
  return {
    name: app.name,
    slug: app.slug,
    app_url: app.app_url,
    icon_url: app.icon_url ?? null,
    host: app.host ?? null,
    port: app.port ?? null,
    subdomain: app.subdomain ?? null,
    display_order: app.display_order,
    is_active: app.is_active,
    version: app.version ?? null,
    short_description: app.short_description ?? null,
    full_description: app.full_description ?? null,
    manual_status: app.manual_status ?? null,
    status_message: app.status_message ?? null,
    health_enabled: app.health_enabled,
    health_url: app.health_url,
    health_path: app.health_path,
    health_timeout_ms: app.health_timeout_ms,
    ...patch,
  }
}

export default function AdminAppPage() {
  const appsQ = useAdminApps()
  const deleteMut = useDeleteApp()
  const updateMut = useUpdateApp()

  const [view, setView] = useState<ViewMode>("table")
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<FilterStatus>("all")
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ExternalApplication | null>(null)

  const [assignOpen, setAssignOpen] = useState(false)
  const [assignTargets, setAssignTargets] = useState<ExternalApplication[]>([])

  const [confirmDelete, setConfirmDelete] = useState<ExternalApplication | null>(null)
  const [deactivateTargets, setDeactivateTargets] = useState<ExternalApplication[] | null>(null)

  const [busy, setBusy] = useState<BulkProgress | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [orderPreview, setOrderPreview] = useState<string[] | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)

  const allApps = appsQ.data ?? []
  const byId = useMemo(() => new Map(allApps.map((a) => [a.id, a])), [allApps])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = allApps
    if (filter === "active") list = list.filter((a) => a.is_active)
    else if (filter === "inactive") list = list.filter((a) => !a.is_active)
    if (q) {
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.slug.toLowerCase().includes(q) ||
          a.app_url.toLowerCase().includes(q),
      )
    }
    return [...list].sort(
      (a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name),
    )
  }, [allApps, search, filter])

  // Drag urutan hanya bermakna jika daftar memuat semua aplikasi.
  const canReorder = view === "table" && filter === "all" && search.trim() === ""

  const tableApps: ExternalApplication[] =
    canReorder && orderPreview
      ? orderPreview.flatMap((id) => {
          const app = byId.get(id)
          return app ? [app] : []
        })
      : filtered

  const selectedApps = useMemo(
    () => allApps.filter((a) => selectedIds.has(a.id)),
    [allApps, selectedIds],
  )

  const filteredAllSelected =
    filtered.length > 0 && filtered.every((a) => selectedIds.has(a.id))
  const filteredSomeSelected = filtered.some((a) => selectedIds.has(a.id))
  const activeCount = allApps.filter((a) => a.is_active).length
  const isBusy = busy !== null

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (filteredAllSelected) filtered.forEach((a) => next.delete(a.id))
      else filtered.forEach((a) => next.add(a.id))
      return next
    })
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(app: ExternalApplication) {
    setEditing(app)
    setFormOpen(true)
  }

  function openAssign(apps: ExternalApplication[]) {
    if (apps.length === 0) return
    setAssignTargets(apps)
    setAssignOpen(true)
  }

  /** Jalankan update satu per satu. Mengembalikan jumlah yang gagal. */
  async function runBulk(label: string, jobs: BulkJob[]): Promise<number> {
    setErrorMsg(null)
    setBusy({ label, done: 0, total: jobs.length })
    const failed: string[] = []

    for (let i = 0; i < jobs.length; i++) {
      const { app, payload } = jobs[i]
      try {
        await updateMut.mutateAsync({ id: app.id, payload })
      } catch (err) {
        const detail = getErrorDetail(err) ?? "gagal"
        console.error(`[AdminApps] ${label}: ${app.name} (${app.id})`, err)
        failed.push(`${app.name} (${detail})`)
      }
      setBusy({ label, done: i + 1, total: jobs.length })
    }

    setBusy(null)
    if (failed.length > 0) {
      setErrorMsg(
        `${failed.length} dari ${jobs.length} aplikasi gagal diproses: ${failed.join("; ")}`,
      )
    }
    return failed.length
  }

  async function setActiveFor(apps: ExternalApplication[], isActive: boolean) {
    await runBulk(
      isActive ? "Mengaktifkan" : "Menonaktifkan",
      apps.map((app) => ({ app, payload: toPayload(app, { is_active: isActive }) })),
    )
  }

  async function confirmDeactivate() {
    if (!deactivateTargets) return
    const targets = deactivateTargets
    setDeactivateTargets(null)
    await setActiveFor(targets, false)
  }

  /** Simpan urutan baru: hanya aplikasi yang display_order-nya berubah. */
  async function saveOrder(ids: string[]) {
    setOrderPreview(ids)
    const jobs: BulkJob[] = []
    ids.forEach((id, index) => {
      const app = byId.get(id)
      const position = index + 1
      if (app && app.display_order !== position) {
        jobs.push({ app, payload: toPayload(app, { display_order: position }) })
      }
    })
    if (jobs.length > 0) await runBulk("Menyimpan urutan", jobs)
    setOrderPreview(null)
  }

  // ------------------------------------------------------------------
  // Drag urutan (pointer-based)
  // ------------------------------------------------------------------

  function updateDrag(next: DragState | null) {
    dragRef.current = next
    setDrag(next)
  }

  function handleDragStart(app: ExternalApplication, index: number, clientY: number, rowH: number) {
    updateDrag({
      id: app.id,
      base: tableApps.map((a) => a.id),
      startIndex: index,
      startY: clientY,
      rowH,
      toIndex: index,
      dy: 0,
      live: true,
    })
  }

  function handleDragMove(clientY: number) {
    const d = dragRef.current
    if (!d || !d.live) return
    const n = d.base.length
    const minDy = -d.startIndex * d.rowH
    const maxDy = (n - 1 - d.startIndex) * d.rowH
    const dy = Math.min(maxDy, Math.max(minDy, clientY - d.startY))
    const toIndex = d.startIndex + Math.round(dy / d.rowH)
    if (dy === d.dy && toIndex === d.toIndex) return
    updateDrag({ ...d, dy, toIndex })
  }

  function handleDragEnd() {
    const d = dragRef.current
    if (!d || !d.live) return
    if (d.toIndex === d.startIndex) {
      updateDrag(null)
      return
    }
    // Animasikan baris ke posisi akhirnya dulu, baru simpan urutan.
    updateDrag({ ...d, live: false, dy: (d.toIndex - d.startIndex) * d.rowH })
    const next = [...d.base]
    const [moved] = next.splice(d.startIndex, 1)
    next.splice(d.toIndex, 0, moved)
    window.setTimeout(() => {
      updateDrag(null)
      void saveOrder(next)
    }, SETTLE_MS)
  }

  async function handleDelete() {
    if (!confirmDelete) return
    setErrorMsg(null)
    try {
      await deleteMut.mutateAsync(confirmDelete.id)
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(confirmDelete.id)
        return next
      })
      setConfirmDelete(null)
    } catch (err) {
      setErrorMsg(getErrorDetail(err) ?? "Gagal menghapus aplikasi.")
    }
  }

  const isError = appsQ.isError
  const errorDetail = appsQ.error ? getErrorDetail(appsQ.error) : undefined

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
                  : `${filtered.length} dari ${allApps.length} aplikasi ditampilkan.`}
              </CardDescription>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
                <ViewToggleButton
                  active={view === "table"}
                  onClick={() => setView("table")}
                  icon={<List className="h-3.5 w-3.5" />}
                  label="Tabel"
                />
                <ViewToggleButton
                  active={view === "card"}
                  onClick={() => setView("card")}
                  icon={<LayoutGrid className="h-3.5 w-3.5" />}
                  label="Kartu"
                />
              </div>

              <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFilter(opt.value)}
                    className={`px-2.5 h-7 rounded-sm font-medium transition-colors ${
                      filter === opt.value
                        ? "bg-background shadow-sm text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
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

              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={activeCount === 0 || isBusy}
                onClick={() => setDeactivateTargets(allApps.filter((a) => a.is_active))}
              >
                <PowerOff className="h-3.5 w-3.5" />
                Nonaktifkan Semua
              </Button>

              <Button onClick={openCreate} size="sm" className="gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                Tambah Aplikasi
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {selectedApps.length > 0 && (
            <div className="flex items-center justify-between gap-3 flex-wrap rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
              <div className="text-sm">
                <span className="font-medium">{selectedApps.length} aplikasi dipilih</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => openAssign(selectedApps)}
                  disabled={isBusy}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Atur Akses ({selectedApps.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={isBusy || selectedApps.every((a) => a.is_active)}
                  onClick={() =>
                    void setActiveFor(selectedApps.filter((a) => !a.is_active), true)
                  }
                >
                  <Power className="h-3.5 w-3.5" />
                  Aktifkan
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={isBusy || selectedApps.every((a) => !a.is_active)}
                  onClick={() =>
                    setDeactivateTargets(selectedApps.filter((a) => a.is_active))
                  }
                >
                  <PowerOff className="h-3.5 w-3.5" />
                  Nonaktifkan
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1"
                  onClick={clearSelection}
                  disabled={isBusy}
                >
                  <X className="h-3.5 w-3.5" /> Batal pilih
                </Button>
              </div>
            </div>
          )}

          {view === "table" && (
            <p className="text-[11px] text-muted-foreground">
              {canReorder
                ? "Tarik ikon ⋮⋮ pada baris untuk mengubah urutan tampil di portal."
                : "Hapus pencarian dan filter untuk mengubah urutan dengan drag."}
            </p>
          )}

          {busy && (
            <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {busy.label}: {busy.done} dari {busy.total} aplikasi...
            </div>
          )}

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
            view === "card" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-40 rounded-md bg-muted/40 animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-12 rounded-md bg-muted/40 animate-pulse" />
                ))}
              </div>
            )
          ) : allApps.length === 0 ? (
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
          ) : view === "table" ? (
            <AppTable
              apps={tableApps}
              selectedIds={selectedIds}
              allSelected={filteredAllSelected}
              someSelected={filteredSomeSelected}
              canReorder={canReorder}
              disabled={isBusy}
              drag={drag}
              onToggle={toggleOne}
              onToggleAll={toggleAllFiltered}
              onAssign={(app) => openAssign([app])}
              onEdit={openEdit}
              onDelete={setConfirmDelete}
              onDragStart={handleDragStart}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filtered.map((app) => (
                <AppCard
                  key={app.id}
                  app={app}
                  selected={selectedIds.has(app.id)}
                  onToggle={() => toggleOne(app.id)}
                  onEdit={() => openEdit(app)}
                  onDelete={() => setConfirmDelete(app)}
                  onAssign={() => openAssign([app])}
                />
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </CardContent>
      </Card>

      <AppFormDialog open={formOpen} onOpenChange={setFormOpen} editing={editing} />

      <AssignRolesDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        apps={assignTargets}
        onSuccess={clearSelection}
      />

      <ConfirmDialog
        open={deactivateTargets !== null}
        onOpenChange={(open) => !open && setDeactivateTargets(null)}
        title="Nonaktifkan Aplikasi?"
        confirmLabel="Nonaktifkan"
        description={
          <>
            {deactivateTargets?.length ?? 0} aplikasi akan dinonaktifkan dan tidak
            tampil di portal launcher. Anda dapat mengaktifkannya kembali kapan saja.
          </>
        }
        pending={isBusy}
        onConfirm={confirmDeactivate}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        title="Hapus Aplikasi?"
        description={
          confirmDelete ? (
            <>
              Aplikasi <span className="font-medium">{confirmDelete.name}</span>{" "}
              (<code className="text-[11px] font-mono">{confirmDelete.slug}</code>)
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

// ======================================================================
// Komponen pendukung
// ======================================================================

function ViewToggleButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-sm text-xs font-medium transition-colors ${
        active
          ? "bg-background shadow-sm text-foreground"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

function Checkbox({
  checked,
  indeterminate = false,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: () => void
  label: string
  disabled?: boolean
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = indeterminate
      }}
      onChange={onChange}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      className="h-4 w-4 accent-primary cursor-pointer disabled:cursor-not-allowed"
    />
  )
}

function AppIcon({ app, size }: { app: ExternalApplication; size: "sm" | "md" }) {
  const box = size === "md" ? "h-12 w-12" : "h-8 w-8"
  const icon = size === "md" ? "h-6 w-6" : "h-4 w-4"
  return (
    <div
      className={`${box} rounded-lg bg-primary/10 flex items-center justify-center overflow-hidden border shrink-0`}
    >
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
        <AppWindow className={`${icon} text-primary`} />
      )}
    </div>
  )
}

/** Badge asal aplikasi: hasil App Deployment atau daftar manual. */
function SourceBadge({ app }: { app: ExternalApplication }) {
  const isDeployment = app.source === "deployment"
  return isDeployment ? (
    <Badge
      className="gap-1 text-[10px] border-transparent bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"
      title="Aplikasi dibuat oleh modul App Deployment"
    >
      <Rocket className="h-3 w-3" />
      Deployment
    </Badge>
  ) : (
    <Badge
      variant="secondary"
      className="text-[10px] border-transparent"
      title="Aplikasi didaftarkan manual oleh admin"
    >
      Manual
    </Badge>
  )
}

/** Endpoint aplikasi: URL publik, target lokal, dan status tunnel. */
function EndpointCell({ app }: { app: ExternalApplication }) {
  const target =
    app.host && app.port ? `${app.host}:${app.port}` : app.host ?? null
  return (
    <div className="min-w-0 text-[11px] leading-tight">
      {target && (
        <p className="truncate font-mono text-muted-foreground" title={target}>
          {target}
        </p>
      )}
      {app.subdomain && (
        <p className="truncate text-muted-foreground" title={app.subdomain}>
          {app.subdomain}
          {app.tunnel_status && app.tunnel_status !== "none" ? (
            <span
              className={
                app.tunnel_status === "active"
                  ? "ml-1 text-emerald-600 dark:text-emerald-400"
                  : "ml-1 text-amber-600 dark:text-amber-400"
              }
            >
              ({app.tunnel_status})
            </span>
          ) : null}
        </p>
      )}
      {!target && !app.subdomain && (
        <p className="text-muted-foreground">-</p>
      )}
    </div>
  )
}

function StatusBadge({ active }: { active: boolean }) {
  return active ? (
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
  )
}

/** Badge status manual yang disetel admin (maintenance / info). */
function ManualStatusBadge({ app }: { app: ExternalApplication }) {
  if (!app.manual_status) return null
  const isMaintenance = app.manual_status === "maintenance"
  return (
    <Badge
      className={
        isMaintenance
          ? "text-[10px] border-transparent bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
          : "text-[10px] border-transparent bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
      }
      title={app.status_message ?? undefined}
    >
      {isMaintenance ? "Maintenance" : "Info"}
    </Badge>
  )
}

function RoleBadges({ app }: { app: ExternalApplication }) {
  const roles = app.allowed_roles ?? []
  if (roles.length === 0) {
    return (
      <span className="text-[11px] text-amber-600 dark:text-amber-400">
        Belum ada peran
      </span>
    )
  }
  const preview = roles.slice(0, MAX_ROLE_PREVIEW)
  const more = roles.length - preview.length
  return (
    <div className="flex flex-wrap gap-1">
      {preview.map((m) => (
        <Badge key={m.id} variant="secondary" className="text-[10px] font-normal">
          {roleLabel(m.role.code)}
        </Badge>
      ))}
      {more > 0 && (
        <Badge variant="outline" className="text-[10px]">
          +{more}
        </Badge>
      )}
    </div>
  )
}

// ----------------------------------------------------------------------
// Tabel (dengan drag urutan)
// ----------------------------------------------------------------------

interface AppTableProps {
  apps: ExternalApplication[]
  selectedIds: Set<string>
  allSelected: boolean
  someSelected: boolean
  canReorder: boolean
  disabled: boolean
  drag: DragState | null
  onToggle: (id: string) => void
  onToggleAll: () => void
  onAssign: (app: ExternalApplication) => void
  onEdit: (app: ExternalApplication) => void
  onDelete: (app: ExternalApplication) => void
  onDragStart: (app: ExternalApplication, index: number, clientY: number, rowH: number) => void
  onDragMove: (clientY: number) => void
  onDragEnd: () => void
}

function AppTable({
  apps,
  selectedIds,
  allSelected,
  someSelected,
  canReorder,
  disabled,
  drag,
  onToggle,
  onToggleAll,
  onAssign,
  onEdit,
  onDelete,
  onDragStart,
  onDragMove,
  onDragEnd,
}: AppTableProps) {
  /** Pergeseran baris non-diseret agar ada ruang untuk baris yang diseret. */
  function shiftFor(index: number): number {
    if (!drag) return 0
    const { startIndex, toIndex, rowH } = drag
    if (toIndex > startIndex && index > startIndex && index <= toIndex) return -rowH
    if (toIndex < startIndex && index >= toIndex && index < startIndex) return rowH
    return 0
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className={`w-full text-sm ${drag ? "select-none" : ""}`}>
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr className="text-left">
            <th className="w-8 px-2 py-2" />
            <th className="w-10 px-3 py-2">
              <Checkbox
                label="Pilih semua aplikasi"
                checked={allSelected}
                indeterminate={someSelected && !allSelected}
                onChange={onToggleAll}
                disabled={disabled}
              />
            </th>
            <th className="px-3 py-2 font-medium">Aplikasi</th>
            <th className="px-3 py-2 font-medium">Sumber</th>
            <th className="px-3 py-2 font-medium">Endpoint / Tunnel</th>
            <th className="px-3 py-2 font-medium">Versi</th>
            <th className="px-3 py-2 font-medium">Peran yang Diizinkan</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Health</th>
            <th className="px-3 py-2 font-medium text-center">Urutan</th>
            <th className="px-3 py-2 font-medium text-right">Aksi</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {apps.map((app, index) => {
            const selected = selectedIds.has(app.id)
            const isDragged = drag?.id === app.id
            const shift = shiftFor(index)

            let transform: string | undefined
            let transition = SHIFT_TRANSITION
            if (isDragged && drag) {
              transform = `translateY(${drag.dy}px)`
              transition = drag.live ? "none" : SHIFT_TRANSITION
            } else if (shift !== 0) {
              transform = `translateY(${shift}px)`
            }

            return (
              <tr
                key={app.id}
                style={{ transform, transition, position: isDragged ? "relative" : undefined, zIndex: isDragged ? 10 : undefined }}
                className={`${
                  isDragged
                    ? "bg-background shadow-lg"
                    : selected
                      ? "bg-primary/5"
                      : "hover:bg-muted/30"
                }`}
              >
                <td className="px-2 py-2 text-muted-foreground">
                  <div
                    role="button"
                    aria-label={`Seret untuk mengubah urutan ${app.name}`}
                    onPointerDown={(e) => {
                      if (!canReorder || disabled) return
                      e.preventDefault()
                      e.currentTarget.setPointerCapture(e.pointerId)
                      const rowH = e.currentTarget.closest("tr")?.offsetHeight ?? 48
                      onDragStart(app, index, e.clientY, rowH)
                    }}
                    onPointerMove={(e) => onDragMove(e.clientY)}
                    onPointerUp={onDragEnd}
                    onPointerCancel={onDragEnd}
                    style={{ touchAction: "none" }}
                    className={`inline-flex items-center justify-center h-7 w-6 rounded ${
                      canReorder && !disabled
                        ? "cursor-grab active:cursor-grabbing hover:bg-muted"
                        : "opacity-30"
                    }`}
                  >
                    <GripVertical className="h-4 w-4" />
                  </div>
                </td>
                <td className="px-3 py-2">
                  <Checkbox
                    label={`Pilih ${app.name}`}
                    checked={selected}
                    onChange={() => onToggle(app.id)}
                    disabled={disabled}
                  />
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AppIcon app={app} size="sm" />
                    <div className="min-w-0">
                      <p className="font-medium truncate">{app.name}</p>
                      <p className="text-[11px] text-muted-foreground font-mono truncate">
                        {app.slug}
                      </p>
                      <a
                        href={app.app_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-[11px] text-blue-600 hover:underline truncate max-w-[280px]"
                        title={app.app_url}
                      >
                        {app.app_url}
                      </a>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2">
                  <SourceBadge app={app} />
                </td>
                <td className="px-3 py-2">
                  <EndpointCell app={app} />
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/50 px-1.5 py-0.5 text-[10px] font-mono font-medium leading-none text-muted-foreground">
                    {resolveAppVersion(app.version)}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <RoleBadges app={app} />
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <StatusBadge active={app.is_active} />
                    <ManualStatusBadge app={app} />
                  </div>
                </td>
                <td className="px-3 py-2">
                  {app.health_enabled !== false ? (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Aktif
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Non-aktif</span>
                  )}
                </td>
                <td className="px-3 py-2 text-center text-xs text-muted-foreground">
                  {canReorder ? index + 1 : app.display_order}
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => onAssign(app)}
                      disabled={disabled}
                      className="gap-1 text-primary"
                      title="Atur peran yang boleh akses"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Akses
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => onEdit(app)}
                      disabled={disabled}
                      title="Edit aplikasi"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => onDelete(app)}
                      disabled={disabled}
                      title="Hapus aplikasi"
                      className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ----------------------------------------------------------------------
// Kartu
// ----------------------------------------------------------------------

interface AppCardProps {
  app: ExternalApplication
  selected: boolean
  onToggle: () => void
  onEdit: () => void
  onDelete: () => void
  onAssign: () => void
}

function AppCard({ app, selected, onToggle, onEdit, onDelete, onAssign }: AppCardProps) {
  return (
    <Card className={`overflow-hidden transition-shadow ${selected ? "ring-2 ring-primary/60" : ""}`}>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start gap-3">
          <Checkbox label={`Pilih ${app.name}`} checked={selected} onChange={onToggle} />
          <AppIcon app={app} size="md" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="font-medium truncate">{app.name}</p>
              <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/50 px-1.5 py-0.5 text-[10px] font-mono font-medium leading-none text-muted-foreground">
                {resolveAppVersion(app.version)}
              </span>
              <StatusBadge active={app.is_active} />
              <SourceBadge app={app} />
            </div>
            <p className="text-[11px] text-muted-foreground font-mono truncate">
              {app.slug}
            </p>
            {app.short_description && (
              <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                {app.short_description}
              </p>
            )}
          </div>
        </div>

        <a
          href={app.app_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline truncate max-w-full"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate">{app.app_url}</span>
        </a>

        <EndpointCell app={app} />

        <div className="rounded-md border bg-muted/20 px-2.5 py-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Akses Peran
            </span>
            <Badge variant="outline" className="text-[10px]">
              {app.allowed_roles?.length ?? 0}
            </Badge>
          </div>
          <RoleBadges app={app} />
        </div>

        <div className="flex items-center justify-between gap-1 pt-1 border-t">
          <span className="text-[11px] text-muted-foreground">
            Urutan: {app.display_order}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              onClick={onAssign}
              className="gap-1 text-primary"
              title="Atur peran yang boleh akses"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Akses
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={onEdit} title="Edit aplikasi">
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