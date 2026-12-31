/**
 * @pages/wol/WolDeviceFormDialog
 *
 * Form create + edit perangkat WOL.
 *
 * Dua mode:
 *   - USER  : `onSubmit` diisi → perangkat didaftarkan sebagai milik caller
 *             (privat, admin tetap bisa melihat).
 *   - ADMIN : tanpa `onSubmit` → create/update lewat endpoint /admin/wol.
 *
 * MAC address tidak bisa diubah saat edit — identitas perangkat terikat
 * pada MAC itu, jadi penggantian harus lewat perangkat baru.
 *
 * State form di-reset lewat remount: pemanggil memasang `key` yang berubah
 * tiap kali dialog dibuka.
 */

import { useState } from "react"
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
import {
  useAdminCreateWolDevice,
  useUpdateWolDevice,
} from "@/api/hooks"
import {
  isValidMac,
  normalizeMac,
  type WolDevice,
  type WolDeviceCreatePayload,
  type WolShutdownPlatform,
} from "@/api/endpoints/wol.service"
import { WolNotice } from "./WolNotice"

export interface WolDeviceFormPayload {
  name: string
  mac_address: string
  description?: string | null
  ip_address?: string | null
  shutdown_type?: WolShutdownPlatform | null
  shutdown_username?: string | null
  shutdown_password?: string | null
  shutdown_target?: string | null
}

/** Label platform remote shutdown. */
const SHUTDOWN_OPTIONS: { value: WolShutdownPlatform; label: string }[] = [
  { value: "windows", label: "Windows" },
  { value: "linux", label: "Linux / Ubuntu" },
  { value: "proxmox", label: "Proxmox" },
]

interface WolDeviceFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing?: WolDevice | null
  /** Handler custom (mode user). Bila diisi, form tidak memakai endpoint admin. */
  onSubmit?: (payload: WolDeviceFormPayload) => Promise<void>
  /** "admin" (default) menampilkan kolom kredensial shutdown. */
  mode?: "admin" | "user"
}

export function WolDeviceFormDialog({
  open,
  onOpenChange,
  editing,
  onSubmit,
  mode = "admin",
}: WolDeviceFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <WolDeviceFormBody
          editing={editing ?? null}
          onSubmit={onSubmit}
          mode={mode}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function WolDeviceFormBody({
  editing,
  onSubmit,
  mode,
  onClose,
}: {
  editing: WolDevice | null
  onSubmit?: (payload: WolDeviceFormPayload) => Promise<void>
  mode: "admin" | "user"
  onClose: () => void
}) {
  const isEdit = Boolean(editing?.id)
  const createMut = useAdminCreateWolDevice()
  const updateMut = useUpdateWolDevice()

  const [name, setName] = useState(editing?.name ?? "")
  const [mac, setMac] = useState(editing?.mac_address ?? "")
  const [description, setDescription] = useState(editing?.description ?? "")
  const [ipAddress, setIpAddress] = useState(editing?.ip_address ?? "")
  const [shutdownType, setShutdownType] = useState<WolShutdownPlatform | "">(
    editing?.shutdown_type ?? "",
  )
  const [shutdownUsername, setShutdownUsername] = useState(
    editing?.shutdown_username ?? "",
  )
  const [shutdownPassword, setShutdownPassword] = useState("")
  const [shutdownTarget, setShutdownTarget] = useState(
    editing?.shutdown_target ?? "",
  )
  const [bootTimeout, setBootTimeout] = useState(
    String(editing?.boot_timeout_seconds ?? 180),
  )
  const [errMsg, setErrMsg] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg(null)

    if (!name.trim()) {
      setErrMsg("Nama perangkat wajib diisi.")
      return
    }
    if (!isEdit && !isValidMac(mac)) {
      setErrMsg("MAC address tidak valid. Format: AA:BB:CC:DD:EE:FF.")
      return
    }

    const payload: Omit<WolDeviceCreatePayload, "mac_address"> = {
      name: name.trim(),
      description: description.trim() || null,
      ip_address: ipAddress.trim() || null,
    }

    if (mode === "admin") {
      payload.shutdown_type = shutdownType || null
      payload.shutdown_username = shutdownUsername.trim() || null
      payload.shutdown_target = shutdownTarget.trim() || null
      const seconds = Number(bootTimeout)
      payload.boot_timeout_seconds =
        Number.isFinite(seconds) && seconds >= 30 ? Math.round(seconds) : 180
      // Password hanya dikirim kalau admin mengetiknya — server tidak pernah
      // mengirim password lama kembali ke browser.
      if (shutdownPassword) payload.shutdown_password = shutdownPassword
    }

    try {
      if (onSubmit) {
        // Mode user — daftarkan perangkat milik sendiri.
        await onSubmit({
          ...payload,
          mac_address: normalizeMac(mac),
        })
        return
      }
      if (isEdit && editing) {
        await updateMut.mutateAsync({ id: editing.id, payload })
      } else {
        await createMut.mutateAsync({
          ...payload,
          mac_address: normalizeMac(mac),
        })
      }
      onClose()
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal menyimpan perangkat.")
      } else {
        setErrMsg("Gagal menyimpan perangkat.")
      }
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {isEdit ? "Edit Perangkat" : "Tambah Perangkat"}
        </DialogTitle>
        <DialogDescription>
          {isEdit
            ? "Perbarui nama, deskripsi, dan IP. MAC address tidak dapat diubah."
            : "MAC address dipakai backend untuk menyusun magic packet (FF x6 + MAC x16) dan dikirim ke agent yang memegang akses broadcast LAN."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="w-name">Nama Perangkat</Label>
          <Input
            id="w-name"
            type="text"
            placeholder="Lab Komputer 1"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="w-mac">MAC Address</Label>
          <Input
            id="w-mac"
            type="text"
            placeholder="F4:6B:8C:05:0D:D1"
            value={mac}
            onChange={(e) => setMac(e.target.value)}
            disabled={isEdit}
            className={isEdit ? "bg-muted/40 cursor-not-allowed font-mono" : "font-mono"}
          />
          <p className="text-[11px] text-muted-foreground">
            12 digit heksadesimal. Separator (- dan :) diabaikan.{" "}
            {isEdit ? "Tidak bisa diubah setelah perangkat dibuat." : ""}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="w-ip">IP Address (opsional)</Label>
          <Input
            id="w-ip"
            type="text"
            placeholder="10.0.5.11"
            value={ipAddress}
            onChange={(e) => setIpAddress(e.target.value)}
            className="font-mono"
          />
          <p className="text-[11px] text-muted-foreground">
            Dipakai untuk mengecek apakah mesin sudah bangun. Kalau dikosongkan,
            IP dicari dari tabel ARP berdasarkan MAC address.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="w-desc">Deskripsi (opsional)</Label>
          <Input
            id="w-desc"
            type="text"
            placeholder="PC Praktikum Jaringan"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="w-boot-timeout">Batas waktu booting (detik)</Label>
          <Input
            id="w-boot-timeout"
            type="number"
            min={30}
            max={1800}
            step={30}
            value={bootTimeout}
            onChange={(e) => setBootTimeout(e.target.value)}
            className="w-32"
          />
          <p className="text-[11px] text-muted-foreground">
            Lamanya mesin butuh dari magic packet sampai online. PC biasa
            120–240 detik, server 300–600 detik. Setelah lewat batas ini UI
            menyuruh klik Wake lagi.
          </p>
        </div>

        {mode === "admin" && (
          <div className="space-y-3 rounded-md border border-dashed p-3">
            <div>
              <p className="text-sm font-medium">Remote Shutdown</p>
              <p className="text-[11px] text-muted-foreground">
                Opsional. Bila diisi, admin bisa mematikan mesin ini dari
                halaman WOL memakai kredensial di bawah.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="w-shutdown-type">Platform</Label>
              <select
                id="w-shutdown-type"
                value={shutdownType}
                onChange={(e) =>
                  setShutdownType(e.target.value as WolShutdownPlatform | "")
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">— tidak ada —</option>
                {SHUTDOWN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="w-shutdown-user">Username</Label>
                <Input
                  id="w-shutdown-user"
                  type="text"
                  placeholder={
                    shutdownType === "windows"
                      ? "Administrator"
                      : shutdownType === "proxmox"
                        ? "root"
                        : "ubuntu"
                  }
                  value={shutdownUsername}
                  onChange={(e) => setShutdownUsername(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="w-shutdown-pass">Password</Label>
                <Input
                  id="w-shutdown-pass"
                  type="password"
                  placeholder={
                    editing?.shutdown_password_set
                      ? "•••••••• (tersimpan — isi untuk mengganti)"
                      : "password akun"
                  }
                  value={shutdownPassword}
                  onChange={(e) => setShutdownPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </div>

            {shutdownType && (
              <div className="space-y-2">
                <Label htmlFor="w-shutdown-target">
                  {shutdownType === "proxmox"
                    ? "VMID (wajib, mis. 101 atau lxc:101)"
                    : shutdownType === "windows"
                      ? "Domain (opsional, mis. LAB)"
                      : "Target (opsional)"}
                </Label>
                <Input
                  id="w-shutdown-target"
                  type="text"
                  placeholder={
                    shutdownType === "proxmox" ? "101" : "opsional"
                  }
                  value={shutdownTarget}
                  onChange={(e) => setShutdownTarget(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {errMsg && <WolNotice variant="error" message={errMsg} />}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={pending}
          >
            Batal
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin" />
                Menyimpan...
              </span>
            ) : isEdit ? (
              "Simpan Perubahan"
            ) : (
              "Tambah Perangkat"
            )}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
