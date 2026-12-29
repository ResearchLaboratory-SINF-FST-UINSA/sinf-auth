/**
 * @pages/forms/components/Stage2Form
 *
 * Form Tahap 2 — Lengkapi dan Ajukan Deploy (PRD bagian 10).
 *
 *   10.1 Spesifikasi teknis   — arsitektur, build, port, health check, volume
 *   10.2 Subdomain dan domain  — subdomain, custom domain, CORS
 *   10.3 Environment           — env terkelola (terlihat) & private (rahasia)
 *   10.4 Kredensial demo       — username & password untuk QC
 *   10.5 Catatan admin         — catatan khusus admin
 *   10.6 Kepatuhan             — checklist sebelum submit
 */

import { useMemo, useState } from "react"
import { Code2, Loader2, Plus, Save, Send, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { SearchCombobox } from "@/components/ui/search-combobox"
import { usePortainerEndpoints, useRoles } from "@/api/hooks"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type {
  DeploymentProject,
  ServiceInput,
  Stage2Payload,
} from "@/api/endpoints/deployment.service"
import {
  ARCHITECTURE_OPTIONS,
  BUILD_METHOD_OPTIONS,
  SERVICE_OPTIONS,
} from "@/lib/deployments"

/** Checklist kepatuhan (PRD bagian 10.6). */
const COMPLIANCE_ITEMS = [
  "Repo dibuat atau di-fork di labsifst.",
  "Tidak ada kredensial hardcode di Git.",
  "Aplikasi di-suspend setelah masa aktif habis, kecuali ditandai always-active oleh admin.",
  "Data demo di-reset setelah 1 hari.",
  "Endpoint health tidak memerlukan login dan tidak melakukan redirect.",
  "Aplikasi memakai SSO SINF Gate via Keycloak.",
]

/** Penanda bagian private pada tampilan .env mentah. */
const ENV_PRIVATE_MARKER = "# --- PRIVATE ---"

type EnvPair = { key: string; value: string }

function envToRaw(system: EnvPair[], priv: EnvPair[]): string {
  const head = system.map((e) => `${e.key}=${e.value}`).join("\n")
  if (priv.length === 0) return head
  const tail = priv.map((e) => `${e.key}=${e.value}`).join("\n")
  return `${head}\n${ENV_PRIVATE_MARKER}\n${tail}`
}

function rawToEnv(raw: string): { system: EnvPair[]; priv: EnvPair[] } {
  const system: EnvPair[] = []
  const priv: EnvPair[] = []
  let target = system
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) {
      if (trimmed === ENV_PRIVATE_MARKER) target = priv
      continue
    }
    const idx = trimmed.indexOf("=")
    const key = idx === -1 ? trimmed : trimmed.slice(0, idx).trim()
    const value = idx === -1 ? "" : trimmed.slice(idx + 1)
    if (!key) continue
    target.push({ key, value })
  }
  return { system, priv }
}

function defaultService(name: ServiceInput["name"]): ServiceInput {
  return {
    name,
    display_name:
      SERVICE_OPTIONS.find((s) => s.value === name)?.label ?? name,
    build_file: "./Dockerfile",
    internal_port: name === "frontend" ? 3000 : name === "backend" ? 8000 : null,
    health_url: null,
    health_path: "/health",
    health_timeout_ms: 5000,
    persistent_volume: false,
    volume_path: null,
    volume_size_mb: null,
    cpu_limit: null,
    memory_limit_mb: null,
  }
}

interface Stage2FormProps {
  project?: DeploymentProject | null
  submitting: boolean
  onSave: (payload: Stage2Payload) => void
  onSubmit?: (payload: Stage2Payload) => void
}

export function Stage2Form({
  project,
  submitting,
  onSave,
  onSubmit,
}: Stage2FormProps) {
  const [architecture, setArchitecture] = useState<string>(
    project?.architecture ?? "single",
  )
  const [buildMethod, setBuildMethod] = useState<string>(
    project?.build_method ?? "dockerfile",
  )
  const [buildFile, setBuildFile] = useState<string>(
    project?.build_file ?? "./Dockerfile",
  )
  const [services, setServices] = useState<ServiceInput[]>(
    project?.services.length
      ? project.services.map((s) => ({
          name: s.name,
          display_name: s.display_name,
          build_file: s.build_file,
          internal_port: s.internal_port,
          health_url: s.health_url,
          health_path: s.health_path,
          health_timeout_ms: s.health_timeout_ms,
          persistent_volume: s.persistent_volume,
          volume_path: s.volume_path,
          volume_size_mb: s.volume_size_mb,
          cpu_limit: s.cpu_limit,
          memory_limit_mb: s.memory_limit_mb,
        }))
      : [defaultService("backend")],
  )
  const [subdomain, setSubdomain] = useState<string>(project?.subdomain ?? "")
  const [iconUrl, setIconUrl] = useState<string>(project?.icon_url ?? "")
  const [customDomain, setCustomDomain] = useState<string>(
    project?.custom_domain ?? "",
  )
  const [corsOrigins, setCorsOrigins] = useState<string[]>(
    project?.cors_origins ?? [],
  )
  const [endpointId, setEndpointId] = useState<string>(
    project?.portainer_endpoint_id ? String(project.portainer_endpoint_id) : "",
  )
  const { data: portainerEndpoints } = usePortainerEndpoints(true)
  const [envPrivate, setEnvPrivate] = useState<
    { key: string; value: string }[]
  >([])
  const [envSystem, setEnvSystem] = useState<{ key: string; value: string }[]>([])
  const [devMode, setDevMode] = useState(false)
  const [envRaw, setEnvRaw] = useState("")
  const [demoUsername, setDemoUsername] = useState<string>(
    project?.demo_username ?? "",
  )
  const [demoRole, setDemoRole] = useState<string>(project?.demo_role ?? "")
  const { data: roles } = useRoles()
  const roleOptions = useMemo(
    () =>
      (roles ?? []).map((r) => ({
        value: r.code,
        label: r.name,
        description: r.code,
      })),
    [roles],
  )
  const [demoPassword, setDemoPassword] = useState<string>("")
  const [demoNotes, setDemoNotes] = useState<string>(project?.demo_notes ?? "")
  const [compliance, setCompliance] = useState<boolean[]>(
    COMPLIANCE_ITEMS.map(() => false),
  )

  const complianceDone = compliance.every(Boolean)

  const canSubmit = useMemo(() => {
    if (!subdomain.trim()) return false
    if (services.length === 0) return false
    if (!demoUsername.trim() || !demoPassword) return false
    return complianceDone
  }, [subdomain, services, demoUsername, demoPassword, complianceDone])

  const updateService = (index: number, patch: Partial<ServiceInput>) => {
    setServices((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    )
  }

  const buildPayload = (): Stage2Payload => ({
    architecture: architecture as Stage2Payload["architecture"],
    build_method: buildMethod as Stage2Payload["build_method"],
    build_file: buildFile.trim() || null,
    subdomain: subdomain.trim(),
    custom_domain: customDomain.trim() || null,
    icon_url: iconUrl.trim() || null,
    cors_origins: corsOrigins.map((o) => o.trim()).filter(Boolean),
    portainer_endpoint_id: endpointId ? Number(endpointId) : null,
    services,
    env_private: envPrivate.filter((e) => e.key.trim()),
    env_system: envSystem.filter((e) => e.key.trim()),
    demo_username: demoUsername.trim(),
    demo_role: demoRole.trim() || null,
    demo_password: demoPassword || null,
    demo_notes: demoNotes.trim() || null,
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Spesifikasi teknis</CardTitle>
          <CardDescription>
            Arsitektur, metode build, dan health check tiap service.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="s2-arch">Arsitektur *</Label>
              <select
                id="s2-arch"
                value={architecture}
                onChange={(e) => setArchitecture(e.target.value)}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {ARCHITECTURE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="s2-build">Metode build *</Label>
              <select
                id="s2-build"
                value={buildMethod}
                onChange={(e) => setBuildMethod(e.target.value)}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {BUILD_METHOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="s2-buildfile">Lokasi file build *</Label>
              <Input
                id="s2-buildfile"
                value={buildFile}
                onChange={(e) => setBuildFile(e.target.value)}
                placeholder="./Dockerfile"
              />
            </div>
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Service</Label>
              <div className="flex gap-1.5">
                {SERVICE_OPTIONS.filter(
                  (o) => !services.some((s) => s.name === o.value),
                ).map((o) => (
                  <Button
                    key={o.value}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() =>
                      setServices([...services, defaultService(o.value)])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {o.label}
                  </Button>
                ))}
              </div>
            </div>

            {services.map((svc, index) => (
              <div
                key={svc.name}
                className="space-y-3 rounded-lg border border-border/70 p-3"
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">
                    {svc.display_name ?? svc.name}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setServices(services.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-2">
                    <Label>Internal port</Label>
                    <Input
                      type="number"
                      value={svc.internal_port ?? ""}
                      onChange={(e) =>
                        updateService(index, {
                          internal_port: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Health URL</Label>
                    <Input
                      value={svc.health_url ?? ""}
                      placeholder="http://app-backend:8000"
                      onChange={(e) =>
                        updateService(index, { health_url: e.target.value || null })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Health path</Label>
                    <Input
                      value={svc.health_path ?? "/health"}
                      onChange={(e) =>
                        updateService(index, { health_path: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Timeout (ms)</Label>
                    <Input
                      type="number"
                      value={svc.health_timeout_ms ?? 5000}
                      onChange={(e) =>
                        updateService(index, {
                          health_timeout_ms: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>File build</Label>
                    <Input
                      value={svc.build_file ?? ""}
                      onChange={(e) =>
                        updateService(index, { build_file: e.target.value || null })
                      }
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Switch
                    checked={Boolean(svc.persistent_volume)}
                    onCheckedChange={(checked) =>
                      updateService(index, { persistent_volume: checked })
                    }
                  />
                  <Label className="text-xs font-normal">
                    Persistent volume (upload file lokal)
                  </Label>
                </div>

                {svc.persistent_volume && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Path volume</Label>
                      <Input
                        value={svc.volume_path ?? ""}
                        placeholder="/data/uploads"
                        onChange={(e) =>
                          updateService(index, { volume_path: e.target.value || null })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Kapasitas (MB)</Label>
                      <Input
                        type="number"
                        value={svc.volume_size_mb ?? ""}
                        onChange={(e) =>
                          updateService(index, {
                            volume_size_mb: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Health URL harus dapat dijangkau dari container backend. Validasi
            dilakukan saat pengajuan tahap 2.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Subdomain dan domain</CardTitle>
          <CardDescription>
            Alamat publik aplikasi dan aturan CORS.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="s2-subdomain">Subdomain *</Label>
            <Input
              id="s2-subdomain"
              value={subdomain}
              onChange={(e) => setSubdomain(e.target.value)}
              placeholder="inventaris-lab"
            />
            <p className="text-[11px] text-muted-foreground">
              Preview:{" "}
              <code>
                https://{subdomain || "subdomain"}.sinflab.my.id
              </code>
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="s2-icon">URL Ikon (opsional)</Label>
            <Input
              id="s2-icon"
              type="url"
              value={iconUrl}
              onChange={(e) => setIconUrl(e.target.value)}
              placeholder="https://...ikon.png"
            />
            <p className="text-[11px] text-muted-foreground">
              Ikon yang dipakai di daftar aplikasi portal — kolomnya sama
              dengan aplikasi yang didaftarkan manual oleh admin.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="s2-endpoint">Environment Portainer</Label>
            <select
              id="s2-endpoint"
              value={endpointId}
              onChange={(e) => setEndpointId(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="">Ikuti default admin</option>
              {(portainerEndpoints ?? []).map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.id} | {ep.name} ({ep.type})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              Environment tempat stack aplikasi ini dijalankan. Kosongkan untuk
              memakai environment default yang diset admin.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="s2-custom-domain">Custom domain</Label>
            <Input
              id="s2-custom-domain"
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              placeholder="app.kampus.example — perlu persetujuan admin"
            />
          </div>

          <div className="space-y-2">
            <Label>Origin yang diizinkan (CORS)</Label>
            {corsOrigins.map((origin, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  value={origin}
                  placeholder="https://sinflab.my.id"
                  onChange={(e) => {
                    const next = [...corsOrigins]
                    next[index] = e.target.value
                    setCorsOrigins(next)
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setCorsOrigins(corsOrigins.filter((_, i) => i !== index))
                  }
                >
                  Hapus
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCorsOrigins([...corsOrigins, ""])}
            >
              Tambah origin
            </Button>
            <p className="text-[11px] text-muted-foreground">
              Default menolak lintas origin. Wildcard <code>*</code> tidak
              diizinkan bila aplikasi memakai kredensial.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>Environment variables</CardTitle>
              <CardDescription>
                Nilai private terenkripsi dan tidak pernah dibaca admin.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-muted-foreground" />
              <Label
                htmlFor="s2-dev-mode"
                className="text-xs font-normal text-muted-foreground"
              >
                Mode developer
              </Label>
              <Switch
                id="s2-dev-mode"
                checked={devMode}
                onCheckedChange={(checked) => {
                  if (checked) setEnvRaw(envToRaw(envSystem, envPrivate))
                  setDevMode(checked)
                }}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {devMode ? (
            <div className="space-y-2">
              <Label htmlFor="s2-env-raw">Isi file .env</Label>
              <Textarea
                id="s2-env-raw"
                rows={12}
                spellCheck={false}
                value={envRaw}
                onChange={(e) => {
                  setEnvRaw(e.target.value)
                  const parsed = rawToEnv(e.target.value)
                  setEnvSystem(parsed.system)
                  setEnvPrivate(parsed.priv)
                }}
                className="font-mono text-xs"
                placeholder={"APP_ENV=production\n# --- PRIVATE ---\nAPI_KEY=..."}
              />
              <p className="text-[11px] text-muted-foreground">
                Baris di atas {ENV_PRIVATE_MARKER} adalah env private (rahasia,
                disimpan terenkripsi). Key yang belum diisi tidak ikut
                terkirim. Total {envSystem.length} env terkelola dan{" "}
                {envPrivate.length} env private.
              </p>
            </div>
          ) : (
            <>
          <div className="space-y-2">
            <Label>Env terkelola (terlihat admin)</Label>
            {envSystem.map((item, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={item.key}
                  placeholder="DB_HOST"
                  onChange={(e) => {
                    const next = [...envSystem]
                    next[index] = { ...next[index], key: e.target.value }
                    setEnvSystem(next)
                  }}
                />
                <Input
                  value={item.value}
                  placeholder="nilai"
                  onChange={(e) => {
                    const next = [...envSystem]
                    next[index] = { ...next[index], value: e.target.value }
                    setEnvSystem(next)
                  }}
                />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setEnvSystem([...envSystem, { key: "", value: "" }])
              }
            >
              Tambah env terkelola
            </Button>
          </div>

          <div className="space-y-2">
            <Label>Env private (rahasia)</Label>
            {envPrivate.map((item, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={item.key}
                  placeholder="API_KEY"
                  onChange={(e) => {
                    const next = [...envPrivate]
                    next[index] = { ...next[index], key: e.target.value }
                    setEnvPrivate(next)
                  }}
                />
                <Input
                  type="password"
                  value={item.value}
                  placeholder="••••••••"
                  onChange={(e) => {
                    const next = [...envPrivate]
                    next[index] = { ...next[index], value: e.target.value }
                    setEnvPrivate(next)
                  }}
                />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setEnvPrivate([...envPrivate, { key: "", value: "" }])
              }
            >
              Tambah env private
            </Button>
          </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Kredensial demo dan catatan</CardTitle>
          <CardDescription>
            Data untuk QC oleh aslab dan dosen pembimbing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="s2-demo-user">Username demo *</Label>
              <Input
                id="s2-demo-user"
                value={demoUsername}
                onChange={(e) => setDemoUsername(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s2-demo-pass">Password demo *</Label>
              <Input
                id="s2-demo-pass"
                type="password"
                value={demoPassword}
                onChange={(e) => setDemoPassword(e.target.value)}
                placeholder={
                  project?.has_demo_password ? "•••••••• (terkunci)" : ""
                }
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Role akun demo</Label>
            <SearchCombobox
              value={demoRole || null}
              onChange={(v) => setDemoRole(v ?? "")}
              options={roleOptions}
              allowCustom
              placeholder="Pilih role untuk akun demo…"
              searchPlaceholder="Cari role…"
              emptyText="Role tidak ditemukan — ketik kode role bila perlu."
            />
            <p className="text-[11px] text-muted-foreground">
              Role menentukan hak akses akun demo saat diuji oleh QC.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="s2-demo-notes">Catatan demo</Label>
            <Textarea
              id="s2-demo-notes"
              rows={3}
              value={demoNotes}
              onChange={(e) => setDemoNotes(e.target.value)}
              placeholder="Data uji dan langkah pengujian."
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Kepatuhan</CardTitle>
          <CardDescription>
            Centang semua sebelum mengajukan tahap 2.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {COMPLIANCE_ITEMS.map((item, index) => (
            <div key={index} className="flex items-start gap-3">
              <Switch
                checked={compliance[index]}
                onCheckedChange={(checked) => {
                  const next = [...compliance]
                  next[index] = checked
                  setCompliance(next)
                }}
              />
              <Label className="text-xs font-normal leading-relaxed">
                {item}
              </Label>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={() => onSave(buildPayload())}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Simpan
        </Button>
        {onSubmit && (
          <Button
            type="button"
            disabled={submitting || !canSubmit}
            onClick={() => onSubmit(buildPayload())}
          >
            <Send className="h-4 w-4" />
            Ajukan deploy
          </Button>
        )}
      </div>
    </div>
  )
}
