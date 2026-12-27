/**
 * @pages/admin/components/AppFormDialog
 *
 * Dialog form untuk create + edit External Application.
 * Slug kini bisa diedit. Slug harus unik (dicek server-side). Mengubah slug
 * dapat memutus tautan atau integrasi yang memakai slug lama, jadi diberi
 * peringatan saat diubah.
 */

import { useState, type FormEvent } from "react"
import { AxiosError } from "axios"
import { AppWindow, ExternalLink, Loader2 } from "lucide-react"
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
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { useCreateApp, useUpdateApp } from "@/api/hooks"
import type { ExternalApplication } from "@/api/endpoints/admin.service"

interface AppFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing?: ExternalApplication | null
}

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/
const HEALTH_TIMEOUT_MS_MAX = 120000
const DEFAULT_HEALTH_PATH = "/health"
const DEFAULT_HEALTH_TIMEOUT_MS = 5000

/** Pilihan status manual yang bisa disetel admin (lihat backend schemas.py). */
const MANUAL_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tanpa Status" },
  { value: "maintenance", label: "Maintenance" },
  { value: "info", label: "Info" },
]

/**
 * Ubah `detail` dari error Axios menjadi teks. FastAPI mengirim string untuk
 * HTTPException, dan array untuk 422 validation error.
 */
function formatApiError(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) return detail
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>
          const msg = typeof rec.msg === "string" ? rec.msg : null
          const loc = Array.isArray(rec.loc)
            ? rec.loc.filter((p) => p !== "body").join(".")
            : null
          if (msg && loc) return `${loc}: ${msg}`
          if (msg) return msg
        }
        return null
      })
      .filter((s): s is string => Boolean(s))
    if (parts.length) return parts.join("; ")
  }
  return fallback
}

export function AppFormDialog({ open, onOpenChange, editing }: AppFormDialogProps) {
  const isEdit = Boolean(editing?.id)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden">
        {/* DialogContent di-unmount saat ditutup, jadi state form ikut ter-reset. */}
        <AppFormPanel
          key={editing?.id ?? "new"}
          editing={editing ?? null}
          isEdit={isEdit}
          onOpenChange={onOpenChange}
        />
      </DialogContent>
    </Dialog>
  )
}

interface AppFormPanelProps {
  editing: ExternalApplication | null
  isEdit: boolean
  onOpenChange: (open: boolean) => void
}

function AppFormPanel({ editing, isEdit, onOpenChange }: AppFormPanelProps) {
  const createMut = useCreateApp()
  const updateMut = useUpdateApp()

  const [name, setName] = useState(editing?.name ?? "")
  const [slug, setSlug] = useState(editing?.slug ?? "")
  const [appUrl, setAppUrl] = useState(editing?.app_url ?? "")
  const [iconUrl, setIconUrl] = useState(editing?.icon_url ?? "")
  const [host, setHost] = useState(editing?.host ?? "")
  const [port, setPort] = useState(editing?.port ? String(editing.port) : "")
  const [subdomain, setSubdomain] = useState(editing?.subdomain ?? "")
  const isDeploymentApp = editing?.source === "deployment"
  const [version, setVersion] = useState(editing?.version ?? "")
  const [shortDescription, setShortDescription] = useState(
    editing?.short_description ?? "",
  )
  const [fullDescription, setFullDescription] = useState(
    editing?.full_description ?? "",
  )
  const [manualStatus, setManualStatus] = useState(
    editing?.manual_status ?? "",
  )
  const [statusMessage, setStatusMessage] = useState(
    editing?.status_message ?? "",
  )
  const [displayOrder, setDisplayOrder] = useState(editing?.display_order ?? 0)
  const [isActive, setIsActive] = useState(editing?.is_active ?? true)
  const [healthEnabled, setHealthEnabled] = useState(editing?.health_enabled ?? true)
  const [healthUrl, setHealthUrl] = useState(editing?.health_url ?? "")
  const [healthPath, setHealthPath] = useState(editing?.health_path ?? DEFAULT_HEALTH_PATH)
  const [healthTimeoutMs, setHealthTimeoutMs] = useState(
    editing?.health_timeout_ms ?? DEFAULT_HEALTH_TIMEOUT_MS,
  )
  const [errMsg, setErrMsg] = useState<string | null>(null)

  const slugChanged = isEdit && editing !== null && slug.trim() !== editing.slug

  function onNameChange(value: string) {
    setName(value)
    // Saran slug otomatis hanya saat membuat aplikasi baru dan slug masih kosong.
    if (!isEdit && !slug) {
      setSlug(
        value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, ""),
      )
    }
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrMsg(null)

    if (!name.trim() || !slug.trim() || !appUrl.trim()) {
      setErrMsg("Nama, slug, dan URL aplikasi wajib diisi.")
      return
    }
    if (!SLUG_REGEX.test(slug.trim())) {
      setErrMsg("Slug hanya boleh berisi huruf kecil, angka, dan tanda hubung.")
      return
    }
    try {
      new URL(appUrl.trim())
    } catch {
      setErrMsg("URL aplikasi tidak valid.")
      return
    }
    if (iconUrl.trim()) {
      try {
        new URL(iconUrl.trim())
      } catch {
        setErrMsg("URL ikon tidak valid.")
        return
      }
    }

    const path = healthPath.trim()
    const timeout = Number(healthTimeoutMs)
    const rawHealthUrl = healthUrl.trim()

    // Health URL hanya valid jika http/https. Dicek di FE agar tidak jadi 422.
    let healthUrlValue: string | null = null
    if (rawHealthUrl) {
      try {
        const parsed = new URL(rawHealthUrl)
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          if (healthEnabled) {
            setErrMsg("Health URL harus memakai http:// atau https://.")
            return
          }
        } else {
          healthUrlValue = rawHealthUrl
        }
      } catch {
        if (healthEnabled) {
          setErrMsg("Health URL tidak valid.")
          return
        }
      }
    }

    if (healthEnabled) {
      if (!path.startsWith("/")) {
        setErrMsg("Health Path harus diawali tanda hubung slash (/).")
        return
      }
      if (!Number.isFinite(timeout) || timeout <= 0 || timeout > HEALTH_TIMEOUT_MS_MAX) {
        setErrMsg(
          `Timeout health harus antara 1 dan ${HEALTH_TIMEOUT_MS_MAX} milidetik.`,
        )
        return
      }
    }

    const payload = {
      name: name.trim(),
      slug: slug.trim(),
      app_url: appUrl.trim(),
      icon_url: iconUrl.trim() || null,
      host: host.trim() || null,
      port: port.trim() ? Number(port.trim()) : null,
      subdomain: subdomain.trim() || null,
      display_order: Number.isFinite(displayOrder) ? displayOrder : 0,
      is_active: isActive,
      version: version.trim() || null,
      short_description: shortDescription.trim() || null,
      full_description: fullDescription.trim() || null,
      manual_status: manualStatus || null,
      status_message: statusMessage.trim() || null,
      // Field health tetap dikirim walau probe dimatikan, karena kolomnya
      // NOT NULL di DB (backend menolak update eksplisit `null`).
      health_enabled: healthEnabled,
      health_url: healthUrlValue,
      health_path: path.startsWith("/") ? path : DEFAULT_HEALTH_PATH,
      health_timeout_ms:
        Number.isFinite(timeout) && timeout > 0 && timeout <= HEALTH_TIMEOUT_MS_MAX
          ? timeout
          : DEFAULT_HEALTH_TIMEOUT_MS,
    }

    try {
      if (isEdit && editing) {
        await updateMut.mutateAsync({ id: editing.id, payload })
      } else {
        await createMut.mutateAsync(payload)
      }
      onOpenChange(false)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: unknown } | undefined
        setErrMsg(formatApiError(body?.detail, "Gagal menyimpan aplikasi."))
      } else {
        setErrMsg("Gagal menyimpan aplikasi.")
      }
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  return (
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle>{isEdit ? "Edit Aplikasi" : "Tambah Aplikasi"}</DialogTitle>
        <DialogDescription>
          {isEdit
            ? "Perbarui metadata aplikasi eksternal."
            : "Daftarkan aplikasi eksternal baru agar tampil di portal launcher."}
        </DialogDescription>
      </DialogHeader>

      {/* Body form yang bisa di-scroll; footer (Batal/Simpan) tetap terlihat. */}
      <form
        id="app-form"
        onSubmit={onSubmit}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"
      >
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 rounded-lg bg-primary/10 flex items-center justify-center overflow-hidden border shrink-0">
            {iconUrl.trim() ? (
              <img
                src={iconUrl}
                alt="preview"
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = "none"
                }}
              />
            ) : (
              <AppWindow className="h-7 w-7 text-primary" />
            )}
          </div>
          <div className="flex-1 space-y-1">
            <Label htmlFor="a-name">Nama Aplikasi</Label>
            <Input
              id="a-name"
              type="text"
              placeholder="Tracer Study"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="a-slug">Slug</Label>
          <Input
            id="a-slug"
            type="text"
            placeholder="tracer-study"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
          />
          {slugChanged ? (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Mengubah slug dapat memutus tautan atau integrasi yang masih memakai
              slug lama ({editing?.slug}).
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Identitas unik aplikasi (huruf kecil, angka, tanda hubung).
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="a-url">URL Aplikasi</Label>
          <Input
            id="a-url"
            type="url"
            placeholder="https://tracer.uinsa.ac.id"
            value={appUrl}
            onChange={(e) => setAppUrl(e.target.value)}
          />
          {appUrl.trim() && (
            <a
              href={appUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] text-blue-600 hover:underline inline-flex items-center gap-1"
            >
              <ExternalLink className="h-3 w-3" /> Uji URL
            </a>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="a-icon">URL Ikon (opsional)</Label>
          <Input
            id="a-icon"
            type="url"
            placeholder="https://...ikon.png"
            value={iconUrl}
            onChange={(e) => setIconUrl(e.target.value)}
          />
        </div>

        <Separator />

        <div className="space-y-2">
          <Label htmlFor="a-subdomain">Subdomain (opsional)</Label>
          <Input
            id="a-subdomain"
            type="text"
            placeholder="tracer"
            value={subdomain}
            onChange={(e) => setSubdomain(e.target.value)}
            disabled={isDeploymentApp}
          />
          <p className="text-[11px] text-muted-foreground">
            Subdomain untuk Cloudflare Tunnel — aplikasi dibuka di
            https://&lt;subdomain&gt;.sinflab.my.id. Mengubah subdomain akan
            memindahkan record DNS.
            {isDeploymentApp && " Untuk aplikasi hasil deployment, subdomain diatur dari halaman proyek."}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="a-host">Host lokal (opsional)</Label>
            <Input
              id="a-host"
              type="text"
              placeholder="10.0.0.10 atau localhost"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              disabled={isDeploymentApp}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="a-port">Port lokal (opsional)</Label>
            <Input
              id="a-port"
              type="number"
              min={1}
              max={65535}
              placeholder="8080"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              disabled={isDeploymentApp}
            />
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Target lokal yang diteruskan tunnel ke aplikasi ini. Kosongkan bila
          aplikasi tidak memakai tunnel.
          {isDeploymentApp &&
            " Untuk aplikasi hasil deployment, host dan port diambil dari target deployment."}
        </p>

        <Separator />

        <div className="space-y-2">
          <Label htmlFor="a-version">Versi Aplikasi (opsional)</Label>
          <Input
            id="a-version"
            type="text"
            placeholder="v2.4.0"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Ditampilkan di kanan atas kartu aplikasi, setelah status health check.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="a-short-desc">Deskripsi Singkat (opsional)</Label>
          <Input
            id="a-short-desc"
            type="text"
            placeholder="Ringkasan singkat yang tampil di bawah judul aplikasi"
            value={shortDescription}
            onChange={(e) => setShortDescription(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="a-full-desc">Deskripsi Lengkap / Panduan (opsional)</Label>
          <Textarea
            id="a-full-desc"
            rows={5}
            placeholder="Penjelasan lengkap, panduan penggunaan, atau catatan penting aplikasi."
            value={fullDescription}
            onChange={(e) => setFullDescription(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Ditampilkan saat pengguna menekan ikon info di kanan bawah kartu.
          </p>
        </div>

        <Separator />

        <div className="space-y-2">
          <Label>Status Manual (opsional)</Label>
          <div className="flex flex-wrap gap-1.5">
            {MANUAL_STATUS_OPTIONS.map((opt) => (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={manualStatus === opt.value ? "default" : "outline"}
                onClick={() => setManualStatus(opt.value)}
                className="h-7"
              >
                {opt.label}
              </Button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Dipakai di luar health check. &quot;Maintenance&quot; menggantikan
            badge status di portal, &quot;Info&quot; hanya menambah catatan.
          </p>
        </div>

        {manualStatus !== "" && (
          <div className="space-y-2">
            <Label htmlFor="a-status-message">Pesan Status</Label>
            <Textarea
              id="a-status-message"
              rows={3}
              placeholder="Contoh: Maintenance terjadwal 27 Des 2026 pukul 23:00 WIB."
              value={statusMessage}
              onChange={(e) => setStatusMessage(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              Ditampilkan di bawah judul aplikasi dan di modal info.
            </p>
          </div>
        )}

        <Separator />

        <div className="space-y-3">
          <div>
            <Label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                id="a-health-enabled"
                type="checkbox"
                checked={healthEnabled}
                onChange={(e) => setHealthEnabled(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Aktifkan pemeriksaan health
            </Label>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Aplikasi akan diprobe secara berkala untuk memeriksa ketersediaannya.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="a-health-url">Health URL (opsional)</Label>
            <Input
              id="a-health-url"
              type="url"
              placeholder="http://10.0.0.5:8080/health"
              value={healthUrl}
              onChange={(e) => setHealthUrl(e.target.value)}
              disabled={!healthEnabled}
            />
            <p className="text-[11px] text-muted-foreground">
              Kosongkan untuk memakai host dari URL aplikasi.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="a-health-path">Health Path</Label>
              <Input
                id="a-health-path"
                type="text"
                placeholder={DEFAULT_HEALTH_PATH}
                value={healthPath}
                onChange={(e) => setHealthPath(e.target.value)}
                disabled={!healthEnabled}
              />
              <p className="text-[11px] text-muted-foreground">
                Harus diawali tanda hubung slash (/).
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="a-health-timeout">Timeout (ms)</Label>
              <Input
                id="a-health-timeout"
                type="number"
                min={1}
                max={HEALTH_TIMEOUT_MS_MAX}
                step={100}
                value={healthTimeoutMs}
                onChange={(e) =>
                  setHealthTimeoutMs(Number.parseInt(e.target.value, 10) || 0)
                }
                disabled={!healthEnabled}
              />
              <p className="text-[11px] text-muted-foreground">
                Maksimal {HEALTH_TIMEOUT_MS_MAX} ms (2 menit).
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="a-order">Urutan Tampil</Label>
            <Input
              id="a-order"
              type="number"
              min={0}
              step={1}
              value={displayOrder}
              onChange={(e) => setDisplayOrder(Number.parseInt(e.target.value, 10) || 0)}
            />
          </div>
          <div className="flex items-end justify-between rounded-md border bg-muted/30 px-3 py-2 h-9">
            <p className="text-xs font-medium">Aktif</p>
            <Switch checked={isActive} onCheckedChange={setIsActive} />
          </div>
        </div>

        {errMsg && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {errMsg}
          </div>
        )}
      </form>

      {/* Footer di luar <form> supaya tetap terlihat saat body form di-scroll.
          Tombol submit tetap menunjuk form lewat atribut `form`. */}
      <DialogFooter className="shrink-0">
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpenChange(false)}
          disabled={pending}
        >
          Batal
        </Button>
        <Button type="submit" form="app-form" disabled={pending}>
          {pending ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Menyimpan...
            </span>
          ) : isEdit ? (
            "Simpan Perubahan"
          ) : (
            "Tambah Aplikasi"
          )}
        </Button>
      </DialogFooter>
    </>
  )
}