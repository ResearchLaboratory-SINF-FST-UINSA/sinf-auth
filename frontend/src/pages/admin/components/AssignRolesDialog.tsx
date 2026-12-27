/**
 * @pages/admin/components/AssignRolesDialog
 *
 * Dialog untuk mengatur peran yang boleh mengakses satu atau banyak aplikasi.
 *
 * Mode:
 *   - Tambah : tambahkan peran terpilih ke akses yang sudah ada
 *   - Cabut  : hapus peran terpilih dari akses yang sudah ada
 *   - Ganti  : akses akhir persis sama dengan peran terpilih (replace-total)
 *
 * Backend PUT /api/admin/apps/{app_id}/roles melakukan replace-total per
 * aplikasi. Untuk mode Tambah/Cabut, daftar role final dihitung dari
 * `app.allowed_roles` lalu dikirim per aplikasi. Pengiriman dilakukan
 * berurutan (satu per satu) agar tidak membanjiri backend; error tiap
 * aplikasi dicatat ke console.
 */

import { useMemo, useState } from "react"
import { AxiosError } from "axios"
import { Loader2, Search, ShieldCheck } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { useAdminRoles, useAssignRolesToApp } from "@/api/hooks"
import type { ExternalApplication } from "@/api/endpoints/admin.service"

type AssignMode = "add" | "remove" | "replace"

const MODE_OPTIONS: { value: AssignMode; label: string; hint: string }[] = [
  { value: "add", label: "Tambah", hint: "Tambahkan peran terpilih ke akses yang ada." },
  { value: "remove", label: "Cabut", hint: "Hapus peran terpilih dari akses yang ada." },
  { value: "replace", label: "Ganti", hint: "Akses akhir hanya berisi peran yang dipilih." },
]

const MAX_VISIBLE_TARGETS = 5

interface AssignRolesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  apps: ExternalApplication[]
  onSuccess?: () => void
}

export function AssignRolesDialog({
  open,
  onOpenChange,
  apps,
  onSuccess,
}: AssignRolesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* DialogContent di-unmount saat ditutup, jadi state panel
            otomatis di-reset setiap kali dialog dibuka. */}
        {apps.length > 0 && (
          <AssignRolesPanel
            key={apps.map((a) => a.id).join(",")}
            apps={apps}
            onClose={() => onOpenChange(false)}
            onSuccess={onSuccess}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

interface AssignRolesPanelProps {
  apps: ExternalApplication[]
  onClose: () => void
  onSuccess?: () => void
}

interface FailedApp {
  app: ExternalApplication
  status?: number
  detail: string
}

function AssignRolesPanel({ apps, onClose, onSuccess }: AssignRolesPanelProps) {
  const rolesQ = useAdminRoles()
  const assignMut = useAssignRolesToApp()

  const isBulk = apps.length > 1

  const [mode, setMode] = useState<AssignMode>(isBulk ? "add" : "replace")
  const [selected, setSelected] = useState<Set<string>>(() =>
    isBulk
      ? new Set()
      : new Set((apps[0].allowed_roles ?? []).map((m) => m.role.id)),
  )
  const [search, setSearch] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [failures, setFailures] = useState<FailedApp[]>([])

  const allRoles = rolesQ.data ?? []

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return allRoles
    return allRoles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q),
    )
  }, [allRoles, search])

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllFiltered() {
    setSelected((prev) => {
      const next = new Set(prev)
      filteredRoles.forEach((r) => next.add(r.id))
      return next
    })
  }

  function clearSelection() {
    setSelected(new Set())
  }

  /** Hitung daftar role_id final untuk satu aplikasi sesuai mode. */
  function computeRoleIds(app: ExternalApplication): string[] {
    const current = new Set((app.allowed_roles ?? []).map((m) => m.role.id))
    const picked = Array.from(selected)
    switch (mode) {
      case "add":
        return Array.from(new Set([...current, ...picked]))
      case "remove":
        return Array.from(current).filter((id) => !selected.has(id))
      case "replace":
        return picked
    }
  }

  const modeHint = MODE_OPTIONS.find((m) => m.value === mode)?.hint ?? ""
  const canSubmit = !submitting && (mode === "replace" || selected.size > 0)
  const visibleTargets = apps.slice(0, MAX_VISIBLE_TARGETS)
  const extraTargets = apps.length - visibleTargets.length

  /** Kirim berurutan agar tidak membebani backend. Error tiap app dicatat. */
  async function onSubmit() {
    if (!canSubmit) return
    setErrMsg(null)
    setFailures([])
    setSubmitting(true)
    setProgress(0)

    const failed: FailedApp[] = []

    for (let i = 0; i < apps.length; i++) {
      const app = apps[i]
      try {
        await assignMut.mutateAsync({
          appId: app.id,
          payload: { role_ids: computeRoleIds(app) },
        })
      } catch (err) {
        const status = err instanceof AxiosError ? err.response?.status : undefined
        const data =
          err instanceof AxiosError
            ? (err.response?.data as { detail?: unknown } | undefined)?.detail
            : undefined
        const detail =
          typeof data === "string"
            ? data
            : data
              ? JSON.stringify(data)
              : err instanceof Error
                ? err.message
                : "Kesalahan tidak diketahui."

        console.error(`[AssignRoles] ${app.name} (${app.id}) gagal`, {
          status,
          detail,
          roleIds: computeRoleIds(app),
        })
        failed.push({ app, status, detail })
      }
      setProgress(i + 1)
    }

    setSubmitting(false)

    if (failed.length === 0) {
      onSuccess?.()
      onClose()
      return
    }

    setFailures(failed)
    const successCount = apps.length - failed.length
    setErrMsg(
      `${failed.length} dari ${apps.length} aplikasi gagal diperbarui. ` +
        (successCount > 0
          ? `${successCount} aplikasi lainnya sudah tersimpan. `
          : "") +
        "Lihat detail di bawah atau di Console browser.",
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" />
          {isBulk ? `Atur Akses ${apps.length} Aplikasi` : "Kelola Akses Peran"}
        </DialogTitle>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {visibleTargets.map((a) => (
              <Badge key={a.id} variant="secondary" className="text-[11px] font-normal">
                {a.name}
              </Badge>
            ))}
            {extraTargets > 0 && (
              <Badge variant="outline" className="text-[11px]">
                +{extraTargets} lainnya
              </Badge>
            )}
          </div>
          <DialogDescription>{modeHint}</DialogDescription>
        </div>
      </DialogHeader>

      <div className="space-y-3">
        {/* Pemilih mode */}
        <div className="inline-flex w-full rounded-md border bg-muted/40 p-0.5 text-xs">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setMode(opt.value)}
              disabled={submitting}
              aria-pressed={mode === opt.value}
              className={`flex-1 h-7 rounded-sm font-medium transition-colors ${
                mode === opt.value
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
            placeholder="Cari peran..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8"
          />
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {selected.size} dari {allRoles.length} peran dipilih
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={selectAllFiltered}
              disabled={rolesQ.isLoading || filteredRoles.length === 0 || submitting}
            >
              Pilih semua
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={clearSelection}
              disabled={rolesQ.isLoading || selected.size === 0 || submitting}
            >
              Kosongkan
            </Button>
          </div>
        </div>

        <Separator />

        <div className="max-h-72 overflow-y-auto -mx-1 px-1 space-y-1">
          {rolesQ.isLoading ? (
            <p className="text-xs text-muted-foreground p-3">Memuat peran...</p>
          ) : filteredRoles.length === 0 ? (
            <p className="text-xs text-muted-foreground p-3">
              Tidak ada peran yang cocok.
            </p>
          ) : (
            filteredRoles.map((role) => (
              <label
                key={role.id}
                className="flex items-start gap-2 rounded-md px-2 py-2 hover:bg-muted/40 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selected.has(role.id)}
                  onChange={() => toggle(role.id)}
                  disabled={submitting}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-medium">{role.name}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {role.code}
                    </Badge>
                  </div>
                  {role.description && (
                    <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                      {role.description}
                    </p>
                  )}
                </div>
              </label>
            ))
          )}
        </div>

        {mode === "replace" && selected.size === 0 && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            Tidak ada peran dipilih. Menyimpan akan mencabut semua akses peran
            dari {isBulk ? "aplikasi terpilih" : "aplikasi ini"}.
          </p>
        )}

        {submitting && (
          <p className="text-[11px] text-muted-foreground">
            Menyimpan {progress} dari {apps.length} aplikasi...
          </p>
        )}

        {errMsg && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300 space-y-2">
            <p>{errMsg}</p>
            {failures.length > 0 && (
              <ul className="space-y-1 max-h-32 overflow-y-auto">
                {failures.map((f) => (
                  <li key={f.app.id} className="text-[11px]">
                    <span className="font-medium">{f.app.name}</span>
                    {f.status !== undefined && <> (HTTP {f.status})</>}
                    : {f.detail}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
          Batal
        </Button>
        <Button type="button" onClick={onSubmit} disabled={!canSubmit}>
          {submitting ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Menyimpan...
            </span>
          ) : isBulk ? (
            `Terapkan ke ${apps.length} Aplikasi`
          ) : (
            "Simpan Akses"
          )}
        </Button>
      </DialogFooter>
    </>
  )
}