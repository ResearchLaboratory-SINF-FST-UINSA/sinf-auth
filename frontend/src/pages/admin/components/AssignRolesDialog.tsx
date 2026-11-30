/**
 * @pages/admin/components/AssignRolesDialog
 *
 * Dialog untuk memilih peran (role) yang boleh mengakses sebuah aplikasi.
 * Backend PUT /api/admin/apps/{app_id}/roles melakukan replace-total —
 * jadi FE kirim payload lengkap berisi role_id yang dipilih.
 */

import { useEffect, useMemo, useState } from "react"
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
import {
  useAdminRoles,
  useAssignRolesToApp,
} from "@/api/hooks"
import type { ExternalApplication } from "@/api/endpoints/admin.service"

interface AssignRolesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  app: ExternalApplication | null
}

export function AssignRolesDialog({ open, onOpenChange, app }: AssignRolesDialogProps) {
  const rolesQ = useAdminRoles()
  const assignMut = useAssignRolesToApp()

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState("")
  const [errMsg, setErrMsg] = useState<string | null>(null)

  // Inisialisasi state dari `app.allowed_roles` setiap kali app berubah
  // atau dialog dibuka.
  useEffect(() => {
    if (open && app) {
      const initial = new Set<string>()
      for (const m of app.allowed_roles ?? []) initial.add(m.role.id)
      setSelected(initial)
      setSearch("")
      setErrMsg(null)
    }
  }, [open, app])

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase()
    const all = rolesQ.data ?? []
    if (!q) return all
    return all.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q),
    )
  }, [rolesQ.data, search])

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAll() {
    setSelected(new Set(filteredRoles.map((r) => r.id)))
  }

  function clearAll() {
    setSelected(new Set())
  }

  async function onSubmit() {
    if (!app) return
    setErrMsg(null)
    try {
      await assignMut.mutateAsync({
        appId: app.id,
        payload: { role_ids: Array.from(selected) },
      })
      onOpenChange(false)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal menyimpan daftar role.")
      } else {
        setErrMsg("Gagal menyimpan daftar role.")
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            Kelola Akses Peran
          </DialogTitle>
          <DialogDescription>
            {app ? (
              <>
                Pilih peran yang boleh mengakses aplikasi{" "}
                <span className="font-medium text-foreground">{app.name}</span>.
                Daftar ini menggantikan konfigurasi sebelumnya.
              </>
            ) : (
              "Pilih peran yang diizinkan."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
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
              {selected.size} dari {(rolesQ.data ?? []).length} peran dipilih
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={selectAll}
                disabled={rolesQ.isLoading}
              >
                Pilih semua
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearAll}
                disabled={rolesQ.isLoading}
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
              filteredRoles.map((role) => {
                const checked = selected.has(role.id)
                return (
                  <label
                    key={role.id}
                    className="flex items-start gap-2 rounded-md px-2 py-2 hover:bg-muted/40 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(role.id)}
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
                )
              })
            )}
          </div>

          {errMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errMsg}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={assignMut.isPending}
          >
            Batal
          </Button>
          <Button type="button" onClick={onSubmit} disabled={assignMut.isPending}>
            {assignMut.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Menyimpan...
              </span>
            ) : (
              "Simpan Akses"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}