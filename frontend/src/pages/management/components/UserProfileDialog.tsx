/**
 * @pages/management/components/UserProfileDialog
 *
 * Dialog untuk melihat & mengedit profil mahasiswa/pegawai user tertentu.
 * Dipakai oleh ManagementUsersPage.
 *
 * Backend:
 *   GET  /api/users/management/{user_id}
 *   PUT  /api/users/management/{user_id}/profile/student
 *   PUT  /api/users/management/{user_id}/profile/employee
 *
 * BE sudah memastikan caller punya scope untuk user ini (kalau tidak → 403).
 */

import { useEffect, useMemo, useState } from "react"
import { AxiosError } from "axios"
import { GraduationCap, IdCard, Loader2, UserCog } from "lucide-react"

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
import { Separator } from "@/components/ui/separator"

import {
  useManagementUser,
  useUpdateEmployeeProfile,
  useUpdateStudentProfile,
} from "@/api/hooks"
import type {
  ManagementUser,
  UpsertEmployeeProfilePayload,
  UpsertStudentProfilePayload,
} from "@/api/endpoints/management.service"

interface UserProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: string | null
}

export function UserProfileDialog({
  open,
  onOpenChange,
  userId,
}: UserProfileDialogProps) {
  const userQ = useManagementUser(open ? userId : null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserCog className="h-4 w-4" /> Detail Pengguna
          </DialogTitle>
          <DialogDescription>
            Lihat & perbarui profil mahasiswa atau pegawai. Perubahan
            langsung tersimpan ke database.
          </DialogDescription>
        </DialogHeader>

        {!userId ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            Pilih pengguna terlebih dahulu.
          </p>
        ) : userQ.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuat data pengguna...
          </div>
        ) : userQ.isError ? (
          <ErrorBlock error={userQ.error} />
        ) : userQ.data ? (
          <ProfileBody user={userQ.data} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ErrorBlock({ error }: { error: unknown }) {
  let msg = "Gagal memuat data pengguna."
  if (error instanceof AxiosError) {
    const body = error.response?.data as { detail?: string } | undefined
    msg = body?.detail ?? msg
  }
  return (
    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
      {msg}
    </div>
  )
}

function ProfileBody({ user }: { user: ManagementUser }) {
  return (
    <div className="space-y-5">
      <div className="rounded-md border bg-muted/30 px-3 py-2.5">
        <p className="font-medium text-sm">{user.full_name}</p>
        <p className="text-xs text-muted-foreground">
          @{user.username} · {user.email}
        </p>
        <p className="text-[11px] text-muted-foreground mt-1">
          Status: <span className="font-mono">{user.status}</span> · Tipe:{" "}
          <span className="font-mono">{user.user_type}</span>
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <GraduationCap className="h-4 w-4" /> Profil Mahasiswa
        </div>
        <StudentForm user={user} />
      </div>

      <Separator />

      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <IdCard className="h-4 w-4" /> Profil Pegawai
        </div>
        <EmployeeForm user={user} />
      </div>
    </div>
  )
}

function StudentForm({ user }: { user: ManagementUser }) {
  const updateMut = useUpdateStudentProfile()
  const sp = user.student_profile

  const [nim, setNim] = useState(sp?.nim ?? "")
  const [program, setProgram] = useState(sp?.study_program ?? "Sistem Informasi")
  const [batch, setBatch] = useState<number>(
    sp?.batch_year ?? new Date().getFullYear(),
  )
  const [err, setErr] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  useEffect(() => {
    setNim(sp?.nim ?? "")
    setProgram(sp?.study_program ?? "Sistem Informasi")
    setBatch(sp?.batch_year ?? new Date().getFullYear())
    setErr(null)
    setSavedAt(null)
  }, [user.id, sp?.nim, sp?.study_program, sp?.batch_year])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    setSavedAt(null)
    if (!nim.trim()) {
      setErr("NIM wajib diisi.")
      return
    }
    if (!program.trim()) {
      setErr("Program studi wajib diisi.")
      return
    }
    try {
      await updateMut.mutateAsync({
        userId: user.id,
        payload: {
          nim: nim.trim(),
          study_program: program.trim(),
          batch_year: batch,
        } satisfies UpsertStudentProfilePayload,
      })
      setSavedAt(Date.now())
    } catch (e) {
      if (e instanceof AxiosError) {
        const body = e.response?.data as { detail?: string } | undefined
        setErr(body?.detail ?? "Gagal menyimpan profil mahasiswa.")
      } else {
        setErr("Gagal menyimpan profil mahasiswa.")
      }
    }
  }

  const pending = updateMut.isPending
  const changed = useMemo(
    () =>
      nim !== (sp?.nim ?? "") ||
      program !== (sp?.study_program ?? "Sistem Informasi") ||
      batch !== (sp?.batch_year ?? new Date().getFullYear()),
    [nim, program, batch, sp],
  )

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="sp-nim">NIM</Label>
        <Input
          id="sp-nim"
          value={nim}
          onChange={(e) => setNim(e.target.value)}
          placeholder="09010623014"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="sp-prodi">Program Studi</Label>
          <Input
            id="sp-prodi"
            value={program}
            onChange={(e) => setProgram(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sp-batch">Angkatan</Label>
          <Input
            id="sp-batch"
            type="number"
            value={batch}
            onChange={(e) => setBatch(Number(e.target.value))}
            min={2000}
            max={2100}
          />
        </div>
      </div>

      {err && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {err}
        </div>
      )}
      {!err && savedAt && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          Profil mahasiswa berhasil disimpan.
        </div>
      )}

      <DialogFooter className="gap-2">
        <Button type="submit" size="sm" disabled={pending || !changed}>
          {pending ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Menyimpan...
            </span>
          ) : (
            "Simpan Profil Mahasiswa"
          )}
        </Button>
      </DialogFooter>
    </form>
  )
}

function EmployeeForm({ user }: { user: ManagementUser }) {
  const updateMut = useUpdateEmployeeProfile()
  const ep = user.employee_profile

  const [nip, setNip] = useState(ep?.nip ?? "")
  const [nidn, setNidn] = useState(ep?.nidn ?? "")
  const [type, setType] = useState<string>(ep?.type ?? "Dosen")
  const [department, setDepartment] = useState(ep?.department ?? "Sistem Informasi")
  const [err, setErr] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  useEffect(() => {
    setNip(ep?.nip ?? "")
    setNidn(ep?.nidn ?? "")
    setType(ep?.type ?? "Dosen")
    setDepartment(ep?.department ?? "Sistem Informasi")
    setErr(null)
    setSavedAt(null)
  }, [user.id, ep?.nip, ep?.nidn, ep?.type, ep?.department])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    setSavedAt(null)
    if (!type) {
      setErr("Tipe pegawai wajib dipilih.")
      return
    }
    if (!department.trim()) {
      setErr("Departemen wajib diisi.")
      return
    }
    try {
      await updateMut.mutateAsync({
        userId: user.id,
        payload: {
          nip: nip.trim() || null,
          nidn: nidn.trim() || null,
          type,
          department: department.trim(),
        } satisfies UpsertEmployeeProfilePayload,
      })
      setSavedAt(Date.now())
    } catch (e) {
      if (e instanceof AxiosError) {
        const body = e.response?.data as { detail?: string } | undefined
        setErr(body?.detail ?? "Gagal menyimpan profil pegawai.")
      } else {
        setErr("Gagal menyimpan profil pegawai.")
      }
    }
  }

  const pending = updateMut.isPending
  const changed = useMemo(
    () =>
      nip !== (ep?.nip ?? "") ||
      nidn !== (ep?.nidn ?? "") ||
      type !== (ep?.type ?? "Dosen") ||
      department !== (ep?.department ?? "Sistem Informasi"),
    [nip, nidn, type, department, ep],
  )

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="ep-nip">NIP</Label>
          <Input
            id="ep-nip"
            value={nip}
            onChange={(e) => setNip(e.target.value)}
            placeholder="opsional"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ep-nidn">NIDN</Label>
          <Input
            id="ep-nidn"
            value={nidn}
            onChange={(e) => setNidn(e.target.value)}
            placeholder="opsional"
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="ep-type">Tipe</Label>
          <select
            id="ep-type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="Dosen">Dosen</option>
            <option value="Laboran">Laboran</option>
            <option value="Staf">Staf</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ep-dept">Departemen/Lab</Label>
          <Input
            id="ep-dept"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          />
        </div>
      </div>

      {err && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {err}
        </div>
      )}
      {!err && savedAt && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          Profil pegawai berhasil disimpan.
        </div>
      )}

      <DialogFooter className="gap-2">
        <Button type="submit" size="sm" disabled={pending || !changed}>
          {pending ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Menyimpan...
            </span>
          ) : (
            "Simpan Profil Pegawai"
          )}
        </Button>
      </DialogFooter>
    </form>
  )
}
