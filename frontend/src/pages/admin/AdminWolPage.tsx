/**
 * @pages/admin/AdminWolPage
 *
 * Manajemen perangkat WOL untuk SysAdmin:
 *   - tambah, edit, aktif/non-aktif, hapus perangkat,
 *   - atur siapa saja yang boleh melihat (assignment),
 *   - pengaturan ping otomatis: interval polling & toggle auto ping.
 *
 * Halaman ini memakai endpoint `/api/admin/wol/*` (butuh role SysAdmin),
 * terpisah dari halaman user `/wol` yang hanya bisa melihat perangkat yang
 * di-assign ke mereka dan mengirim magic packet.
 */

import { useEffect, useMemo, useState } from "react"
import { AxiosError } from "axios"
import {
  Loader2,
  Plus,
  Power,
  PowerOff,
  Radio,
  Save,
  Search,
  TriangleAlert,
  Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  useAdminShutdownDevice,
  useAdminWolDevices,
  useCheckWolDevice,
  useDeleteWolDevice,
  useUpdateWolDevice,
  useUpdateWolSettings,
  useWakeDevice,
  useWolSettings,
  useWolStatus,
} from "@/api/hooks"
import {
  formatMac,
  type WolDevice,
  type WolStatus,
} from "@/api/endpoints/wol.service"
import { WolDeviceFormDialog } from "@/pages/wol/WolDeviceFormDialog"
import { WolAssignmentDialog } from "@/pages/wol/WolAssignmentDialog"
import { WolNotice, type WolNoticeVariant } from "@/pages/wol/WolNotice"
import { WolStatusBadge } from "@/pages/wol/WolStatusBadge"
import { ConfirmDialog } from "@/pages/admin/components/ConfirmDialog"

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
}

export default function AdminWolPage() {
  const listQ = useAdminWolDevices()
  const settingsQ = useWolSettings()
  const updateSettingsMut = useUpdateWolSettings()
  const deleteMut = useDeleteWolDevice()
  const updateMut = useUpdateWolDevice()
  const wakeMut = useWakeDevice()
  const checkMut = useCheckWolDevice()
  const shutdownMut = useAdminShutdownDevice()

  const [search, setSearch] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [editing, setEditing] = useState<WolDevice | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<WolDevice | null>(null)
  const [shutdownTarget, setShutdownTarget] = useState<WolDevice | null>(null)
  const [accessTarget, setAccessTarget] = useState<WolDevice | null>(null)
  const [wakeTarget, setWakeTarget] = useState<number | null>(null)
  const [checkTarget, setCheckTarget] = useState<number | null>(null)
  const [notice, setNotice] = useState<{
    variant: WolNoticeVariant
    message: string
  } | null>(null)

  // Local state untuk form pengaturan (disisi dari server saat loaded).
  const [autoPing, setAutoPing] = useState(true)
  const [interval, setIntervalValue] = useState("5")
  const [settingsDirty, setSettingsDirty] = useState(false)

  useEffect(() => {
    if (!settingsQ.data) return
    setAutoPing(settingsQ.data.auto_ping_enabled)
    setIntervalValue(String(settingsQ.data.poll_interval_seconds))
    setSettingsDirty(false)
  }, [settingsQ.data])

  const items = useMemo(() => listQ.data ?? [], [listQ.data])
  const deviceIds = useMemo(() => items.map((d) => d.id), [items])

  // Polling status online/offline mengikuti pengaturan ping otomatis.
  const pollInterval = settingsQ.data?.poll_interval_seconds ?? 5
  const autoPingOn = settingsQ.data?.auto_ping_enabled ?? false
  const statusQ = useWolStatus(deviceIds, pollInterval, autoPingOn)
  const statusById = useMemo(() => {
    const map: Record<number, WolStatus> = {}
    for (const st of statusQ.data ?? []) map[st.device_id] = st
    return map
  }, [statusQ.data])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.mac_address.toLowerCase().includes(q) ||
        (d.owner_username ?? "").toLowerCase().includes(q),
    )
  }, [items, search])

  function openForm(device: WolDevice | null) {
    setEditing(device)
    setFormKey((k) => k + 1)
    setFormOpen(true)
  }

  async function handleSaveSettings() {
    setNotice(null)
    const seconds = Number(interval)
    if (!Number.isFinite(seconds) || seconds < 2 || seconds > 300) {
      setNotice({
        variant: "warning",
        message: "Interval harus berupa angka antara 2 dan 300 detik.",
      })
      return
    }
    try {
      await updateSettingsMut.mutateAsync({
        auto_ping_enabled: autoPing,
        poll_interval_seconds: Math.round(seconds),
      })
      setSettingsDirty(false)
      setNotice({ variant: "success", message: "Pengaturan ping disimpan." })
    } catch (err) {
      setNotice({ variant: "error", message: errorDetail(err, "Gagal menyimpan pengaturan.") })
    }
  }

  async function handleToggleActive(device: WolDevice) {
    setNotice(null)
    try {
      await updateMut.mutateAsync({
        id: device.id,
        payload: { is_active: !device.is_active },
      })
    } catch (err) {
      setNotice({
        variant: "error",
        message: errorDetail(err, "Gagal mengubah status perangkat."),
      })
    }
  }

  async function handleWake(device: WolDevice) {
    setNotice(null)
    setWakeTarget(device.id)
    try {
      await wakeMut.mutateAsync(device.id)
      setNotice({
        variant: "success",
        message: `Magic packet dikirim ke ${device.name}.`,
      })
    } catch (err) {
      setNotice({
        variant: "error",
        message: errorDetail(err, "Gagal mengirim magic packet."),
      })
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
      setNotice({
        variant: "error",
        message: errorDetail(err, "Gagal mengecek status perangkat."),
      })
    } finally {
      setCheckTarget(null)
    }
  }

  async function handleShutdown() {
    if (!shutdownTarget) return
    setNotice(null)
    try {
      await shutdownMut.mutateAsync(shutdownTarget.id)
      setNotice({
        variant: "success",
        message: `Perintah matikan dikirim ke ${shutdownTarget.name}. Mesin biasanya mati dalam 30–60 detik.`,
      })
      setShutdownTarget(null)
    } catch (err) {
      setNotice({
        variant: "error",
        message: errorDetail(err, "Gagal menjalankan perintah matikan."),
      })
      setShutdownTarget(null)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setNotice(null)
    try {
      await deleteMut.mutateAsync(deleteTarget.id)
      setDeleteTarget(null)
      setNotice({
        variant: "success",
        message: `Perangkat ${deleteTarget.name} dihapus.`,
      })
    } catch (err) {
      setNotice({
        variant: "error",
        message: errorDetail(err, "Gagal menghapus perangkat."),
      })
    }
  }

  const listErrorDetail =
    listQ.error instanceof AxiosError
      ? (listQ.error.response?.data as { detail?: string } | undefined)?.detail
      : undefined

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radio className="size-4" />
            Pengaturan Pings
          </CardTitle>
          <CardDescription>
            Auto ping menyalakan pengecekan berkala apakah perangkat benar-benar
            bangun. Nonaktifkan bila tidak dipakai — cek manual tetap tersedia.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="flex items-center gap-2">
            <Switch
              id="wol-auto-ping"
              checked={autoPing}
              onCheckedChange={(checked) => {
                setAutoPing(checked)
                setSettingsDirty(true)
              }}
            />
            <Label htmlFor="wol-auto-ping" className="text-sm">
              Ping otomatis
            </Label>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wol-interval" className="text-xs text-muted-foreground">
              Interval (detik)
            </Label>
            <Input
              id="wol-interval"
              type="number"
              min={2}
              max={300}
              value={interval}
              onChange={(e) => {
                setIntervalValue(e.target.value)
                setSettingsDirty(true)
              }}
              className="h-8 w-24"
            />
          </div>
          <Button
            size="sm"
            className="gap-1.5"
            disabled={!settingsDirty || updateSettingsMut.isPending}
            onClick={handleSaveSettings}
          >
            {updateSettingsMut.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            Simpan
          </Button>
          <p className="text-[11px] text-muted-foreground">
            {autoPing
              ? `Pengecekan otomatis tiap ${interval} detik.`
              : "Pengecekan otomatis dimatikan."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Power className="size-4" />
            Perangkat Wake-on-LAN
          </CardTitle>
          <CardDescription>
            Daftar perangkat yang bisa di-bangunkan. Perangkat yang dibuat
            user sendiri tetap terlihat di sini — admin bisa mengelola semua.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                placeholder="Cari nama, MAC, atau pemilik..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-8 w-72"
              />
            </div>
            <span className="text-xs text-muted-foreground">
              {filtered.length} dari {items.length} perangkat
            </span>
            <Button
              onClick={() => openForm(null)}
              size="sm"
              className="ml-auto gap-1.5"
            >
              <Plus className="size-3.5" />
              Tambah Perangkat
            </Button>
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
                    {listErrorDetail ??
                      "Pastikan Anda punya role SysAdmin dan endpoint /api/admin/wol aktif."}
                  </p>
                </div>
              </div>
            </div>
          ) : listQ.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-md bg-muted/50" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <p className="text-sm text-muted-foreground">
                Belum ada perangkat WOL yang terdaftar.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-3 font-semibold">Nama</th>
                    <th className="py-2 pr-3 font-semibold">MAC Address</th>
                    <th className="py-2 pr-3 font-semibold">IP</th>
                    <th className="py-2 pr-3 font-semibold">Pemilik</th>
                    <th className="py-2 pr-3 font-semibold">Kredensial Shutdown</th>
                    <th className="py-2 pr-3 font-semibold">Kondisi</th>
                    <th className="py-2 pr-3 font-semibold">Online</th>
                    <th className="py-2 pr-3 font-semibold">Terakhir Wake</th>
                    <th className="py-2 pr-3 font-semibold">Batas Boot</th>
                    <th className="py-2 pr-0 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((device) => {
                    const waking = wakeMut.isPending && wakeTarget === device.id
                    const toggling =
                      updateMut.isPending && updateMut.variables?.id === device.id
                    const checking = checkMut.isPending && checkTarget === device.id
                    return (
                      <tr
                        key={device.id}
                        className="border-b last:border-b-0 hover:bg-muted/30 transition-colors"
                      >
                        <td className="py-2.5 pr-3 font-medium">{device.name}</td>
                        <td className="py-2.5 pr-3">
                          <code className="text-[11px] font-mono text-muted-foreground">
                            {formatMac(device.mac_address)}
                          </code>
                        </td>
                        <td className="py-2.5 pr-3">
                          <code className="text-[11px] font-mono text-muted-foreground">
                            {device.ip_address ?? "—"}
                          </code>
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {device.shutdown_type ? (
                            <>
                              <span className="block font-medium text-foreground">
                                {SHUTDOWN_LABELS[device.shutdown_type] ?? device.shutdown_type}
                              </span>
                              <span className="block">
                                {device.shutdown_username ?? "—"}
                                {device.shutdown_target ? ` · ${device.shutdown_target}` : ""}
                              </span>
                              <span className="block font-mono">
                                {device.shutdown_password_set ? "••••••••" : "password belum diisi"}
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {device.owner_username ?? "Lab (admin)"}
                          {device.assigned_user_ids.length > 0 && (
                            <span className="ml-1 text-[10px]">
                              · {device.assigned_user_ids.length} user
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={device.is_active ? "default" : "secondary"}>
                            {device.is_active ? "Aktif" : "Non-aktif"}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3">
                          <WolStatusBadge
                            device={device}
                            status={statusById[device.id]}
                            showHint
                            className="max-w-56"
                          />
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {formatTimestamp(device.last_woken_at)}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {formatBootTimeout(device.boot_timeout_seconds)}
                        </td>
                        <td className="py-2.5 pr-0">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-1.5"
                              disabled={!device.is_active || waking || wakeMut.isPending}
                              onClick={() => handleWake(device)}
                            >
                              {waking ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Power className="size-3.5" />
                              )}
                              Wake
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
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
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-1.5 text-red-600 hover:text-red-700"
                              disabled={!device.shutdown_type}
                              onClick={() => setShutdownTarget(device)}
                            >
                              <PowerOff className="size-3.5" />
                              Matikan
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="gap-1.5"
                              onClick={() => setAccessTarget(device)}
                            >
                              <Users className="size-3.5" />
                              Akses
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={toggling}
                              onClick={() => handleToggleActive(device)}
                            >
                              {device.is_active ? "Non-aktifkan" : "Aktifkan"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openForm(device)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-red-600 hover:text-red-700"
                              onClick={() => setDeleteTarget(device)}
                            >
                              Hapus
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <WolDeviceFormDialog
        key={formKey}
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
      />

      <WolAssignmentDialog
        open={Boolean(accessTarget)}
        onOpenChange={(open) => !open && setAccessTarget(null)}
        device={accessTarget}
      />

      <ConfirmDialog
        open={Boolean(shutdownTarget)}
        onOpenChange={(open) => !open && setShutdownTarget(null)}
        title="Matikan Perangkat?"
        description={
          shutdownTarget ? (
            <>
              Perintah shutdown akan dikirim ke{" "}
              <span className="font-medium">{shutdownTarget.name}</span> (
              {SHUTDOWN_LABELS[shutdownTarget.shutdown_type ?? ""] ??
                shutdownTarget.shutdown_type}
              ). Mesin akan langsung mati dan seluruh pekerjaan yang belum
              disimpan akan hilang.
            </>
          ) : null
        }
        pending={shutdownMut.isPending}
        onConfirm={handleShutdown}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Hapus Perangkat?"
        description={
          deleteTarget ? (
            <>
              Perangkat{" "}
              <span className="font-mono font-medium">{deleteTarget.name}</span>{" "}
              akan dihapus permanen, termasuk assignment-nya. Tindakan ini tidak
              dapat dibatalkan.
            </>
          ) : null
        }
        pending={deleteMut.isPending}
        onConfirm={handleDelete}
      />
    </div>
  )
}

/** Tampilkan batas booting dalam detik + menitnya. */
function formatBootTimeout(seconds?: number | null): string {
  const total = seconds ?? 180
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return rest ? `${total} dtk (${minutes} mnt ${rest} dtk)` : `${total} dtk (${minutes} mnt)`
}

const SHUTDOWN_LABELS: Record<string, string> = {
  windows: "Windows",
  linux: "Linux / Ubuntu",
  proxmox: "Proxmox",
}

function errorDetail(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const body = err.response?.data as { detail?: string } | undefined
    return body?.detail ?? fallback
  }
  return fallback
}
