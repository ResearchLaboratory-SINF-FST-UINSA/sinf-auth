/**
 * @pages/admin/components/SettingFormDialog
 *
 * Dialog form untuk create + edit entry setting.
 *
 * Field:
 *   - key       : identifier (mis. "site.name"). Wajib unik. Read-only
 *                 saat edit.
 *   - value     : nilai sebagai string. FE tidak parse tipe — server
 *                 yang coerce & validasi (lihat backend service).
 *   - type      : string | number | boolean | json. Wajib.
 *   - group     : kategori untuk grouping UI.
 *   - is_secret : nilai sensitif; di-mask di list endpoint.
 *   - description: helper text untuk admin.
 */

import { useEffect, useState } from "react"
import { AxiosError } from "axios"
import { Loader2 } from "lucide-react"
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
import type {
  Setting,
  SettingCreatePayload,
  SettingType,
  SettingUpdatePayload,
} from "@/api/endpoints/admin.service"

interface SettingFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing?: Setting | null
  onSubmit: (
    payload: SettingCreatePayload | SettingUpdatePayload,
  ) => Promise<void>
  /** Default group saat create (mis. "general"). */
  defaultGroup?: string
}

const KEY_REGEX = /^[a-z0-9_]+(\.[a-z0-9_]+)*$/i

export function SettingFormDialog({
  open,
  onOpenChange,
  editing,
  onSubmit,
  defaultGroup = "general",
}: SettingFormDialogProps) {
  const isEdit = Boolean(editing?.id)

  const [key, setKey] = useState("")
  const [value, setValue] = useState("")
  const [type, setType] = useState<SettingType>("string")
  const [group, setGroup] = useState(defaultGroup)
  const [isSecret, setIsSecret] = useState(false)
  const [description, setDescription] = useState("")
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      // Saat edit, `value` dari BE di-mask "••••••••" untuk secret — kita
      // biarkan apa adanya supaya admin tahu nilai ada tapi tidak bocor.
      // Kalau admin ingin ganti, dia ketik nilai baru (yang akan overwrite).
      setKey(editing?.key ?? "")
      setValue(editing?.value ?? "")
      setType(editing?.type ?? "string")
      setGroup(editing?.group ?? defaultGroup)
      setIsSecret(editing?.is_secret ?? false)
      setDescription(editing?.description ?? "")
      setErrMsg(null)
    }
  }, [open, editing, defaultGroup])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg(null)

    // Validasi client-side minimum; validasi penuh dilakukan server.
    const trimmedKey = key.trim()
    const trimmedGroup = group.trim()

    if (!isEdit) {
      if (!trimmedKey) {
        setErrMsg("Key wajib diisi.")
        return
      }
      if (!KEY_REGEX.test(trimmedKey)) {
        setErrMsg(
          "Key hanya boleh huruf, angka, underscore, dan titik (mis. 'site.name', 'smtp.host').",
        )
        return
      }
    }
    if (!trimmedGroup) {
      setErrMsg("Group wajib diisi.")
      return
    }
    if (type === "json" && value.trim()) {
      try {
        JSON.parse(value)
      } catch {
        setErrMsg("Nilai JSON tidak valid.")
        return
      }
    }
    if (type === "boolean" && !/^(true|false|0|1|yes|no|on|off)$/i.test(value.trim())) {
      setErrMsg("Untuk type boolean, nilai harus true/false (case-insensitive).")
      return
    }
    if (type === "number" && value.trim() && Number.isNaN(Number(value))) {
      setErrMsg("Nilai tidak valid untuk type number.")
      return
    }

    setSubmitting(true)
    try {
      if (isEdit && editing) {
        const payload: SettingUpdatePayload = {
          value: value === "" ? null : value,
          type,
          group: trimmedGroup,
          description: description.trim() || null,
          is_secret: isSecret,
        }
        await onSubmit(payload)
      } else {
        const payload: SettingCreatePayload = {
          key: trimmedKey,
          value: value === "" ? null : value,
          type,
          group: trimmedGroup,
          description: description.trim() || null,
          is_secret: isSecret,
        }
        await onSubmit(payload)
      }
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? err.message)
      } else if (err instanceof Error) {
        setErrMsg(err.message)
      } else {
        setErrMsg(String(err))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? `Edit Setting — ${editing?.key}` : "Tambah Setting Baru"}
          </DialogTitle>
          <DialogDescription>
            Konfigurasi runtime. Perubahan disimpan ke database dan
            tersedia untuk request berikutnya (cache service di-invalidate
            otomatis).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="setting-key">Key</Label>
            <Input
              id="setting-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="site.name"
              disabled={isEdit}
              className="font-mono"
              autoComplete="off"
            />
            {isEdit ? (
              <p className="text-[10px] text-muted-foreground">
                Key tidak dapat diubah setelah dibuat.
              </p>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                Unik. Pakai notasi titik untuk grouping logis (mis. smtp.host).
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="setting-type">Type</Label>
              <select
                id="setting-type"
                value={type}
                onChange={(e) => setType(e.target.value as SettingType)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="string">string</option>
                <option value="number">number</option>
                <option value="boolean">boolean</option>
                <option value="json">json</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setting-group">Group</Label>
              <Input
                id="setting-group"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="general"
                autoComplete="off"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="setting-value">Value</Label>
            {type === "boolean" ? (
              <select
                id="setting-value"
                value={(value || "false").toLowerCase()}
                onChange={(e) => setValue(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            ) : (
              <Input
                id="setting-value"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={type === "json" ? '{"foo": "bar"}' : "nilai…"}
                className="font-mono"
                autoComplete="off"
                type={isSecret && type === "string" ? "password" : "text"}
              />
            )}
            {isSecret && (
              <p className="text-[10px] text-amber-700 dark:text-amber-400">
                Disimpan apa adanya di DB; hanya di-mask pada response API
                publik. Pastikan nilainya sudah benar sebelum simpan.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="setting-description">Deskripsi</Label>
            <Input
              id="setting-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Penjelasan fungsi setting ini…"
              autoComplete="off"
            />
          </div>

          <div className="flex items-center justify-between rounded-md border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="setting-secret" className="text-sm">
                Rahasia (is_secret)
              </Label>
              <p className="text-[10px] text-muted-foreground">
                Nilai akan di-mask pada response API list. Endpoint publik
                tidak pernah mengembalikan setting rahasia.
              </p>
            </div>
            <Switch
              id="setting-secret"
              checked={isSecret}
              onCheckedChange={setIsSecret}
            />
          </div>

          {errMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errMsg}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Batal
            </Button>
            <Button type="submit" disabled={submitting} className="gap-2">
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isEdit ? "Simpan" : "Buat"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
