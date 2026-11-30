/**
 * @pages/admin/components/AppFormDialog
 *
 * Dialog form untuk create + edit External Application. Field slug
 * harus unik (dicek server-side). icon_url & display_order opsional.
 *
 * Skema payload selaras dengan backend/app/modules/admin/schemas.py.
 */

import { useEffect, useState } from "react"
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
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { useCreateApp, useUpdateApp } from "@/api/hooks"
import type { ExternalApplication } from "@/api/endpoints/admin.service"

interface AppFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing?: ExternalApplication | null
}

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

export function AppFormDialog({ open, onOpenChange, editing }: AppFormDialogProps) {
  const isEdit = Boolean(editing?.id)
  const createMut = useCreateApp()
  const updateMut = useUpdateApp()

  const [name, setName] = useState("")
  const [slug, setSlug] = useState("")
  const [appUrl, setAppUrl] = useState("")
  const [iconUrl, setIconUrl] = useState("")
  const [displayOrder, setDisplayOrder] = useState(0)
  const [isActive, setIsActive] = useState(true)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? "")
      setSlug(editing?.slug ?? "")
      setAppUrl(editing?.app_url ?? "")
      setIconUrl(editing?.icon_url ?? "")
      setDisplayOrder(editing?.display_order ?? 0)
      setIsActive(editing?.is_active ?? true)
      setErrMsg(null)
    }
  }, [open, editing])

  function onNameChange(value: string) {
    setName(value)
    // Auto-suggest slug hanya untuk create baru.
    if (!isEdit && !slug) {
      setSlug(
        value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, ""),
      )
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg(null)
    if (!name.trim() || !slug.trim() || !appUrl.trim()) {
      setErrMsg("Nama, slug, dan URL aplikasi wajib diisi.")
      return
    }
    if (!isEdit && !SLUG_REGEX.test(slug.trim())) {
      setErrMsg(
        "Slug hanya boleh berisi huruf kecil, angka, dan tanda hubung.",
      )
      return
    }
    try {
      // Coba parse URL untuk validasi cepat di FE.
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

    const createPayload = {
      name: name.trim(),
      slug: slug.trim(),
      app_url: appUrl.trim(),
      icon_url: iconUrl.trim() || null,
      display_order: Number.isFinite(displayOrder) ? displayOrder : 0,
      is_active: isActive,
    }

    try {
      if (isEdit && editing) {
        await updateMut.mutateAsync({
          id: editing.id,
          payload: createPayload,
        })
      } else {
        await createMut.mutateAsync(createPayload)
      }
      onOpenChange(false)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal menyimpan aplikasi.")
      } else {
        setErrMsg("Gagal menyimpan aplikasi.")
      }
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Aplikasi" : "Tambah Aplikasi"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Perbarui metadata aplikasi eksternal."
              : "Daftarkan aplikasi eksternal baru agar tampil di portal launcher."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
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
              onChange={(e) => setSlug(e.target.value)}
              disabled={isEdit}
              className={isEdit ? "bg-muted/40 cursor-not-allowed" : ""}
            />
            <p className="text-[11px] text-muted-foreground">
              Identitas unik aplikasi (huruf kecil, angka, tanda hubung).
              Tidak dapat diubah setelah dibuat.
            </p>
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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="a-order">Urutan Tampil</Label>
              <Input
                id="a-order"
                type="number"
                min={0}
                step={1}
                value={displayOrder}
                onChange={(e) =>
                  setDisplayOrder(Number.parseInt(e.target.value, 10) || 0)
                }
              />
            </div>
            <div className="flex items-end justify-between rounded-md border bg-muted/30 px-3 py-2 h-9">
              <div>
                <p className="text-xs font-medium">Aktif</p>
              </div>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </div>
          </div>

          {errMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errMsg}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button type="submit" disabled={pending}>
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
        </form>
      </DialogContent>
    </Dialog>
  )
}