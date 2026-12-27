/**
 * @pages/forms/AppDeploymentFormPage
 *
 * Wadah form modul App Deployment:
 *   - `/forms/app-deployment/new`      → membuat record tahap 1 (Draft).
 *   - `/forms/app-deployment/:id/edit` → mengedit tahap 1 dan tahap 2.
 *
 * Tahap 1 dan tahap 2 adalah dua form terpisah untuk satu record yang sama
 * (PRD bagian 7 dan 10), jadi keduanya tinggal di tab.
 */

import { useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AxiosError } from "axios"
import { Loader2 } from "lucide-react"

import { PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import {
  useCreateDeployment,
  useDeployment,
  useSaveStage2,
  useSubmitStage1,
  useSubmitStage2,
  useUpdateDeployment,
} from "@/api/hooks"
import type { Stage1Payload, Stage2Payload } from "@/api/endpoints/deployment.service"
import { projectStatusMeta } from "@/lib/deployments"
import { Stage1Form } from "./components/Stage1Form"
import { Stage2Form } from "./components/Stage2Form"

type Tab = "stage1" | "stage2"

function errorMessage(error: unknown): string {
  const axiosError = error as AxiosError<{ detail?: string }>
  const detail = axiosError?.response?.data?.detail
  if (typeof detail === "string") return detail
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: string }
    return first?.msg ?? "Terjadi kesalahan"
  }
  return "Terjadi kesalahan"
}

export default function AppDeploymentFormPage() {
  const navigate = useNavigate()
  const { id } = useParams<{ id?: string }>()
  const isNew = !id

  const [tab, setTab] = useState<Tab>("stage1")
  const [error, setError] = useState<string | null>(null)

  const { data: project, isLoading } = useDeployment(isNew ? null : (id ?? null))
  const createDeployment = useCreateDeployment()
  const updateDeployment = useUpdateDeployment()
  const saveStage2 = useSaveStage2()
  const submitStage1 = useSubmitStage1()
  const submitStage2 = useSubmitStage2()

  const pending =
    createDeployment.isPending ||
    updateDeployment.isPending ||
    saveStage2.isPending ||
    submitStage1.isPending ||
    submitStage2.isPending

  /** Simpan tahap 1. `thenId` mengembalikan id proyek untuk navigasi. */
  const handleSaveStage1 = async (
    payload: Stage1Payload,
    thenSubmit = false,
  ) => {
    setError(null)
    try {
      if (isNew) {
        const created = await createDeployment.mutateAsync(payload)
        if (thenSubmit) {
          await submitStage1.mutateAsync(created.id)
        }
        navigate(`/forms/app-deployment/${created.id}/edit`)
        return
      }
      await updateDeployment.mutateAsync({ id: id!, payload })
      if (thenSubmit) {
        await submitStage1.mutateAsync(id!)
      }
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const handleSaveStage2 = async (payload: Stage2Payload, thenSubmit = false) => {
    if (!id) return
    setError(null)
    try {
      await saveStage2.mutateAsync({ id, payload })
      if (thenSubmit) {
        await submitStage2.mutateAsync(id)
      }
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (!isNew && isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Memuat proyek...
      </div>
    )
  }

  const meta = project ? projectStatusMeta(project.status) : null
  const stage2Open =
    project &&
    ["repo_ready", "ready_to_deploy", "deployed"].includes(project.status)

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Beranda", href: "/dashboard" },
          { label: "App Deployment", href: "/forms/app-deployment" },
          { label: isNew ? "Ajukan Proyek" : project?.app_name ?? "Proyek" },
        ]}
        title={isNew ? "Ajukan Proyek" : (project?.app_name ?? "Proyek")}
        description={
          isNew
            ? "Tahap 1 — inisiasi proyek: identitas, informasi dasar, repository, dan resource."
            : "Lengkapi tahap 1 dan tahap 2 untuk aplikasi ini."
        }
        actions={
          !isNew && project ? (
            <Button variant="outline" onClick={() => navigate(`/forms/app-deployment/${project.id}`)}>
              Lihat detail
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {meta && (
        <div className="flex items-center gap-2 text-sm">
          <span className={`rounded-md px-2 py-0.5 text-xs ${meta.badge}`}>
            {meta.label}
          </span>
          <span className="text-muted-foreground">{project?.repo_name}</span>
        </div>
      )}

      {!isNew && (
        <div className="flex gap-1 rounded-lg border border-border/70 p-1">
          <button
            type="button"
            onClick={() => setTab("stage1")}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              tab === "stage1"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Tahap 1 — Inisiasi
          </button>
          <button
            type="button"
            disabled={!stage2Open}
            onClick={() => setTab("stage2")}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-40 ${
              tab === "stage2"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Tahap 2 — Deploy
          </button>
        </div>
      )}

      {tab === "stage1" && (
        <Stage1Form
          project={project}
          submitting={pending}
          onSave={(payload) => handleSaveStage1(payload)}
          onSubmit={
            project && ["draft", "rejected"].includes(project.status)
              ? (payload) => handleSaveStage1(payload, true)
              : undefined
          }
        />
      )}

      {tab === "stage2" && project && (
        <Stage2Form
          project={project}
          submitting={pending}
          onSave={(payload) => handleSaveStage2(payload)}
          onSubmit={
            ["repo_ready", "ready_to_deploy"].includes(project.status)
              ? (payload) => handleSaveStage2(payload, true)
              : undefined
          }
        />
      )}
    </div>
  )
}
