/**
 * @pages/admin/components/RoleFormDialog
 *
 * Dialog form untuk create + edit role. Validasi client-side:
 *   - code: wajib, uppercase + angka/underscore, unik (dicek server-side).
 *   - name: wajib.
 *   - approver_role_id: opsional (null = tanpa approver, klaim langsung
 *     aktif jika is_self_claimable=true).
 *
 * Skema payload selaras dengan backend/app/modules/admin/schemas.py.
 */

import { useEffect, useState } from "react"
import { AxiosError } from "axios"
import { Loader2 } from "lucide-react"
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
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  useAdminRoles,
  useCreateRole,
  useUpdateRole,
} from "@/api/hooks"
import type { Role } from "@/api/endpoints/admin.service"
import { useAppName } from "@/components/providers/SettingsProvider"

interface RoleFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing?: Role | null
}

const CODE_REGEX = /^[A-Za-z][A-Za-z0-9_]*$/

export function RoleFormDialog({ open, onOpenChange, editing }: RoleFormDialogProps) {
  const isEdit = Boolean(editing?.id)
  const createMut = useCreateRole()
  const updateMut = useUpdateRole()
  const rolesQ = useAdminRoles()
  const appName = useAppName()

  const [code, setCode] = useState("")
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [keycloakGroupId, setKeycloakGroupId] = useState("")
  const [approverRoleId, setApproverRoleId] = useState("")
  const [isSelfClaimable, setIsSelfClaimable] = useState(true)
  const [managedScope, setManagedScope] = useState("")
  const [managedLab, setManagedLab] = useState("")
  const [errMsg, setErrMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setCode(editing?.code ?? "")
      setName(editing?.name ?? "")
      setDescription(editing?.description ?? "")
      setKeycloakGroupId(editing?.keycloak_group_id ?? "")
      setApproverRoleId(editing?.approver_role_id ?? "")
      setIsSelfClaimable(editing?.is_self_claimable ?? true)
      setManagedScope(editing?.managed_scope ?? "")
      setManagedLab(editing?.managed_lab ?? "")
      setErrMsg(null)
    }
  }, [open, editing])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg(null)
    if (!code.trim() || !name.trim()) {
      setErrMsg("Kode dan nama peran wajib diisi.")
      return
    }
    if (!CODE_REGEX.test(code.trim())) {
      setErrMsg(
        "Kode peran hanya boleh berisi huruf, angka, dan underscore (diawali huruf).",
      )
      return
    }

    const basePayload = {
      name: name.trim(),
      description: description.trim() || null,
      keycloak_group_id: keycloakGroupId.trim() || null,
      approver_role_id: approverRoleId.trim() || null,
      is_self_claimable: isSelfClaimable,
      managed_scope: managedScope.trim() || null,
      managed_lab: managedLab.trim() || null,
    }

    try {
      if (isEdit && editing) {
        await updateMut.mutateAsync({
          id: editing.id,
          payload: {
            name: basePayload.name,
            description: basePayload.description,
            keycloak_group_id: basePayload.keycloak_group_id,
            approver_role_id: basePayload.approver_role_id,
            is_self_claimable: basePayload.is_self_claimable,
            managed_scope: basePayload.managed_scope,
            managed_lab: basePayload.managed_lab,
          },
        })
      } else {
        await createMut.mutateAsync({
          code: code.trim(),
          name: basePayload.name,
          description: basePayload.description,
          keycloak_group_id: basePayload.keycloak_group_id,
          approver_role_id: basePayload.approver_role_id,
          is_self_claimable: basePayload.is_self_claimable,
          managed_scope: basePayload.managed_scope,
          managed_lab: basePayload.managed_lab,
        })
      }
      onOpenChange(false)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal menyimpan peran.")
      } else {
        setErrMsg("Gagal menyimpan peran.")
      }
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  // approver dropdown: tampilkan semua role kecuali role yang sedang diedit
  const approverCandidates = (rolesQ.data ?? []).filter(
    (r) => r.id !== editing?.id,
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Peran" : "Tambah Peran"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Perbarui metadata peran. Kode peran tidak dapat diubah."
              : `Definisikan peran baru di Keycloak + database ${appName}.`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="r-code">Kode Peran</Label>
            <Input
              id="r-code"
              type="text"
              placeholder="SINF_Role_Contoh"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={isEdit}
              className={isEdit ? "bg-muted/40 cursor-not-allowed" : ""}
            />
            <p className="text-[11px] text-muted-foreground">
              Disinkronkan dengan nama grup di Keycloak. Format:
              <code className="mx-1 px-1 rounded bg-muted-foreground/10">
                SINF_Role_&lt;Nama&gt;
              </code>
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="r-name">Nama Tampilan</Label>
            <Input
              id="r-name"
              type="text"
              placeholder="Contoh Peran"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="r-desc">Deskripsi</Label>
            <Input
              id="r-desc"
              type="text"
              placeholder="Penjelasan singkat peran"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="r-kgid">Keycloak Group ID (opsional)</Label>
            <Input
              id="r-kgid"
              type="text"
              placeholder="UUID grup Keycloak"
              value={keycloakGroupId}
              onChange={(e) => setKeycloakGroupId(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="r-approver">Approver (opsional)</Label>
            <select
              id="r-approver"
              value={approverRoleId}
              onChange={(e) => setApproverRoleId(e.target.value)}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
              disabled={rolesQ.isLoading}
            >
              <option value="">— Tidak ada (langsung aktif) —</option>
              {approverCandidates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              Role yang berhak menyetujui klaim peran ini. Jika kosong,
              klaim akan otomatis aktif ketika <code>is_self_claimable</code>{" "}
              bernilai true.
            </p>
          </div>

          <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2">
            <div>
              <p className="text-sm font-medium">Bisa diklaim sendiri</p>
              <p className="text-[11px] text-muted-foreground">
                Pengguna dapat mengajukan peran ini tanpa persetujuan admin.
              </p>
            </div>
            <Switch
              checked={isSelfClaimable}
              onCheckedChange={setIsSelfClaimable}
            />
          </div>

          <div className="rounded-md border bg-muted/30 px-3 py-3 space-y-3">
            <div>
              <p className="text-sm font-medium">Scope Otomatis (opsional)</p>
              <p className="text-[11px] text-muted-foreground">
                Digunakan untuk halaman manajemen pengguna. SysAdmin selalu
                melihat semua tanpa scope.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-scope">Managed Scope (Ketua Prodi)</Label>
              <Input
                id="r-scope"
                type="text"
                placeholder="Sistem Informasi"
                value={managedScope}
                onChange={(e) => setManagedScope(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Nama program studi yang dicakup. Pengguna dengan
                <code className="mx-1 px-1 rounded bg-muted-foreground/10">
                  student_profile.study_program
                </code>
                atau
                <code className="mx-1 px-1 rounded bg-muted-foreground/10">
                  employee_profile.department
                </code>
                cocok akan ditampilkan.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-lab">Managed Lab (Ketua Lab)</Label>
              <Input
                id="r-lab"
                type="text"
                placeholder="Lab Basis Data"
                value={managedLab}
                onChange={(e) => setManagedLab(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Nama departemen/lab yang dicakup. Cocokkan dengan
                <code className="mx-1 px-1 rounded bg-muted-foreground/10">
                  employee_profile.department
                </code>
                sampai ada tabel labs terpisah.
              </p>
            </div>
          </div>

          {errMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errMsg}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Menyimpan...
                </span>
              ) : isEdit ? (
                "Simpan Perubahan"
              ) : (
                "Tambah Peran"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}