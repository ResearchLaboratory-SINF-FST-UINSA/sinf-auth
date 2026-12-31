/**
 * @pages/wol/WolDevicesPage
 *
 * Halaman WOL untuk user biasa:
 *   - daftar perangkat yang boleh dilihat (milik sendiri, yang di-assign ke
 *     dia, dan perangkat bersama dari admin),
 *   - tombol "Bangun" (magic packet),
 *   - tombol "Cek" untuk memastikan mesin benar-benar bangun,
 *   - ping otomatis setiap N detik (interval & toggle diatur SysAdmin).
 *
 * User biasa TIDAK punya akses ke endpoint management — device non-aktif
 * dan CRUD hanya tersedia di halaman admin (`/admin/wol`).
 */

import { useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  Loader2,
  Plus,
  Power,
  Radio,
  Search,
  TriangleAlert,
  Wifi,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/PageHeader"
import { useAppName } from "@/components/providers/SettingsProvider"
import {
  useCheckWolDevice,
  useCreateOwnWolDevice,
  useWakeDevice,
  useWolDevices,
  useWolSettings,
  useWolStatus,
} from "@/api/hooks"
import { formatMac, type WolDevice, type WolStatus } from "@/api/endpoints/wol.service"
import { WolDeviceFormDialog } from "./WolDeviceFormDialog"
import { WolNotice, type WolNoticeVariant } from "./WolNotice"
import { WolStatusBadge } from "./WolStatusBadge"
import { describeDeviceStatus } from "./deviceStatus"

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Belum pernah"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
}

export default function WolDevicesPage() {
  const appName = useAppName()
  const listQ = useWolDevices()
  const settingsQ = useWolSettings()
  const wakeMut = useWakeDevice()
  const checkMut = useCheckWolDevice()
  const createMut = useCreateOwnWolDevice()

  const [search, setSearch] = useState("")
  const [notice, setNotice] = useState<{
    variant: WolNoticeVariant
    message: string
  } | null>(null)
  const [wakeTarget, setWakeTarget] = useState<number | null>(null)
  const [checkTarget, setCheckTarget] = useState<number | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)

  const items = useMemo(() => listQ.data ?? [], [listQ.data])
  const ids = useMemo(() => items.map((d) => d.id), [items])

  const interval = settingsQ.data?.poll_interval_seconds ?? 5
  const autoPing = settingsQ.data?.auto_ping_enabled ?? false
  const statusQ = useWolStatus(ids, interval, autoPing)

  const statusById = useMemo(() => {
    const map: Record<number, WolStatus> = {}
    for (const s of statusQ.data ?? []) map[s.device_id] = s
    return map
  }, [statusQ.data])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.mac_address.toLowerCase().includes(q) ||
        (d.description ?? "").toLowerCase().includes(q),
    )
  }, [items, search])

  async function handleWake(device: WolDevice) {
    setNotice(null)
    setWakeTarget(device.id)
    try {
      await wakeMut.mutateAsync(device.id)
      setNotice({
        variant: "success",
        message: `Magic packet dikirim ke ${device.name} (${formatMac(device.mac_address)}).`,
      })
    } catch (err) {
      setNotice({ variant: "error", message: errMessage(err, "Gagal mengirim magic packet.") })
    } finally {
      setWakeTarget(null)
    }
  }

  async function handleCheck(device: WolDevice) {
    setNotice(null)
    setCheckTarget(device.id)
    try {
      const result = await checkMut.mutateAsync(device.id)
      setNotice(
        result.awake
          ? {
              variant: "success",
              message: `${device.name} merespons di ${result.ip_address ?? "IP tidak diketahui"}${
                result.port ? ` (port ${result.port})` : ""
              }.`,
            }
          : {
              variant: "warning",
              message: `${device.name} belum merespons — mesin mungkin belum bangun sepenuhnya.`,
            },
      )
    } catch (err) {
      setNotice({ variant: "error", message: errMessage(err, "Gagal mengecek status perangkat.") })
    } finally {
      setCheckTarget(null)
    }
  }

  async function handleCreate(payload: {
    name: string
    mac_address: string
    description?: string | null
    ip_address?: string | null
  }) {
    await createMut.mutateAsync(payload)
    setFormOpen(false)
    setNotice({
      variant: "success",
      message: "Perangkat ditambahkan. Visible untuk Anda sendiri (privat).",
    })
  }

  const errorDetail =
    listQ.error instanceof AxiosError
      ? (listQ.error.response?.data as { detail?: string } | undefined)?.detail
      : undefined

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "WOL" },
        ]}
        title="Wake-on-LAN"
        description="Kirim magic packet ke perangkat laboratorium yang sedang tidur, lalu cek apakah mesin benar-benar merespons. Perangkat yang terdaftar oleh user lain hanya tampil bila di-assign ke Anda."
        actions={
          <Button onClick={() => { setFormKey((k) => k + 1); setFormOpen(true) }} className="gap-1.5">
            <Plus className="size-3.5" />
            Tambah Perangkat
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder="Cari nama atau MAC address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8 w-72"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          {filtered.length} dari {items.length} perangkat
        </span>
        <span className="ml-auto text-xs text-muted-foreground">
          {autoPing
            ? `Ping otomatis setiap ${interval} detik`
            : "Ping otomatis dimatikan — cek manual"}
        </span>
      </div>

      {notice && (
        <WolNotice variant={notice.variant} message={notice.message} />
      )}

      {listQ.isError ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Gagal memuat daftar perangkat.</p>
              <p className="mt-0.5 text-xs">
                {errorDetail ?? "Periksa koneksi Anda atau hubungi admin."}
              </p>
            </div>
          </div>
        </div>
      ) : listQ.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-40 animate-pulse rounded-xl bg-card ring-1 ring-border"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <Wifi className="mx-auto mb-2 size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Belum ada perangkat yang bisa Anda lihat.
          </p>
          <Button
            onClick={() => { setFormKey((k) => k + 1); setFormOpen(true) }}
            size="sm"
            className="mt-3 gap-1.5"
          >
            <Plus className="size-3.5" />
            Tambah Perangkat
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((device) => {
            const waking = wakeMut.isPending && wakeTarget === device.id
            const checking = checkMut.isPending && checkTarget === device.id
            const status = statusById[device.id]
            const view = describeDeviceStatus(device, status)
            return (
              <div
                key={device.id}
                className="rounded-xl bg-card ring-1 ring-border p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{device.name}</p>
                    <code className="text-[11px] font-mono text-muted-foreground">
                      {formatMac(device.mac_address)}
                    </code>
                  </div>
                  <WolStatusBadge
                    device={device}
                    status={status}
                    showHint
                    className="max-w-52 text-right"
                  />
                </div>

                {device.description && (
                  <p className="text-xs text-muted-foreground">{device.description}</p>
                )}

                <div className="text-[11px] text-muted-foreground space-y-0.5">
                  <p>
                    IP: {status?.ip_address ?? device.ip_address ?? "belum diketahui"}
                    {status?.latency_ms != null && ` · ${status.latency_ms} ms`}
                  </p>
                  <p>Di-wake: {formatTimestamp(device.last_woken_at)}</p>
                  {device.is_owner && <p>Milik Anda (privat)</p>}
                  {!device.is_owner && device.owner_username && (
                    <p>Milik {device.owner_username}</p>
                  )}
                </div>

                <div className="mt-auto flex items-center gap-2">
                  <Button
                    size="sm"
                    className="gap-1.5"
                    disabled={waking || wakeMut.isPending}
                    onClick={() => handleWake(device)}
                  >
                    {waking ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Power className="size-3.5" />
                    )}
                    Bangun
                  </Button>
                  {view.suggestWake && (
                    <Button
                      size="sm"
                      className="gap-1.5"
                      disabled={waking || wakeMut.isPending}
                      onClick={() => handleWake(device)}
                    >
                      {waking ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Power className="size-3.5" />
                      )}
                      Wake lagi
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={checking || checkMut.isPending}
                    onClick={() => handleCheck(device)}
                  >
                    {checking ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Radio className="size-3.5" />
                    )}
                    Cek
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <WolDeviceFormDialog
        key={formKey}
        open={formOpen}
        onOpenChange={setFormOpen}
        onSubmit={handleCreate}
        mode="user"
      />
    </div>
  )
}

function errMessage(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const body = err.response?.data as { detail?: string } | undefined
    return body?.detail ?? fallback
  }
  return fallback
}
