/**
 * @pages/admin/ApprovalsPage
 *
 * Halaman approval role request — tampilan khusus approver:
 *
 *   • SINF_Role_SysAdmin           → lihat & approve semua pengajuan
 *   • SINF_Role_KetuaProdi         → lihat & approve pengajuan yang
 *                                     role.approver_role_id = KetuaProdi
 *   • SINF_Role_KetuaLaboratorium  → lihat & approve pengajuan yang
 *                                     role.approver_role_id = KetuaLab
 *
 * Filtering berdasarkan `role_approver_role_id` di response backend.
 * Backend mengembalikan semua pending + sudah-diproses, lalu FE menyaring
 * sesuai scope approver user.
 *
 * Backend:
 *   GET  /api/users/pending-approvals   → daftar pending (enriched dgn user+role info)
 *   GET  /api/users/processed-approvals → daftar yg sudah diapprove/rejected
 *   POST /api/users/approve-role        → approve / reject
 */

import { useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Inbox,
  Loader2,
  Mail,
  ShieldCheck,
  ShieldX,
  TriangleAlert,
  XCircle,
} from "lucide-react"
import {
  Card,
  CardContent,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  useApproveRole,
  useProcessedApprovals,
  usePendingApprovals,
  useRoles,
} from "@/api/hooks"
import type { RoleRequestRow } from "@/api/endpoints/api.service"
import type { Role } from "@/api/endpoints/admin.service"
import {
  describeApproverScope,
  isSysAdmin,
  readAuthRoles,
} from "@/lib/permissions"

type TabKey = "pending" | "history"

export default function ApprovalsPage() {
  const { all: userRoles } = useMemo(() => readAuthRoles(), [])
  const scope = useMemo(() => describeApproverScope(userRoles), [userRoles])
  const adminView = useMemo(() => isSysAdmin(userRoles), [userRoles])

  const rolesQ = useRoles()
  const pendingQ = usePendingApprovals()
  const processedQ = useProcessedApprovals()
  const approveMut = useApproveRole()

  const [tab, setTab] = useState<TabKey>("pending")
  const [rejectTarget, setRejectTarget] = useState<RoleRequestRow | null>(null)
  const [rejectionNote, setRejectionNote] = useState("")
  const [actionMessage, setActionMessage] = useState<{
    type: "ok" | "err"
    text: string
  } | null>(null)

  // Set of DB role IDs yang boleh dipakai approver saat ini.
  const approverRoleIds = useMemo(() => {
    const set = new Set<string>()
    const all = (rolesQ.data ?? []) as Array<Role & { code: string; id: string }>
    for (const roleCode of userRoles) {
      const norm = roleCode.replace(/^\//, "")
      if (
        adminView ||
        norm === "SINF_Role_KetuaProdi" ||
        norm === "SINF_Role_KetuaLaboratorium"
      ) {
        const match = all.find((r) => r.code === norm)
        if (match) set.add(match.id)
      }
    }
    return set
  }, [rolesQ.data, userRoles, adminView])

  /** Cek apakah request masuk scope approver user saat ini. */
  function isInScope(req: RoleRequestRow): boolean {
    if (adminView) return true
    if (!req.role_approver_role_id) return false
    return approverRoleIds.has(req.role_approver_role_id)
  }

  const pendingInScope = useMemo(
    () => (pendingQ.data ?? []).filter(isInScope),
    // dependensi approverRoleIds supaya re-filter saat role list datang
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingQ.data, approverRoleIds, adminView],
  )
  const processedInScope = useMemo(
    () => (processedQ.data ?? []).filter(isInScope),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [processedQ.data, approverRoleIds, adminView],
  )

  async function handleApprove(req: RoleRequestRow) {
    setActionMessage(null)
    try {
      await approveMut.mutateAsync({
        request_id: req.id,
        status: "approved",
      })
      setActionMessage({
        type: "ok",
        text: `Pengajuan peran ${req.role_name ?? req.role_code} dari ${
          req.user_full_name ?? req.user_username ?? "user"
        } berhasil disetujui.`,
      })
    } catch (err) {
      setActionMessage({
        type: "err",
        text: axiosMessage(err, "Gagal menyetujui pengajuan."),
      })
    }
  }

  function openReject(req: RoleRequestRow) {
    setRejectTarget(req)
    setRejectionNote("")
    setActionMessage(null)
  }

  async function handleConfirmReject() {
    if (!rejectTarget) return
    if (!rejectionNote.trim()) {
      setActionMessage({
        type: "err",
        text: "Catatan penolakan wajib diisi.",
      })
      return
    }
    try {
      await approveMut.mutateAsync({
        request_id: rejectTarget.id,
        status: "rejected",
        rejection_note: rejectionNote.trim(),
      })
      setActionMessage({
        type: "ok",
        text: `Pengajuan peran ${rejectTarget.role_name ?? rejectTarget.role_code} dari ${
          rejectTarget.user_full_name ?? rejectTarget.user_username ?? "user"
        } berhasil ditolak.`,
      })
      setRejectTarget(null)
      setRejectionNote("")
    } catch (err) {
      setActionMessage({
        type: "err",
        text: axiosMessage(err, "Gagal menolak pengajuan."),
      })
    }
  }

  return (
    <div className="space-y-6">
      {/* Header ringkas — breadcrumb sudah di-handle AdminLayout karena
          halaman ini di-mount sebagai sub-route dari /admin. */}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Persetujuan Peran
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
          Tinjau dan setujui / tolak pengajuan peran dari pengguna.
        </p>
      </div>

      {/* Banner scope approver */}
      <Card
        className={
          adminView
            ? "border-primary/40 bg-primary/5"
            : "border-amber-200/60 dark:border-amber-900/40 bg-amber-50/30 dark:bg-amber-950/10"
        }
      >
        <CardContent className="flex items-start gap-3 pt-6">
          {adminView ? (
            <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          ) : (
            <ShieldCheck className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          )}
          <div className="text-sm space-y-0.5">
            <p className="font-medium">
              Anda login sebagai {scope.label}
            </p>
            <p className="text-xs text-muted-foreground">
              {adminView
                ? "Anda dapat melihat dan memproses seluruh pengajuan peran yang masuk."
                : "Hanya pengajuan yang approver-nya adalah peran Anda yang ditampilkan. Pengajuan untuk peran di luar scope Anda tetap dapat disetujui oleh Admin."}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <div className="border-b border-border/60">
        <nav className="flex gap-1" aria-label="Approval tabs">
          {(
            [
              { key: "pending", label: "Menunggu", count: pendingInScope.length },
              {
                key: "history",
                label: "Riwayat",
                count: processedInScope.length,
              },
            ] as Array<{ key: TabKey; label: string; count: number }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={
                "inline-flex items-center gap-2 px-3 py-2 text-sm font-medium border-b-2 transition-colors " +
                (tab === t.key
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-border")
              }
            >
              {t.label}
              <Badge variant="outline" className="text-[10px]">
                {t.count}
              </Badge>
            </button>
          ))}
        </nav>
      </div>

      {actionMessage && (
        <div
          className={
            "rounded-md border px-3 py-2 text-xs " +
            (actionMessage.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300")
          }
        >
          {actionMessage.text}
        </div>
      )}

      {tab === "pending" ? (
        <PendingList
          rows={pendingInScope}
          isLoading={pendingQ.isLoading}
          isError={pendingQ.isError}
          errorDetail={
            pendingQ.error instanceof AxiosError
              ? (pendingQ.error.response?.data as { detail?: string } | undefined)
                  ?.detail
              : undefined
          }
          onApprove={handleApprove}
          onReject={openReject}
          approvingId={
            approveMut.isPending && approveMut.variables?.status === "approved"
              ? (approveMut.variables?.request_id ?? null)
              : null
          }
          rejectingId={
            approveMut.isPending && approveMut.variables?.status === "rejected"
              ? (approveMut.variables?.request_id ?? null)
              : null
          }
          scopeEmpty={
            !pendingQ.isLoading &&
            !pendingQ.isError &&
            pendingInScope.length === 0 &&
            (pendingQ.data ?? []).length > 0
          }
          totalPending={(pendingQ.data ?? []).length}
        />
      ) : (
        <HistoryList
          rows={processedInScope}
          isLoading={processedQ.isLoading}
          isError={processedQ.isError}
        />
      )}

      {/* Reject confirmation dialog */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null)
            setRejectionNote("")
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <ShieldX className="h-4 w-4" /> Tolak Pengajuan
            </DialogTitle>
            <DialogDescription>
              {rejectTarget
                ? `Berikan alasan penolakan untuk pengajuan peran ${
                    rejectTarget.role_name ?? rejectTarget.role_code
                  } dari ${
                    rejectTarget.user_full_name ?? rejectTarget.user_username
                  }.`
                : "Berikan alasan penolakan."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="reject-note">Catatan Penolakan</Label>
            <Input
              id="reject-note"
              type="text"
              placeholder="mis. Dokumen pendukung belum lengkap"
              value={rejectionNote}
              onChange={(e) => setRejectionNote(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              Catatan ini akan dikirimkan ke pengguna dan tercatat di log
              penolakan.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setRejectTarget(null)
                setRejectionNote("")
              }}
              disabled={approveMut.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700"
              onClick={handleConfirmReject}
              disabled={approveMut.isPending || !rejectionNote.trim()}
            >
              {approveMut.isPending ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Menolak...
                </span>
              ) : (
                "Tolak Pengajuan"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ======================================================================
// Sub-komponen: daftar pending
// ======================================================================

interface PendingListProps {
  rows: RoleRequestRow[]
  isLoading: boolean
  isError: boolean
  errorDetail?: string
  onApprove: (req: RoleRequestRow) => void
  onReject: (req: RoleRequestRow) => void
  approvingId: string | null
  rejectingId: string | null
  scopeEmpty: boolean
  totalPending: number
}

function PendingList({
  rows,
  isLoading,
  isError,
  errorDetail,
  onApprove,
  onReject,
  approvingId,
  rejectingId,
  scopeEmpty,
  totalPending,
}: PendingListProps) {
  if (isError) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            <div className="flex items-start gap-2">
              <TriangleAlert className="h-4 w-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Gagal memuat pengajuan peran.</p>
                <p className="text-xs mt-0.5">
                  {errorDetail ?? "Periksa koneksi Anda atau hubungi admin."}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-32 rounded-lg bg-muted/40 animate-pulse" />
        ))}
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6">
          {scopeEmpty ? (
            <div className="rounded-md border border-dashed p-8 text-center">
              <ShieldCheck className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                Tidak ada pengajuan dalam scope Anda saat ini.
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Ada {totalPending} pengajuan tertunda, tapi semuanya di luar
                scope approver Anda. Admin akan memprosesnya.
              </p>
            </div>
          ) : (
            <div className="rounded-md border border-dashed p-8 text-center">
              <Inbox className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                Tidak ada pengajuan peran yang menunggu persetujuan.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <ul className="space-y-3">
      {rows.map((req) => (
        <li key={req.id}>
          <PendingRequestCard
            req={req}
            approving={approvingId === req.id}
            rejecting={rejectingId === req.id}
            onApprove={() => onApprove(req)}
            onReject={() => onReject(req)}
          />
        </li>
      ))}
    </ul>
  )
}

function PendingRequestCard({
  req,
  approving,
  rejecting,
  onApprove,
  onReject,
}: {
  req: RoleRequestRow
  approving: boolean
  rejecting: boolean
  onApprove: () => void
  onReject: () => void
}) {
  const submittedAt = req.created_at
    ? new Date(req.created_at * 1000).toLocaleString("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—"

  const displayName = req.user_full_name ?? req.user_username ?? "—"
  const displayRole = req.role_name ?? req.role_code ?? req.role_id

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-semibold text-primary shrink-0">
              {initialsOf(displayName)}
            </div>
            <div className="min-w-0 space-y-1">
              <p className="font-medium truncate">{displayName}</p>
              {req.user_username && (
                <p className="text-xs text-muted-foreground -mt-1">
                  @{req.user_username}
                </p>
              )}
              {req.user_email && (
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Mail className="h-3 w-3" /> {req.user_email}
                </p>
              )}
            </div>
          </div>
          <Badge variant="outline" className="text-[10px] shrink-0">
            <Clock className="h-3 w-3 mr-1" />
            Pending
          </Badge>
        </div>

        <Separator />

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Peran yang diminta
            </p>
            <p className="font-medium mt-0.5">{displayRole}</p>
            {req.role_code && req.role_name && (
              <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
                {req.role_code}
              </p>
            )}
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Diajukan
            </p>
            <p className="font-medium mt-0.5">{submittedAt}</p>
          </div>
        </div>

        {req.reason && (
          <div className="rounded-md border bg-muted/30 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">
              Alasan Pengajuan
            </p>
            <p className="text-sm">{req.reason}</p>
          </div>
        )}

        {req.supporting_doc_url && (
          <a
            href={req.supporting_doc_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
          >
            <FileText className="h-3 w-3" /> Dokumen Pendukung
          </a>
        )}

        <Separator />

        <div className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onReject}
            disabled={approving || rejecting}
            className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            {rejecting ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Menolak...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <XCircle className="h-3.5 w-3.5" /> Tolak
              </span>
            )}
          </Button>
          <Button
            size="sm"
            onClick={onApprove}
            disabled={approving || rejecting}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {approving ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Menyetujui...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" /> Setujui
              </span>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

// ======================================================================
// Sub-komponen: daftar riwayat
// ======================================================================

function HistoryList({
  rows,
  isLoading,
  isError,
}: {
  rows: RoleRequestRow[]
  isLoading: boolean
  isError: boolean
}) {
  if (isError) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            Gagal memuat riwayat persetujuan.
          </div>
        </CardContent>
      </Card>
    )
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-20 rounded-md bg-muted/40 animate-pulse" />
        ))}
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="rounded-md border border-dashed p-8 text-center">
            <Eye className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
            <p className="text-sm text-muted-foreground">
              Belum ada riwayat persetujuan dalam scope Anda.
            </p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <ul className="space-y-2">
      {rows.map((req) => (
        <HistoryRow key={req.id} req={req} />
      ))}
    </ul>
  )
}

function HistoryRow({ req }: { req: RoleRequestRow }) {
  const status = (req.status ?? "").toLowerCase()
  const isApproved = status === "approved"
  const reviewedAt = req.reviewed_at
    ? new Date(req.reviewed_at * 1000).toLocaleString("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—"

  const displayName = req.user_full_name ?? req.user_username ?? "—"
  const displayRole = req.role_name ?? req.role_code ?? req.role_id
  const reviewer = req.reviewer_full_name ?? req.reviewer_username ?? null
  const reviewerLine = reviewer
    ? isApproved
      ? `Disetujui oleh ${reviewer}`
      : `Ditolak oleh ${reviewer}`
    : null

  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={
              "h-8 w-8 rounded-full flex items-center justify-center shrink-0 " +
              (isApproved
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300")
            }
          >
            {isApproved ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <XCircle className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">
              {displayName} → {displayRole}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Direview: {reviewedAt}
            </p>
            {reviewerLine && (
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {reviewerLine}
              </p>
            )}
          </div>
        </div>
        <Badge
          variant={isApproved ? "default" : "destructive"}
          className="text-[10px] uppercase shrink-0"
        >
          {isApproved ? "Disetujui" : "Ditolak"}
        </Badge>
      </div>

      {req.supporting_doc_url && (
        <a
          href={req.supporting_doc_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          <FileText className="h-3 w-3" /> Dokumen Pendukung
        </a>
      )}

      {!isApproved && req.rejection_note && (
        <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          <span className="font-medium">Catatan Penolakan:</span>{" "}
          {req.rejection_note}
        </div>
      )}
    </li>
  )
}

// ======================================================================
// Util
// ======================================================================

function initialsOf(name: string) {
  return (
    name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

function axiosMessage(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const body = err.response?.data as { detail?: string } | undefined
    return body?.detail ?? fallback
  }
  return fallback
}