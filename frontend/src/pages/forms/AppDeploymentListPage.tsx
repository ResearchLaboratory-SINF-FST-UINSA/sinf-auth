/**
 * @pages/forms/AppDeploymentListPage
 *
 * Daftar proyek aplikasi yang bisa diakses user (pemohon, ketua kelompok,
 * anggota, dosen pembimbing). Admin melihat semua proyek.
 *
 * Backend:
 *   GET  /api/deployments
 *   POST /api/deployments
 */

import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  ArrowRight,
  Filter,
  FolderGit2,
  Loader2,
  Plus,
  Rocket,
  Search,
} from "lucide-react"

import { PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useDeployments } from "@/api/hooks"
import {
  CATEGORY_OPTIONS,
  formatWib,
  projectStatusMeta,
} from "@/lib/deployments"

const STATUS_FILTERS = [
  { value: "", label: "Semua status" },
  { value: "draft", label: "Draft" },
  { value: "pending_approval", label: "Menunggu Persetujuan" },
  { value: "provisioning", label: "Menyiapkan Resource" },
  { value: "rejected", label: "Ditolak" },
  { value: "repo_ready", label: "Repo Ready" },
  { value: "ready_to_deploy", label: "Ready to Deploy" },
  { value: "deployed", label: "Deployed" },
  { value: "suspended", label: "Suspended" },
  { value: "archived", label: "Archived" },
]

export default function AppDeploymentListPage() {
  const navigate = useNavigate()
  const [status, setStatus] = useState("")
  const [query, setQuery] = useState("")
  const { data: projects, isLoading, isError } = useDeployments(status || undefined)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return projects ?? []
    return (projects ?? []).filter(
      (p) =>
        p.app_name.toLowerCase().includes(q) ||
        p.repo_name.toLowerCase().includes(q) ||
        (p.course_name ?? "").toLowerCase().includes(q),
    )
  }, [projects, query])

  const categoryLabel = (value: string) =>
    CATEGORY_OPTIONS.find((c) => c.value === value)?.label ?? value

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Beranda", href: "/dashboard" },
          { label: "App Deployment" },
        ]}
        title="App Deployment"
        description="Ajukan dan pantau aplikasi milik Anda dari inisiasi sampai deploy."
        actions={
          <Button onClick={() => navigate("/forms/app-deployment/new")}>
            <Plus className="h-4 w-4" />
            Ajukan Proyek
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama aplikasi atau repo..."
            className="pl-8"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat proyek...
        </div>
      )}

      {isError && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-destructive">
            Gagal memuat daftar proyek. Coba muat ulang halaman.
          </CardContent>
        </Card>
      )}

      {!isLoading && !isError && filtered.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <FolderGit2 className="h-9 w-9 text-muted-foreground" />
            <p className="text-sm font-medium">Belum ada proyek</p>
            <p className="text-sm text-muted-foreground">
              Mulai dengan mengajukan proyek baru tahap 1 — inisiasi.
            </p>
            <Button onClick={() => navigate("/forms/app-deployment/new")}>
              <Plus className="h-4 w-4" />
              Ajukan Proyek
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((p) => {
          const meta = projectStatusMeta(p.status)
          return (
            <Card key={p.id}>
              <CardHeader>
                <CardTitle className="truncate">{p.app_name}</CardTitle>
                <CardDescription className="truncate">
                  {p.repo_name || "Repo belum dibuat"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge className={`text-[10px] ${meta.badge}`}>{meta.label}</Badge>
                  <Badge variant="outline" className="text-[10px]">
                    {categoryLabel(p.category)}
                  </Badge>
                  {p.always_active && (
                    <Badge variant="outline" className="text-[10px]">
                      Always-active
                    </Badge>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <dt>Mulai</dt>
                  <dd className="text-right">{formatWib(p.start_date)}</dd>
                  <dt>Selesai</dt>
                  <dd className="text-right">{formatWib(p.end_date)}</dd>
                  <dt>Port</dt>
                  <dd className="text-right">{p.host_port ?? "-"}</dd>
                  <dt>Subdomain</dt>
                  <dd className="truncate text-right">
                    {p.subdomain ?? "-"}
                  </dd>
                </dl>
                {p.rejection_reason && (
                  <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-700 dark:text-red-300">
                    Ditolak: {p.rejection_reason}
                  </p>
                )}
              </CardContent>
              <CardFooter>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => navigate(`/forms/app-deployment/${p.id}`)}
                >
                  <Rocket className="h-3.5 w-3.5" />
                  Detail
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </CardFooter>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
