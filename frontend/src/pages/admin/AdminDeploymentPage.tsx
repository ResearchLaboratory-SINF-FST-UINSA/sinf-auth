/**
 * @pages/admin/AdminDeploymentPage
 *
 * Panel admin modul App Deployment (PRD bagian 26–28):
 *   - status integrasi eksternal (GitHub / Portainer / Cloudflare / Vault)
 *   - antrean deploy: execute deploy untuk proyek yang sudah siap
 *   - suspend, arsip, dan(always-active)
 *   - impor master kode MK dari CSV
 */

import { useRef, useState } from "react"
import { AxiosError } from "axios"
import {
  AppWindow,
  Archive,
  CheckCircle2,
  CircleSlash,
  CloudUpload,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react"

import { PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  useApproveDeployment,
  useArchiveProject,
  useDeployments,
  useDeleteProject,
  useDeployProject,
  useIntegrationStatus,
  usePortainerEndpoints,
  useProvisionProjectResources,
  useSyncDeploymentApp,
  useRejectDeployment,
  useSetAlwaysActive,
  useSuspendProject,
} from "@/api/hooks"
import { deploymentService } from "@/api/endpoints/deployment.service"
import { formatWib, projectStatusMeta } from "@/lib/deployments"
import DeploymentConfigCard from "./components/DeploymentConfigCard"
import { ConfirmDialog } from "./components/ConfirmDialog"

const INTEGRATION_LABELS: Record<string, string> = {
  github: "GitHub",
  portainer: "Portainer",
  cloudflare: "Cloudflare DNS",
  docker_secrets: "Docker Secrets",
}

function errorMessage(error: unknown): string {
  const axiosError = error as AxiosError<{ detail?: string }>
  return axiosError?.response?.data?.detail ?? "Terjadi kesalahan"
}

export default function AdminDeploymentPage() {
  const { data: projects } = useDeployments()
  const { data: portainerEndpoints } = usePortainerEndpoints(true)

  const environmentLabel = (endpointId?: number | null): string => {
    if (!endpointId) return "default admin"
    const found = (portainerEndpoints ?? []).find((ep) => ep.id === endpointId)
    return found ? `${found.id} | ${found.name} (${found.type})` : `id ${endpointId}`
  }
  const { data: integrations } = useIntegrationStatus(true)

  const deploy = useDeployProject()
  const suspend = useSuspendProject()
  const archive = useArchiveProject()
  const setAlwaysActive = useSetAlwaysActive()
  const provision = useProvisionProjectResources()
  const syncApp = useSyncDeploymentApp()
  const approve = useApproveDeployment()
  const reject = useRejectDeployment()
  const remove = useDeleteProject(true)
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState("")

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const queue = (projects ?? []).filter((p) =>
    ["pending_approval", "ready_to_deploy"].includes(p.status),
  )
  const deployed = (projects ?? []).filter((p) => p.status === "deployed")
  // "provisioning" ikut ditampilkan: kalau prosesnya macet, admin bisa
  // menjalankan ulang provisioning dari sini.
  const withResources = (projects ?? []).filter((p) =>
    ["repo_ready", "ready_to_deploy", "deployed", "provisioning"].includes(p.status),
  )
  // Proyek yang sedang berjalan harus diarsipkan lebih dulu sebelum dihapus.
  const deletable = (projects ?? []).filter(
    (p) => !["deployed", "deploying"].includes(p.status),
  )

  const run = async (fn: () => Promise<unknown>) => {
    setError(null)
    setNotice(null)
    try {
      await fn()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const handleImport = async (file: File) => {
    setImporting(true)
    setError(null)
    setNotice(null)
    try {
      const result = await deploymentService.importCourseCodes(file)
      setNotice(
        `Impor selesai: ${result.success_rows} baris berhasil, ${result.failed_rows} gagal.`,
      )
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Beranda", href: "/dashboard" },
          { label: "Admin", href: "/admin" },
          { label: "App Deployment" },
        ]}
        title="App Deployment"
        description="Antrean deploy, kontrol lifecycle aplikasi, dan master kode MK."
      />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Status integrasi</CardTitle>
          <CardDescription>
            Integrasi yang belum dikonfigurasi berjalan dalam mode simulasi —
            alur tetap bisa diuji tanpa kredensial asli.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {Object.keys(INTEGRATION_LABELS).map((key) => {
            const configured = integrations?.[key]
            return (
              <Badge
                key={key}
                variant="outline"
                className={`gap-1.5 text-[11px] ${
                  configured ? "text-emerald-600" : "text-muted-foreground"
                }`}
              >
                {configured ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <CircleSlash className="h-3 w-3" />
                )}
                {INTEGRATION_LABELS[key]} — {configured ? "terpasang" : "simulasi"}
              </Badge>
            )
          })}
        </CardContent>
      </Card>

      <DeploymentConfigCard />

      <Card>
        <CardHeader>
          <CardTitle>Antrean deploy</CardTitle>
          <CardDescription>
            Proyek yang tahap 2-nya sudah disetujui dan siap dieksekusi.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {queue.length === 0 && (
            <p className="text-sm text-muted-foreground">Antrean kosong.</p>
          )}
          {queue.map((p) => {
            const meta = projectStatusMeta(p.status)
            return (
              <div
                key={p.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{p.app_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.repo_name} · {p.requester_name ?? p.requester_id} ·{" "}
                    {formatWib(p.updated_at)}
                  </p>
                </div>
                <Badge className={`text-[10px] ${meta.badge}`}>{meta.label}</Badge>
                <div className="ml-auto flex items-center gap-1.5">
                  {p.status === "pending_approval" && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reject.isPending}
                        onClick={() => {
                          setRejectingId(rejectingId === p.id ? null : p.id)
                          setRejectReason("")
                        }}
                      >
                        Tolak
                      </Button>
                      <Button
                        size="sm"
                        disabled={approve.isPending}
                        onClick={() =>
                          run(() => approve.mutateAsync({ id: p.id }))
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Setujui
                      </Button>
                    </>
                  )}
                  {rejectingId === p.id && (
                    <div className="flex w-full items-center gap-2 pt-1">
                      <Input
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Alasan penolakan…"
                        className="h-8"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reject.isPending || !rejectReason.trim()}
                        onClick={() =>
                          run(async () => {
                            await reject.mutateAsync({
                              id: p.id,
                              reason: rejectReason.trim(),
                            })
                            setRejectingId(null)
                            setRejectReason("")
                          })
                        }
                      >
                        Kirim penolakan
                      </Button>
                    </div>
                  )}
                  {p.status === "ready_to_deploy" && (
                    <Button
                      size="sm"
                      disabled={deploy.isPending}
                      onClick={() => run(() => deploy.mutateAsync(p.id))}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Deploy
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={suspend.isPending}
                    onClick={() => run(() => suspend.mutateAsync(p.id))}
                  >
                    <CircleSlash className="h-3.5 w-3.5" />
                    Suspend
                  </Button>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Aplikasi aktif</CardTitle>
          <CardDescription>
            Kontrol masa aktif, penandaan always-active, dan arsip.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {deployed.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Belum ada aplikasi yang aktif.
            </p>
          )}
          {deployed.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center gap-3 rounded-md border border-border/60 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{p.app_name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.subdomain ? `https://${p.subdomain}.sinflab.my.id` : "-"} ·{" "}
                  {p.host_port ?? "tanpa port"}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={Boolean(p.always_active)}
                    onCheckedChange={(checked) =>
                      run(() => setAlwaysActive.mutateAsync({ id: p.id, active: checked }))
                    }
                  />
                  Always-active
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={suspend.isPending}
                  onClick={() => run(() => suspend.mutateAsync(p.id))}
                >
                  <CircleSlash className="h-3.5 w-3.5" />
                  Suspend
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={archive.isPending}
                  onClick={() => run(() => archive.mutateAsync(p.id))}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Arsip
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Resource proyek</CardTitle>
          <CardDescription>
            Repo GitHub, database, dan bucket dibuat otomatis saat tahap 1
            disetujui. Tombol di bawah menjalankan ulang provisioning kalau
            ada resource yang gagal dibuat.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {withResources.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Belum ada proyek dengan resource.
            </p>
          )}
          {withResources.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{p.app_name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.repo_url ? (
                    <a
                      href={p.repo_url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline-offset-2 hover:underline"
                    >
                      {p.repo_url}
                    </a>
                  ) : (
                    "repo belum dibuat"
                  )}
                  {" · "}
                  db: {p.db_name ?? "-"}
                  {" · "}
                  bucket: {p.bucket_name ?? "-"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  Environment: {environmentLabel(p.portainer_endpoint_id)}
                </p>
              </div>
              <Button
                className="ml-auto"
                size="sm"
                variant="outline"
                disabled={syncApp.isPending}
                title="Sinkronkan proyek ini ke daftar aplikasi portal (Admin Configuration)"
                onClick={() => run(() => syncApp.mutateAsync(p.id))}
              >
                <AppWindow className="h-3.5 w-3.5" />
                Sinkronkan ke aplikasi
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={provision.isPending}
                onClick={() => run(() => provision.mutateAsync(p.id))}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Provision ulang
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hapus proyek</CardTitle>
          <CardDescription>
            Menghapus proyek beserta anggota, env var, dan persetujuannya.
            Aplikasi yang sedang berjalan harus diarsipkan lebih dulu. Repo
            GitHub, database, dan bucket tidak ikut terhapus.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {deletable.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Tidak ada proyek yang bisa dihapus.
            </p>
          )}
          {deletable.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center gap-3 rounded-md border border-border/60 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{p.app_name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.repo_name ?? "-"} ·{" "}
                  {projectStatusMeta(p.status)?.label ?? p.status}
                </p>
              </div>
              <Button
                className="ml-auto"
                size="sm"
                variant="outline"
                disabled={remove.isPending}
                onClick={() => setDeleting({ id: p.id, name: p.app_name })}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Master kode mata kuliah</CardTitle>
          <CardDescription>
            Impor CSV dengan header <code>code,name</code> dan opsional{" "}
            <code>short_code</code>. Kode yang sudah ada diperbarui.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            disabled={importing}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleImport(file)
            }}
          />
          {importing && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Mengimpor...
            </p>
          )}
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <CloudUpload className="h-3.5 w-3.5" />
            76 kode MK sudah ter-seed. Impor dipakai untuk menambah atau
            memperbarui kode, misalnya menambah short_code.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileRef.current?.click()}
            disabled={importing}
          >
            <Upload className="h-3.5 w-3.5" />
            Pilih file CSV
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title="Hapus proyek deployment"
        description={
          <>
            Proyek <strong>{deleting?.name}</strong> beserta anggota, env var,
            dan persetujuannya akan dihapus permanen. Repo GitHub, database,
            dan bucket tetap ada. Tindakan ini tidak bisa dibatalkan.
          </>
        }
        pending={remove.isPending}
        onConfirm={() => {
          if (!deleting) return
          void run(async () => {
            await remove.mutateAsync(deleting.id)
            setDeleting(null)
            setNotice(`Proyek "${deleting.name}" berhasil dihapus.`)
          })
        }}
      />
    </div>
  )
}
