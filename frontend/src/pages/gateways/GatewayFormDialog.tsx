/**
 * @pages/gateways/GatewayFormDialog
 *
 * Form create + edit gateway.
 *
 * Perbedaan create vs edit:
 *   - Create: tipe gateway bisa dipilih (default dari submenu yang dibuka),
 *     kredensial boleh diisi. Kalau dikosongkan, server meng-generate
 *     secret acak yang ditampilkan SEKALI di dialog ini.
 *   - Edit: tipe terkunci. Kolom secret tidak bisa diubah di sini —
 *     ganti secret lewat aksi "Putar Kredensial" supaya versi kredensial
 *     naik dan sesi lama otomatis invalid.
 */

import { useEffect, useState } from "react"
import { AxiosError } from "axios"
import { Loader2, Copy, Check, TriangleAlert } from "lucide-react"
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
import { useCreateGateway, useUpdateGateway } from "@/api/hooks"
import {
  CREDENTIAL_TYPE_LABELS,
  GATEWAY_TYPE_LABELS,
  GATEWAY_TYPES,
  type CredentialType,
  type Gateway,
  type GatewayType,
} from "@/api/endpoints/gateway.service"

interface GatewayFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing?: Gateway | null
  /** Tipe default saat create (dari submenu sidebar). */
  defaultType?: GatewayType
}

export function GatewayFormDialog({
  open,
  onOpenChange,
  editing,
  defaultType = "ssh",
}: GatewayFormDialogProps) {
  const isEdit = Boolean(editing?.id)
  const createMut = useCreateGateway()
  const updateMut = useUpdateGateway()

  const [name, setName] = useState("")
  const [gatewayType, setGatewayType] = useState<GatewayType>(defaultType)
  const [subtype, setSubtype] = useState("")
  const [description, setDescription] = useState("")
  const [host, setHost] = useState("")
  const [port, setPort] = useState("")
  const [loginUsername, setLoginUsername] = useState("")
  const [credentialType, setCredentialType] = useState<CredentialType>("password")
  const [secret, setSecret] = useState("")
  const [connectionUri, setConnectionUri] = useState("")
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [generated, setGenerated] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    setErrMsg(null)
    setGenerated(null)
    setCopied(false)
    if (editing) {
      setName(editing.name)
      setGatewayType(editing.gateway_type)
      setSubtype(editing.subtype ?? "")
      setDescription(editing.description ?? "")
      setHost(editing.host)
      setPort(editing.port ? String(editing.port) : "")
      setLoginUsername(editing.login_username ?? "")
      setCredentialType(editing.credential_type ?? "password")
      setSecret("")
      setConnectionUri(editing.connection_uri ?? "")
    } else {
      setName("")
      setGatewayType(defaultType)
      setSubtype("")
      setDescription("")
      setHost("")
      setPort("")
      setLoginUsername("")
      setCredentialType("password")
      setSecret("")
      setConnectionUri("")
    }
  }, [open, editing, defaultType])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg(null)
    if (!name.trim() || !host.trim()) {
      setErrMsg("Nama dan host gateway wajib diisi.")
      return
    }
    const portNum = port.trim() ? Number(port.trim()) : null
    if (portNum !== null && (Number.isNaN(portNum) || portNum < 1 || portNum > 65535)) {
      setErrMsg("Port harus berupa angka antara 1 dan 65535.")
      return
    }

    const payload = {
      name: name.trim(),
      subtype: subtype.trim() || null,
      description: description.trim() || null,
      host: host.trim(),
      port: portNum,
      login_username: loginUsername.trim() || null,
      credential_type: credentialType,
      connection_uri: connectionUri.trim() || null,
    }

    try {
      if (isEdit && editing) {
        await updateMut.mutateAsync({ id: editing.id, payload })
        onOpenChange(false)
      } else {
        const result = await createMut.mutateAsync({
          ...payload,
          gateway_type: gatewayType,
          credential_secret: secret.trim() || null,
        })
        if (result.generated_credential) {
          // Secret hasil generate hanya tampil sekali di sini.
          setGenerated(result.generated_credential)
          return
        }
        onOpenChange(false)
      }
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal menyimpan gateway.")
      } else {
        setErrMsg("Gagal menyimpan gateway.")
      }
    }
  }

  async function copyGenerated() {
    if (!generated) return
    try {
      await navigator.clipboard.writeText(generated)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // biarkan user salin manual
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  // Secret sudah dibuat server → tampilkan sekali lalu tutup.
  if (generated) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Kredensial dibuat</DialogTitle>
            <DialogDescription>
              Simpan secret ini sekarang. Setelah dialog ditutup, secret hanya
              bisa diambil kembali lewat tombol "Kredensial".
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
              <code className="flex-1 break-all font-mono text-xs">
                {generated}
              </code>
              <Button variant="outline" size="sm" onClick={copyGenerated}>
                {copied ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {copied ? "Tersalin" : "Copy"}
              </Button>
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              Secret tidak disimpan di plaintext di mana pun kecuali terenkripsi
              di database.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>Saya sudah menyimpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Gateway" : "Tambah Gateway"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Perbarui metadata koneksi. Secret diganti lewat aksi Putar Kredensial."
              : "Koneksi ini tersimpan di akun Anda. Admin dapat melihat metadata dan mereset kredensial bila Anda lupa, tanpa pernah membaca secret."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="g-name">Nama Koneksi</Label>
            <Input
              id="g-name"
              type="text"
              placeholder="lab-linux-01.internal"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="g-type">Tipe</Label>
              <select
                id="g-type"
                value={gatewayType}
                onChange={(e) => setGatewayType(e.target.value as GatewayType)}
                disabled={isEdit}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none disabled:bg-muted/40 disabled:cursor-not-allowed"
              >
                {GATEWAY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {GATEWAY_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="g-subtype">Varian / OS / Engine</Label>
              <Input
                id="g-subtype"
                type="text"
                placeholder="Ubuntu 24.04 / PostgreSQL 16"
                value={subtype}
                onChange={(e) => setSubtype(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="g-desc">Deskripsi</Label>
            <Input
              id="g-desc"
              type="text"
              placeholder="Server Praktikum Administrasi Sistem"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="g-host">Host / Endpoint</Label>
              <Input
                id="g-host"
                type="text"
                placeholder="10.24.10.11"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="g-port">Port (opsional)</Label>
              <Input
                id="g-port"
                type="text"
                inputMode="numeric"
                placeholder="22"
                value={port}
                onChange={(e) => setPort(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="g-user">Username Login di Target</Label>
            <Input
              id="g-user"
              type="text"
              placeholder="aziz"
              value={loginUsername}
              onChange={(e) => setLoginUsername(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="g-credtype">Jenis Kredensial</Label>
            <select
              id="g-credtype"
              value={credentialType}
              onChange={(e) => setCredentialType(e.target.value as CredentialType)}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
            >
              {(Object.keys(CREDENTIAL_TYPE_LABELS) as CredentialType[]).map((c) => (
                <option key={c} value={c}>
                  {CREDENTIAL_TYPE_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="g-secret">
              {isEdit ? "Kredensial (tidak bisa diubah di sini)" : "Kredensial"}
            </Label>
            <Input
              id="g-secret"
              type="password"
              placeholder={
                isEdit
                  ? "Gunakan aksi Putar Kredensial"
                  : "Kosongkan untuk generate otomatis"
              }
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              disabled={isEdit}
              className={isEdit ? "bg-muted/40 cursor-not-allowed" : ""}
            />
            <p className="text-[11px] text-muted-foreground">
              Disimpan terenkripsi di database. Hanya Anda yang bisa melihatnya;
              admin hanya bisa mereset bila lupa.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="g-uri">URI Koneksi (opsional, tanpa secret)</Label>
            <Input
              id="g-uri"
              type="text"
              placeholder="postgresql://aziz@sql-gw.sinflab.my.id:15432/db"
              value={connectionUri}
              onChange={(e) => setConnectionUri(e.target.value)}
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
              variant="ghost"
              onClick={() => onOpenChange(false)}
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
                "Tambah Gateway"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
