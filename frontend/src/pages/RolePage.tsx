import { useState } from "react"
import { AxiosError } from "axios"
import { Loader2, Plus, ShieldCheck, Clock, CheckCircle2, XCircle, FileText, Search, ChevronDown } from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { PageHeader } from "@/components/PageHeader"
import {
  useClaimRole,
  useMyRoleRequests,
  useRoles,
} from "@/api/hooks"
import { useAppName } from "@/components/providers/SettingsProvider"
import type { RoleRequestRow } from "@/api/endpoints/api.service"

export default function RolePage() {
  const rolesQ = useRoles()
  const claimMut = useClaimRole()
  const pendingQ = useMyRoleRequests()
  const appName = useAppName()

  const [roleId, setRoleId] = useState("")
  const [reason, setReason] = useState("")
  const [docUrl, setDocUrl] = useState("")
  const [formMessage, setFormMessage] = useState<{
    type: "ok" | "err"
    text: string
  } | null>(null)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormMessage(null)
    if (!roleId) {
      setFormMessage({ type: "err", text: "Pilih peran yang ingin diajukan." })
      return
    }
    try {
      await claimMut.mutateAsync({
        role_id: roleId,
        reason: reason || undefined,
        supporting_doc_url: docUrl || undefined,
      })
      setFormMessage({
        type: "ok",
        text: "Pengajuan peran berhasil dikirim. Status dapat dilihat pada timeline di bawah.",
      })
      setRoleId("")
      setReason("")
      setDocUrl("")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setFormMessage({
          type: "err",
          text: body?.detail ?? body?.message ?? "Pengajuan gagal, coba lagi.",
        })
      } else {
        setFormMessage({ type: "err", text: "Pengajuan gagal, coba lagi." })
      }
    }
  }

  const timeline: RoleRequestRow[] = Array.isArray(pendingQ.data)
    ? [...(pendingQ.data as RoleRequestRow[])].sort(
        (a, b) => (b.created_at ?? 0) - (a.created_at ?? 0),
      )
    : []

  const selectedRole = (rolesQ.data ?? []).find(r => r.id === roleId)

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Role" },
        ]}
        title="Pengajuan Peran"
        description="Ajukan peran baru dan pantau status persetujuan."
      />

      {/* Form Pengajuan */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Plus className="h-4 w-4" /> Ajukan Peran Baru
          </CardTitle>
          <CardDescription>
            Pilih peran yang Anda butuhkan dan berikan alasan pengajuan.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4 max-w-xl">
            <div className="space-y-1.5">
              <Label htmlFor="role-select" className="text-xs font-medium">Peran</Label>
              <RoleSelect
                roles={rolesQ.data ?? []}
                isLoading={rolesQ.isLoading}
                isError={rolesQ.isError}
                value={roleId}
                onChange={setRoleId}
                selectedRole={selectedRole}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reason" className="text-xs font-medium">Alasan Pengajuan</Label>
              <Input
                id="reason"
                type="text"
                placeholder="mis. Diperlukan untuk akses modul inventaris lab"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="h-10 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="doc-url" className="text-xs font-medium">URL Dokumen Pendukung (opsional)</Label>
              <Input
                id="doc-url"
                type="url"
                placeholder="https://drive.uinsa.ac.id/.../surat-tugas.pdf"
                value={docUrl}
                onChange={(e) => setDocUrl(e.target.value)}
                className="h-10 text-sm"
              />
              <p className="text-[11px] text-muted-foreground">
                Jika ada SK / surat tugas / dokumen pendukung, tempel URL publik di sini.
              </p>
            </div>

            {formMessage && (
              <div
                className={`rounded-md border px-3 py-2.5 text-xs ${
                  formMessage.type === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300"
                    : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300"
                }`}
              >
                {formMessage.text}
              </div>
            )}

            <div className="pt-1">
              <Button 
                type="submit" 
                disabled={claimMut.isPending || rolesQ.isLoading}
                className="h-10 px-5 text-sm font-medium"
              >
                {claimMut.isPending ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Mengirim...
                  </span>
                ) : (
                  "Kirim Pengajuan"
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Timeline */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4" /> Timeline Pengajuan
          </CardTitle>
          <CardDescription>
            Riwayat klaim peran Anda dan status persetujuannya.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pendingQ.isLoading ? (
            <p className="text-sm text-muted-foreground">Memuat timeline...</p>
          ) : timeline.length === 0 ? (
            <div className="rounded-md border border-dashed p-6 text-center">
              <ShieldCheck className="h-6 w-6 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">Belum ada pengajuan peran.</p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Pengajuan yang Anda kirim akan tampil di sini otomatis.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {timeline.map((req) => (
                <TimelineRow key={req.id} row={req} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

interface Role {
  id: string
  name: string
  code?: string
}

interface RoleSelectProps {
  roles: Role[]
  isLoading: boolean
  isError: boolean
  value: string
  onChange: (value: string) => void
  selectedRole?: Role
}

function RoleSelect({
  roles,
  isLoading,
  isError,
  value,
  onChange,
  selectedRole,
}: RoleSelectProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")

  const filteredRoles = roles.filter(role =>
    role.name.toLowerCase().includes(search.toLowerCase()) ||
    (role.code?.toLowerCase().includes(search.toLowerCase()) ?? false)
  )

  return (
    <div className="w-full">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full h-10 px-3 justify-between font-normal hover:bg-background border-input"
            disabled={isLoading || isError}
          >
            <span className={`text-sm truncate ${!selectedRole ? "text-muted-foreground" : "text-foreground"}`}>
              {selectedRole
                ? `${selectedRole.name}${selectedRole.code ? ` (${selectedRole.code})` : ""}`
                : "Pilih peran..."}
            </span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        
        <PopoverContent 
          className="w-[--radix-popover-trigger-width] min-w-[280px] p-0 shadow-lg border bg-popover text-popover-foreground" 
          align="start"
          sideOffset={-60}
        >
          {/* Header Search: diberi padding atas & samping ekstra untuk mobile */}
          <div className="pt-3 pb-2 px-2.5 sm:py-2 sm:px-2 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
            <div className="relative flex items-center">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                placeholder="Cari peran..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 sm:h-8 text-sm sm:text-xs border-muted focus-visible:ring-1"
                autoFocus
              />
            </div>
          </div>

          {/* List Item Peran */}
          <div className="max-h-56 sm:max-h-60 overflow-y-auto p-1.5 sm:p-1">
            {isLoading ? (
              <div className="p-4 text-center">
                <p className="text-xs text-muted-foreground">Memuat peran...</p>
              </div>
            ) : isError ? (
              <div className="p-4 text-center">
                <p className="text-xs text-destructive">
                  Gagal memuat daftar peran.
                </p>
              </div>
            ) : filteredRoles.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-xs text-muted-foreground">
                  {search ? "Peran tidak ditemukan" : "Tidak ada peran tersedia"}
                </p>
              </div>
            ) : (
              <div className="space-y-0.5">
                {filteredRoles.map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => {
                      onChange(role.id)
                      setOpen(false)
                      setSearch("")
                    }}
                    className={`w-full text-left px-3 py-2.5 sm:py-2 text-sm rounded-md transition-colors hover:bg-accent hover:text-accent-foreground flex items-center justify-between ${
                      value === role.id ? "bg-accent font-medium text-accent-foreground" : ""
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-sm sm:text-xs font-medium truncate">{role.name}</div>
                      {role.code && (
                        <div className="text-xs sm:text-[11px] text-muted-foreground">
                          {role.code}
                        </div>
                      )}
                    </div>
                    {value === role.id && (
                      <div className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {isError && (
        <p className="text-xs text-destructive mt-1.5">
          Gagal memuat daftar peran. Coba refresh halaman.
        </p>
      )}
    </div>
  )
}

function TimelineRow({ row }: { row: RoleRequestRow }) {
  const status = (row.status ?? "pending").toLowerCase()
  const icon =
    status === "approved" ? (
      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
    ) : status === "rejected" ? (
      <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
    ) : (
      <Clock className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
    )
  const variant: "default" | "secondary" | "destructive" | "outline" =
    status === "approved"
      ? "default"
      : status === "rejected"
        ? "destructive"
        : "outline"

  const roleLabel = row.role_name ?? row.role_code ?? row.role_id
  const created = row.created_at
    ? new Date(row.created_at * 1000).toLocaleString("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—"
  const reviewed = row.reviewed_at
    ? new Date(row.reviewed_at * 1000).toLocaleString("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null

  return (
    <li className="rounded-lg border p-4 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {icon}
          <div className="min-w-0">
            <p className="text-sm font-medium leading-none truncate">{roleLabel}</p>
            {row.reason && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                {row.reason}
              </p>
            )}
          </div>
        </div>
        <Badge variant={variant} className="text-[10px] uppercase shrink-0 px-2 py-0.5">
          {status}
        </Badge>
      </div>

      <Separator />

      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
        <span>Diajukan: {created}</span>
        {reviewed && <span>• Direview: {reviewed}</span>}
        {row.supporting_doc_url && (
          <a
            href={row.supporting_doc_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
          >
            <FileText className="h-3 w-3" /> Dokumen
          </a>
        )}
      </div>

      {status === "rejected" && row.rejection_note && (
        <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span className="font-medium">Catatan penolakan:</span> {row.rejection_note}
        </div>
      )}
    </li>
  )
}