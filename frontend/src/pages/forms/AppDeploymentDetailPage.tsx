/**
 * @pages/forms/AppDeploymentDetailPage
 *
 * Detail satu proyek aplikasi: status, resource, health check tiap service,
 * anggota kelompok, environment variables, riwayat persetujuan, dan audit.
 *
 * Backend:
 *   GET  /api/deployments/{id}
 *   GET  /api/deployments/{id}/health
 *   GET  /api/deployments/{id}/audit
 *   GET  /api/deployments/{id}/env/versions
 *   GET  /api/deployments/{id}/extensions
 */

import { useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AxiosError } from "axios"
import {
  Activity,
  CalendarClock,
  Database,
  FolderGit2,
  Loader2,
  Pencil,
  Trash2,
  Users,
} from "lucide-react"

import { PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/pages/admin/components/ConfirmDialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { ProjectCredentialsCard } from "./components/ProjectCredentialsCard"
import { useMe } from "@/api/hooks"
import { useAuthRoles } from "@/hooks/useAuthRoles"
import { isSysAdmin } from "@/lib/permissions"
import {
  useApproveDeployment,
  useDeployment,
  useDeploymentApprovals,
  useDeploymentAudit,
  useDeploymentEnvVersions,
  useDeploymentExtensions,
  useDeploymentHealth,
  useDeleteProject,
  useRejectDeployment,
  useRequestExtension,
} from "@/api/hooks"
import {
  formatWib,
  healthMeta,
  projectStatusMeta,
} from "@/lib/deployments"

function errorMessage(error: unknown): string {
  const axiosError = error as AxiosError<{ detail?: string }>
  return (
    axiosError?.response?.data?.detail ??
    "Terjadi kesalahan saat memproses permintaan"
  )
}

export default function AppDeploymentDetailPage() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const projectId = id ?? null

  const { data: project, isLoading } = useDeployment(projectId)
  const { data: me } = useMe()
  const roles = useAuthRoles()
  const { data: health } = useDeploymentHealth(projectId)
  const { data: audit } = useDeploymentAudit(projectId)
  const { data: approvals } = useDeploymentApprovals(projectId)
  const { data: envVersions } = useDeploymentEnvVersions(projectId)
  const { data: extensions } = useDeploymentExtensions(projectId)

  const approve = useApproveDeployment()
  const reject = useRejectDeployment()
  const requestExtension = useRequestExtension()
  const remove = useDeleteProject(isSysAdmin(roles))

  const [error, setError] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [showReject, setShowReject] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [extensionDays, setExtensionDays] = useState(7)
  const [extensionReason, setExtensionReason] = useState("")

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Memuat proyek...
      </div>
    )
  }

  if (!project) {
    return (
      <div className="py-20 text-center text-sm text-muted-foreground">
        Proyek tidak ditemukan atau tidak punya akses ke sana.
      </div>
    )
  }

  const meta = projectStatusMeta(project.status)
  const healthInfo = healthMeta(health?.status)
  // Persetujuan tahap 1 milik dosen pembimbing, tahap 2 milik admin.
  // Pemohon hanya melihat status, bukan tombol approve/reject.
  const isAdmin = isSysAdmin(roles)
  const isSupervisor =
    roles.includes("SINF_Role_Dosen") ||
    roles.includes("SINF_Role_DosenPembimbing") ||
    roles.includes("Dosen") ||
    (me?.user.id !== undefined &&
      (project.supervisor_id === me.user.id ||
        (project.supervisors ?? []).some((s) => s.user_id === me.user.id)))
  const isRequester = me?.user.id === project.requester_id
  const hasSupervisorStep = (approvals ?? []).some(
    (a) => a.stage === 1 && a.approver_type === "supervisor",
  )
  const supervisorApproved = (approvals ?? []).some(
    (a) =>
      a.stage === 1 &&
      a.approver_type === "supervisor" &&
      a.decision === "approved",
  )
  // Kalau viewer sudah menyetujui tahap 1, tombol disembunyikan supaya
  // tidak terlanjur menyetujui baris milik approver lain.
  const alreadyApproved = (approvals ?? []).some(
    (a) =>
      a.stage === 1 &&
      a.approver_id === me?.user.id &&
      a.decision === "approved",
  )
  const canApprove = alreadyApproved
    ? false
    : project.status === "pending_approval"
      ? isAdmin || isSupervisor
      : project.status === "ready_to_deploy"
        ? isAdmin
        : false

  // Proyek bisa dihapus oleh admin, atau oleh pemohon selama belum
  // diajukan (draft) atau sudah ditolak.
  const canDelete = !["deployed", "deploying"].includes(project.status)
    ? isAdmin || (isRequester && ["draft", "rejected"].includes(project.status))
    : false

  const handleApprove = async () => {
    setError(null)
    try {
      await approve.mutateAsync({ id: project.id })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const handleReject = async () => {
    if (!rejectReason.trim()) return
    setError(null)
    try {
      await reject.mutateAsync({ id: project.id, reason: rejectReason.trim() })
      setShowReject(false)
      setRejectReason("")
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const handleExtension = async () => {
    if (!extensionReason.trim()) return
    setError(null)
    try {
      await requestExtension.mutateAsync({
        id: project.id,
        days: extensionDays,
        reason: extensionReason.trim(),
      })
      setExtensionReason("")
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Beranda", href: "/dashboard" },
          { label: "App Deployment", href: "/forms/app-deployment" },
          { label: project.app_name },
        ]}
        title={project.app_name}
        description={project.course_name ?? project.repo_name}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => navigate(`/forms/app-deployment/${project.id}/edit`)}
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Button>
            {canApprove && (
              <>
                <Button variant="outline" onClick={() => setShowReject((v) => !v)}>
                  Tolak
                </Button>
                <Button onClick={handleApprove} disabled={approve.isPending}>
                  Setujui
                </Button>
              </>
            )}
            {canDelete && (
              <Button
                variant="outline"
                className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                onClick={() => setShowDelete(true)}
              >
                <Trash2 className="h-4 w-4" />
                Hapus
              </Button>
            )}
          </div>
        }
      />

      <ConfirmDialog
        open={showDelete}
        onOpenChange={setShowDelete}
        title="Hapus proyek deployment"
        description={
          <>
            Proyek <strong>{project.app_name}</strong> beserta anggota, env
            var, dan persetujuannya akan dihapus permanen. Repo GitHub,
            database, dan bucket tetap ada. Tindakan ini tidak bisa dibatalkan.
          </>
        }
        pending={remove.isPending}
        onConfirm={() => {
          void (async () => {
            setError(null)
            try {
              await remove.mutateAsync(project.id)
              navigate("/forms/app-deployment")
            } catch (err) {
              setError(errorMessage(err))
            }
          })()
        }}
      />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {project.status === "provisioning" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Menyiapkan resource di latar belakang
            </CardTitle>
            <CardDescription>
              Repo, database, dan bucket sedang dibuat. Halaman ini otomatis
              diperbarui setelah selesai.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {project.status === "pending_approval" && isRequester && (
        <Card>
          <CardHeader>
            <CardTitle>
              {hasSupervisorStep
                ? supervisorApproved
                  ? "Menunggu persetujuan akhir admin"
                  : "Menunggu persetujuan dosen pembimbing"
                : "Menunggu persetujuan admin"}
            </CardTitle>
            <CardDescription>
              {hasSupervisorStep
                ? supervisorApproved
                  ? "Dosen pembimbing sudah menyetujui. Pengajuan diteruskan ke admin untuk persetujuan akhir — repo, database, dan bucket dibuat setelahnya."
                  : `Pengajuan sudah dikirim ke dosen pembimbing${
                      project.supervisor_name ? ` (${project.supervisor_name})` : ""
                    }, lalu diteruskan ke admin untuk persetujuan akhir.`
                : "Pengajuan sudah dikirim ke admin untuk persetujuan akhir. Repo, database, dan bucket dibuat setelahnya."}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {showReject && (
        <Card>
          <CardHeader>
            <CardTitle>Tolak pengajuan</CardTitle>
            <CardDescription>Alasan wajib diisi.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Alasan penolakan..."
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <Button onClick={handleReject} disabled={reject.isPending}>
              Kirim penolakan
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge className={`text-[10px] ${meta.badge}`}>{meta.label}</Badge>
            {project.rejection_reason && (
              <p className="mt-2 text-xs text-red-600">{project.rejection_reason}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Kesehatan</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge className={`text-[10px] ${healthInfo.badge}`}>
              {healthInfo.label}
            </Badge>
            {health && (
              <p className="mt-2 text-xs text-muted-foreground">
                Diperiksa {formatWib(health.checked_at)}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Masa aktif</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            <p>Mulai: {formatWib(project.start_date)}</p>
            <p>Selesai: {formatWib(project.end_date)}</p>
            {project.total_extension_days > 0 && (
              <p>Perpanjangan: {project.total_extension_days} hari</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Resource</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-muted-foreground">
            <p>Port: {project.host_port ?? "-"}</p>
            <p>
              Subdomain: {project.subdomain ?? "-"}
            </p>
            <p>Database: {project.db_name ?? "-"}</p>
            <p>Bucket: {project.bucket_name ?? "-"}</p>
          </CardContent>
        </Card>
      </div>

      <ProjectCredentialsCard projectId={projectId ?? ""} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4" />
            Health check per service
          </CardTitle>
          <CardDescription>
            Status utama aplikasi ditentukan dari backend. Frontend yang
            bermasalah membuat aplikasi tampil Gangguan.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {(health?.services ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">
              Belum ada service yang dikonfigurasi.
            </p>
          )}
          {(health?.services ?? []).map((svc) => {
            const info = healthMeta(svc.status)
            return (
              <div
                key={svc.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-sm"
              >
                <span className="font-medium capitalize">{svc.name}</span>
                <Badge className={`text-[10px] ${info.badge}`}>{info.label}</Badge>
                {svc.latency_ms !== null && (
                  <span className="text-xs text-muted-foreground">
                    {svc.latency_ms} ms
                  </span>
                )}
                {svc.message && (
                  <span className="text-xs text-muted-foreground">{svc.message}</span>
                )}
                {svc.target && (
                  <span className="ml-auto truncate text-xs text-muted-foreground">
                    {svc.target}
                  </span>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderGit2 className="h-4 w-4" />
              Repository dan resource
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Repo: </span>
              <code>{project.repo_name}</code>
            </p>
            <p>
              <span className="text-muted-foreground">Branch: </span>
              {project.repo_branch}
            </p>
            <p>
              <span className="text-muted-foreground">Sumber: </span>
              {project.repo_source}
            </p>
            {project.repo_url && (
              <p>
                <span className="text-muted-foreground">Link: </span>
                <a
                  href={project.repo_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {project.repo_url}
                </a>
              </p>
            )}
            <Separator />
            <p className="flex items-center gap-2">
              <Database className="h-4 w-4 text-muted-foreground" />
              {project.db_name ?? "Tanpa database"}
              {project.db_host && (
                <span className="text-muted-foreground">
                  {" "}
                  ({project.db_host}:{project.db_port})
                </span>
              )}
            </p>
            <p className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-muted-foreground" />
              {project.bucket_name ?? "Tanpa bucket"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              Anggota kelompok
            </CardTitle>
            <CardDescription>
              Pemohon menjadi ketua kelompok secara default.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {project.members.length === 0 && (
              <p className="text-sm text-muted-foreground">Belum ada anggota.</p>
            )}
            {project.members.map((m) => (
              <div
                key={m.id}
                className="flex items-center gap-2 text-sm"
              >
                <span className={m.removed_at ? "line-through opacity-60" : ""}>
                  {m.full_name ?? m.username ?? m.user_id}
                </span>
                {m.is_leader && (
                  <Badge variant="outline" className="text-[10px]">
                    Ketua
                  </Badge>
                )}
                {m.removed_at && (
                  <Badge variant="outline" className="text-[10px]">
                    Dikeluarkan
                  </Badge>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Environment variables</CardTitle>
          <CardDescription>
            Nilai private tidak pernah ditampilkan, hanya kunci dan versi.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {project.env_vars.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Belum ada environment variable.
            </p>
          )}
          {project.env_vars.map((v) => (
            <div
              key={v.key}
              className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-sm"
            >
              <code>{v.key}</code>
              <Badge variant="outline" className="text-[10px]">
                {v.is_private ? "Private" : "Terkelola"}
              </Badge>
              <span className="ml-auto text-xs text-muted-foreground">
                v{v.current_version}
              </span>
            </div>
          ))}
          {(envVersions ?? []).length > 0 && (
            <>
              <Separator />
              <p className="text-xs font-medium text-muted-foreground">
                Riwayat versi
              </p>
              {(envVersions ?? []).slice(0, 5).map((v) => (
                <p key={v.version} className="text-xs text-muted-foreground">
                  v{v.version} — {v.changed_keys.join(", ") || "-"} (
                  {formatWib(v.created_at)})
                </p>
              ))}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Perpanjangan masa aktif</CardTitle>
          <CardDescription>
            Total perpanjangan satu proyek maksimal 14 hari.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {(extensions ?? []).map((e) => (
            <div
              key={e.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-sm"
            >
              <span>+{e.days} hari</span>
              <span className="text-xs text-muted-foreground">{e.reason}</span>
              <Badge variant="outline" className="ml-auto text-[10px]">
                {e.status}
              </Badge>
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Hari</Label>
              <Input
                type="number"
                className="w-24"
                value={extensionDays}
                onChange={(e) => setExtensionDays(Number(e.target.value))}
              />
            </div>
            <div className="min-w-64 flex-1 space-y-1">
              <Label className="text-xs">Alasan</Label>
              <Input
                value={extensionReason}
                onChange={(e) => setExtensionReason(e.target.value)}
                placeholder="Alasan perpanjangan"
              />
            </div>
            <Button
              variant="outline"
              onClick={handleExtension}
              disabled={requestExtension.isPending}
            >
              Ajukan
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Jejak audit</CardTitle>
          <CardDescription>
            Setiap perubahan penting tercatat dan dapat dilacak.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-1">
          {(audit ?? []).slice(0, 20).map((a) => (
            <p key={a.id} className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{a.action}</span> ·{" "}
              {a.entity} — {formatWib(a.created_at)}
            </p>
          ))}
          {(audit ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">Belum ada jejak audit.</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
