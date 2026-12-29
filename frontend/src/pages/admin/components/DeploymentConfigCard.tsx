/**
 * @pages/admin/components/DeploymentConfigCard
 *
 * Form konfigurasi runtime modul App Deployment (kredensial VM target,
 * connection string database, endpoint Portainer, direktori Docker secret).
 *
 * Nilai secret (password VM, private key, connection string DB) tidak
 * pernah dikirim balik ke browser — form hanya menampilkan status
 * "terisi". Field kosong saat disimpan berarti secret tidak diubah;
 * tombol "Hapus" mengosongkan secret yang tersimpan.
 */

import { useEffect, useState } from "react"
import { AxiosError } from "axios"
import { KeyRound, Loader2, Save, Server, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  useDeploymentConfig,
  usePortainerEndpoints,
  useUpdateDeploymentConfig,
} from "@/api/hooks"
import type {
  DeployTarget,
  DeploymentConfigPayload,
  SecretDelivery,
  VmAuthType,
} from "@/api/endpoints/deployment.service"

function errorMessage(error: unknown): string {
  const axiosError = error as AxiosError<{ detail?: string }>
  return axiosError?.response?.data?.detail ?? "Terjadi kesalahan"
}

export default function DeploymentConfigCard() {
  const { data: config, isLoading } = useDeploymentConfig(true)
  const { data: endpoints, isLoading: loadingEndpoints } =
    usePortainerEndpoints(true)
  const save = useUpdateDeploymentConfig()

  const [target, setTarget] = useState<DeployTarget>("portainer")
  const [host, setHost] = useState("")
  const [port, setPort] = useState("22")
  const [username, setUsername] = useState("")
  const [authType, setAuthType] = useState<VmAuthType>("password")
  const [password, setPassword] = useState("")
  const [privateKey, setPrivateKey] = useState("")
  const [dbUrl, setDbUrl] = useState("")
  const [dbAdminUrl, setDbAdminUrl] = useState("")
  const [endpointId, setEndpointId] = useState("")
  const [portainerUrl, setPortainerUrl] = useState("")
  const [verifyTls, setVerifyTls] = useState(false)
  const [secretDir, setSecretDir] = useState("/opt/sinf-secrets")
  const [delivery, setDelivery] = useState<SecretDelivery>("env")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!config) return
    setTarget(config.target)
    setHost(config.vm.host)
    setPort(String(config.vm.port ?? 22))
    setUsername(config.vm.username)
    setAuthType(config.vm.auth_type)
    setEndpointId(
      config.portainer.endpoint_id === null ? "" : String(config.portainer.endpoint_id),
    )
    setPortainerUrl(config.portainer.url ?? "")
    setVerifyTls(Boolean(config.portainer.verify_tls))
    setSecretDir(config.docker_secret.dir)
    setDelivery(config.secret_delivery)
  }, [config])

  const handleSave = async () => {
    setError(null)
    setNotice(null)
    const payload: DeploymentConfigPayload = {
      "deploy.target": target,
      "deploy.vm.host": host,
      "deploy.vm.port": Number(port) || 22,
      "deploy.vm.username": username,
      "deploy.vm.auth_type": authType,
      "deploy.portainer.endpoint_id": Number(endpointId) || 0,
      "deploy.portainer.url": portainerUrl.trim(),
      "deploy.portainer.verify_tls": verifyTls ? "true" : "false",
      "deploy.docker_secret.dir": secretDir,
      "deploy.secret_delivery": delivery,
    }
    // Secret hanya dikirim kalau admin mengetik nilai baru.
    if (password.trim()) payload["deploy.vm.password"] = password
    if (privateKey.trim()) payload["deploy.vm.private_key"] = privateKey
    if (dbUrl.trim()) payload["deploy.db.url"] = dbUrl
    if (dbAdminUrl.trim()) payload["deploy.db.admin_url"] = dbAdminUrl
    try {
      await save.mutateAsync(payload)
      setPassword("")
      setPrivateKey("")
      setDbUrl("")
      setNotice("Konfigurasi disimpan.")
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const clearSecret = async (
    key:
      | "deploy.vm.password"
      | "deploy.vm.private_key"
      | "deploy.db.url"
      | "deploy.db.admin_url",
  ) => {
    setError(null)
    setNotice(null)
    try {
      await save.mutateAsync({ [key]: "" } as DeploymentConfigPayload)
      setNotice("Secret dikosongkan.")
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat konfigurasi...
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Server className="h-4 w-4" />
          Konfigurasi deployment
        </CardTitle>
        <CardDescription>
          Kredensial VM tujuan, connection string database, dan target
          deployment. Secret disimpan terenkripsi di server dan tidak pernah
          dikembalikan ke browser.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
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

        <div className="space-y-2">
          <Label htmlFor="cfg-target">Target deployment *</Label>
          <select
            id="cfg-target"
            value={target}
            onChange={(e) => setTarget(e.target.value as DeployTarget)}
            className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="portainer">Portainer (stack docker-compose)</option>
            <option value="vm">VM (deploy via SSH)</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Target VM: aplikasi di-deploy lewat SSH — file Docker secret
            ditulis langsung di host VM, jadi nilainya tidak masuk ke database
            Portainer.
          </p>
        </div>

        <div className="space-y-3 rounded-lg border border-border/60 p-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            <p className="text-sm font-medium">Kredensial VM tujuan</p>
            <Badge
              variant="outline"
              className={`text-[10px] ${config?.vm.configured ? "text-emerald-600" : "text-muted-foreground"}`}
            >
              {config?.vm.configured ? "terisi" : "belum lengkap"}
            </Badge>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="cfg-vm-host">Host</Label>
              <Input
                id="cfg-vm-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="75.75.75.53"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cfg-vm-port">Port SSH</Label>
              <Input
                id="cfg-vm-port"
                value={port}
                inputMode="numeric"
                onChange={(e) => setPort(e.target.value)}
                placeholder="22"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cfg-vm-user">User</Label>
              <Input
                id="cfg-vm-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ubuntu"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cfg-vm-auth">Metode autentikasi</Label>
            <select
              id="cfg-vm-auth"
              value={authType}
              onChange={(e) => setAuthType(e.target.value as VmAuthType)}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="password">Password</option>
              <option value="ssh_key">Private key (PEM)</option>
            </select>
          </div>
          {authType === "password" ? (
            <div className="space-y-2">
              <Label htmlFor="cfg-vm-password">Password VM</Label>
              <div className="flex gap-2">
                <Input
                  id="cfg-vm-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    config?.vm.password_configured
                      ? "•••••••• (kosongkan tidak berarti diubah)"
                      : "Password VM"
                  }
                />
                {config?.vm.password_configured && (
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    title="Hapus password tersimpan"
                    onClick={() => void clearSecret("deploy.vm.password")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="cfg-vm-key">Private key (PEM)</Label>
              <Textarea
                id="cfg-vm-key"
                rows={5}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder={
                  config?.vm.private_key_configured
                    ? "•••••••• (kosongkan tidak berarti diubah)"
                    : "-----BEGIN OPENSSH PRIVATE KEY-----"
                }
                className="font-mono text-xs"
              />
              {config?.vm.private_key_configured && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void clearSecret("deploy.vm.private_key")}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus private key
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="cfg-delivery">Pengiriman secret</Label>
          <select
            id="cfg-delivery"
            value={delivery}
            onChange={(e) => setDelivery(e.target.value as SecretDelivery)}
            className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="env">Environment variable (nilai disimpan di DB)</option>
            <option value="docker_file">File Docker secret (/run/secrets/KEY)</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Default: environment variable. Nilai secret disimpan terenkripsi di
            database SINF dan dikirim ke stack sebagai env var — paling mudah
            untuk stack docker-compose biasa.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="cfg-db-admin-url">
              Connection string admin server database
            </Label>
            <Badge
              variant="outline"
              className={`text-[10px] ${config?.db.admin_url_configured ? "text-emerald-600" : "text-muted-foreground"}`}
            >
              {config?.db.admin_url_configured ? "terisi" : "kosong"}
            </Badge>
          </div>
          <div className="flex gap-2">
            <Input
              id="cfg-db-admin-url"
              type="password"
              value={dbAdminUrl}
              onChange={(e) => setDbAdminUrl(e.target.value)}
              placeholder={
                config?.db.admin_url_configured
                  ? "•••••••• (kosongkan tidak berarti diubah)"
                  : "postgresql://admin:password@host:5432/postgres"
              }
            />
            {config?.db.admin_url_configured && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                title="Hapus connection string admin tersimpan"
                onClick={() => void clearSecret("deploy.db.admin_url")}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Dipakai sistem untuk membuat user + database per proyek (user
            baru hanya boleh mengakses database miliknya sendiri). Kosongkan
            kalau provisioning database belum dipakai.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="cfg-db-url">Connection string database aplikasi</Label>
            <Badge
              variant="outline"
              className={`text-[10px] ${config?.db.url_configured ? "text-emerald-600" : "text-muted-foreground"}`}
            >
              {config?.db.url_configured ? "terisi" : "kosong"}
            </Badge>
          </div>
          <div className="flex gap-2">
            <Input
              id="cfg-db-url"
              type="password"
              value={dbUrl}
              onChange={(e) => setDbUrl(e.target.value)}
              placeholder={
                config?.db.url_configured
                  ? "•••••••• (kosongkan tidak berarti diubah)"
                  : "postgresql://user:password@host:5432/nama_db"
              }
            />
            {config?.db.url_configured && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                title="Hapus connection string tersimpan"
                onClick={() => void clearSecret("deploy.db.url")}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Opsional. Kalau dikosongkan, connection string disusun otomatis
            dari database per proyek (host, port, user, password hasil
            provisioning) dan dikirim sebagai env <code>DATABASE_URL</code>.
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-border/60 p-4">
          <div className="flex items-center gap-2">
            <Label htmlFor="cfg-endpoint">Environment Portainer target</Label>
            {loadingEndpoints ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : (
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                {endpoints?.length ?? 0} environment
              </Badge>
            )}
          </div>
          <select
            id="cfg-endpoint"
            value={endpointId}
            onChange={(e) => setEndpointId(e.target.value)}
            disabled={loadingEndpoints}
            className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            <option value="">— belum dipilih —</option>
            {(endpoints ?? []).map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.id} | {ep.name} ({ep.type})
                {ep.status === 1 ? "" : ep.status === 2 ? " — swarm" : " — offline"}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            Environment default untuk semua stack yang tidak memilih sendiri.
            Tiap proyek juga bisa memilih environment sendiri di tahap 2.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="cfg-portainer-url">URL API Portainer</Label>
            <Input
              id="cfg-portainer-url"
              value={portainerUrl}
              onChange={(e) => setPortainerUrl(e.target.value)}
              placeholder="https://75.75.75.52:9444"
            />
            <p className="text-xs text-muted-foreground">
              Host Portainer yang dipakai sistem untuk mengirim stack.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cfg-verify-tls">Verifikasi sertifikat TLS</Label>
            <select
              id="cfg-verify-tls"
              value={verifyTls ? "true" : "false"}
              onChange={(e) => setVerifyTls(e.target.value === "true")}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="false">Tidak (sertifikat self-signed)</option>
              <option value="true">Ya (sertifikat resmi)</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Portainer 75.75.75.52:9444 memakai sertifikat self-signed —
              matikan verifikasi TLS.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="cfg-secret-dir">Direktori Docker secret</Label>
            <Input
              id="cfg-secret-dir"
              value={secretDir}
              onChange={(e) => setSecretDir(e.target.value)}
              placeholder="/opt/sinf-secrets"
            />
            <p className="text-xs text-muted-foreground">
              Path yang sama harus ada di host target — untuk target VM, path
              ini dibuat otomatis saat deploy.
            </p>
          </div>
        </div>

        <Button onClick={() => void handleSave()} disabled={save.isPending}>
          {save.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Simpan konfigurasi
        </Button>
      </CardContent>
    </Card>
  )
}
