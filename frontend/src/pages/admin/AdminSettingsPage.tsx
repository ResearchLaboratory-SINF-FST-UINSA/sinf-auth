/**
 * @pages/admin/AdminSettingsPage
 *
 * Halaman manajemen konfigurasi live. Setiap entry di tabel `settings`
 * ditampilkan sebagai form yang dikelompokkan per `group`. Admin dapat:
 *   - Menambah setting baru
 *   - Edit nilai setting (termasuk secret; nilai rahasia di-mask di list
 *     dan harus di-reveal secara eksplisit sebelum diubah)
 *   - Hapus setting (dengan konfirmasi)
 *
 * Field `value` disimpan sebagai string di DB, dan di-coerce ke tipe
 * primitif sesuai `type` di server. FE menyimpan apa adanya (string),
 * lalu JSON.parse untuk type=json saat dibutuhkan.
 *
 * Backend:
 *   GET    /api/admin/settings
 *   POST   /api/admin/settings
 *   PUT    /api/admin/settings/{id}
 *   PUT    /api/admin/settings/by-key/{key}      (upsert)
 *   DELETE /api/admin/settings/{id}
 *   GET    /api/settings/public                  (no-auth, non-secret only)
 *
 * Endpoint admin dilindungi Keycloak (SINF_Role_SysAdmin).
 */

import { useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  useAdminSettings,
  useCreateSetting,
  useDeleteSetting,
  useUpdateSetting,
} from "@/api/hooks"
import { SettingFormDialog } from "./components/SettingFormDialog"
import { ConfirmDialog } from "./components/ConfirmDialog"
import type { Setting, SettingType } from "@/api/endpoints/admin.service"

// Placeholder yang dikirim backend untuk nilai secret. Bukan marker
// "value is null" — kalau value IS null, BE mengirim string kosong.
const SECRET_MASK = "••••••••"

function typeBadge(type: SettingType) {
  const color: Record<SettingType, string> = {
    string: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    number: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300",
    boolean: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    json: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  }
  return (
    <Badge variant="secondary" className={`${color[type]} border-0`}>
      {type}
    </Badge>
  )
}

export default function AdminSettingsPage() {
  const settingsQ = useAdminSettings()
  const updateMut = useUpdateSetting()
  const deleteMut = useDeleteSetting()
  const createMut = useCreateSetting()

  const [search, setSearch] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Setting | null>(null)
  const [confirmTarget, setConfirmTarget] = useState<Setting | null>(null)
  const [revealedSecrets, setRevealedSecrets] = useState<Set<string>>(new Set())
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Grouping + filter by search.
  const grouped = useMemo(() => {
    const all = settingsQ.data ?? []
    const q = search.trim().toLowerCase()
    const filtered = q
      ? all.filter(
          (s) =>
            s.key.toLowerCase().includes(q) ||
            (s.description ?? "").toLowerCase().includes(q) ||
            s.group.toLowerCase().includes(q),
        )
      : all
    const map = new Map<string, Setting[]>()
    for (const s of filtered) {
      const arr = map.get(s.group) ?? []
      arr.push(s)
      map.set(s.group, arr)
    }
    // Sort: keys inside group by key, groups by name.
    return Array.from(map.entries())
      .map(([group, items]) => ({
        group,
        items: items.slice().sort((a, b) => a.key.localeCompare(b.key)),
      }))
      .sort((a, b) => a.group.localeCompare(b.group))
  }, [settingsQ.data, search])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(s: Setting) {
    setEditing(s)
    setFormOpen(true)
  }

  function toggleReveal(key: string) {
    setRevealedSecrets((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function onBooleanToggle(s: Setting, next: boolean) {
    setErrorMsg(null)
    try {
      await updateMut.mutateAsync({
        id: s.id,
        payload: { value: next ? "true" : "false" },
      })
    } catch (err) {
      setErrorMsg(extractError(err))
    }
  }

  function extractError(err: unknown): string {
    if (err instanceof AxiosError) {
      const body = err.response?.data as { detail?: string } | undefined
      return body?.detail ?? err.message
    }
    return String(err)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Cari key, grup, atau deskripsi…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button onClick={openCreate} className="gap-2">
          <Plus className="h-4 w-4" /> Tambah Setting
        </Button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          <TriangleAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {settingsQ.isLoading ? (
        <div className="text-sm text-muted-foreground">Memuat…</div>
      ) : grouped.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <SettingsIcon className="h-10 w-10 text-muted-foreground/40" />
            <div>
              <p className="font-medium">Belum ada setting</p>
              <CardDescription>
                Klik "Tambah Setting" untuk membuat entry pertama. Contoh: site.name, smtp.host.
              </CardDescription>
            </div>
          </CardContent>
        </Card>
      ) : (
        grouped.map(({ group, items }) => (
          <Card key={group}>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <span className="inline-flex h-6 items-center rounded-md bg-primary/10 px-2 text-xs font-semibold uppercase tracking-wide text-primary">
                  {group}
                </span>
                <span className="text-muted-foreground text-sm font-normal">
                  {items.length} entries
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.map((s) => (
                <SettingRow
                  key={s.id}
                  setting={s}
                  revealed={revealedSecrets.has(s.id)}
                  onToggleReveal={() => toggleReveal(s.id)}
                  onEdit={() => openEdit(s)}
                  onDelete={() => setConfirmTarget(s)}
                  onBooleanToggle={(v) => onBooleanToggle(s, v)}
                  updatePending={
                    updateMut.isPending &&
                    updateMut.variables?.id === s.id
                  }
                />
              ))}
            </CardContent>
          </Card>
        ))
      )}

      <SettingFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        onSubmit={async (payload) => {
          setErrorMsg(null)
          try {
            if (editing) {
              await updateMut.mutateAsync({ id: editing.id, payload })
            } else {
              await createMut.mutateAsync(payload as Parameters<typeof createMut.mutateAsync>[0])
            }
            setFormOpen(false)
          } catch (err) {
            setErrorMsg(extractError(err))
            throw err
          }
        }}
      />

      <ConfirmDialog
        open={!!confirmTarget}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
        title="Hapus setting?"
        description={
          confirmTarget
            ? `Setting "${confirmTarget.key}" akan dihapus permanen dari database.`
            : ""
        }
        confirmLabel="Hapus"
        pending={deleteMut.isPending}
        onConfirm={async () => {
          if (!confirmTarget) return
          setErrorMsg(null)
          try {
            await deleteMut.mutateAsync(confirmTarget.id)
            setConfirmTarget(null)
          } catch (err) {
            setErrorMsg(extractError(err))
          }
        }}
      />
    </div>
  )
}

interface SettingRowProps {
  setting: Setting
  revealed: boolean
  onToggleReveal: () => void
  onEdit: () => void
  onDelete: () => void
  onBooleanToggle: (next: boolean) => void
  updatePending: boolean
}

function SettingRow({
  setting: s,
  revealed,
  onToggleReveal,
  onEdit,
  onDelete,
  onBooleanToggle,
  updatePending,
}: SettingRowProps) {
  const isSecretMasked = s.is_secret && !revealed
  const isBoolean = s.type === "boolean"

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs font-mono">
              {s.key}
            </code>
            {typeBadge(s.type)}
            {s.is_secret && (
              <Badge variant="outline" className="border-amber-300 text-amber-700 dark:text-amber-400">
                secret
              </Badge>
            )}
          </div>
          {s.description && (
            <p className="mt-1 text-xs text-muted-foreground">{s.description}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {s.is_secret && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onToggleReveal}
              title={revealed ? "Sembunyikan nilai" : "Tampilkan nilai"}
              aria-label={revealed ? "Hide value" : "Reveal value"}
            >
              {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onEdit}
            title="Edit"
            aria-label="Edit setting"
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onDelete}
            title="Hapus"
            aria-label="Delete setting"
            className="text-red-600 hover:text-red-700"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="mt-3">
        {isBoolean ? (
          <div className="flex items-center gap-3">
            <Switch
              id={`bool-${s.id}`}
              checked={(s.value ?? "").toLowerCase() === "true"}
              onCheckedChange={onBooleanToggle}
              disabled={updatePending}
            />
            <Label htmlFor={`bool-${s.id}`} className="text-xs text-muted-foreground">
              {((s.value ?? "").toLowerCase() === "true") ? "Aktif (true)" : "Nonaktif (false)"}
            </Label>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Input
              readOnly
              value={
                isSecretMasked
                  ? SECRET_MASK
                  : s.value ?? ""
              }
              placeholder="(kosong)"
              className="font-mono text-xs"
              aria-label={`value ${s.key}`}
            />
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
        <span>Diperbarui: {new Date(s.updated_at * 1000).toLocaleString()}</span>
      </div>
    </div>
  )
}
