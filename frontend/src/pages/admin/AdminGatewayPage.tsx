/**
 * @pages/admin/AdminGatewayPage
 *
 * Halaman admin untuk Remote Gateway: melihat SEMUA gateway yang dibuat
 * user, membuka sesi tanpa mengetahui kredensial, dan mereset kredensial
 * ketika owner lupa.
 *
 * Yang TIDAK ada di halaman ini: tombol untuk membaca secret gateway
 * orang lain. Backend juga tidak menyediakan endpoint-nya — admin hanya
 * bisa mereset, lalu owner mengambil secret baru sendiri.
 */

import { useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { AxiosError } from "axios"
import {
  KeyRound,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  TriangleAlert,
  Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PageHeader } from "@/components/PageHeader"
import { useAppName } from "@/components/providers/SettingsProvider"
import {
  useAdminGateways,
  useAdminGatewaySession,
  useAdminResetCredential,
  useAdminRevokeSessions,
} from "@/api/hooks"
import {
  GATEWAY_TYPE_LABELS,
  GATEWAY_TYPES,
  type Gateway,
  type GatewayType,
} from "@/api/endpoints/gateway.service"

export default function AdminGatewayPage() {
  const params = useParams()
  const appName = useAppName()

  const typeParam = params.type as GatewayType | undefined
  const gatewayType =
    typeParam && GATEWAY_TYPES.includes(typeParam) ? typeParam : undefined

  const listQ = useAdminGateways(gatewayType ? { type: gatewayType } : {})
  const resetMut = useAdminResetCredential()
  const revokeMut = useAdminRevokeSessions()
  const sessionMut = useAdminGatewaySession()

  const [search, setSearch] = useState("")
  const [notice, setNotice] = useState<string | null>(null)
  const [resetTarget, setResetTarget] = useState<Gateway | null>(null)

  const items = useMemo(() => listQ.data ?? [], [listQ.data])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.host.toLowerCase().includes(q) ||
        (g.owner?.username ?? "").toLowerCase().includes(q) ||
        (g.owner?.full_name ?? "").toLowerCase().includes(q),
    )
  }, [items, search])

  async function handleOpenSession(gw: Gateway) {
    setNotice(null)
    try {
      const session = await sessionMut.mutateAsync(gw.id)
      if (session.session_url) {
        window.open(session.session_url, "_blank", "noopener,noreferrer")
      } else {
        setNotice(
          "Sesi dibuat, tapi service proxy gateway belum menentukan URL sesi.",
        )
      }
    } catch (err) {
      setNotice(errorMessage(err, "Gagal membuka sesi."))
    }
  }

  async function handleReset() {
    if (!resetTarget) return
    setNotice(null)
    try {
      const result = await resetMut.mutateAsync(resetTarget.id)
      setResetTarget(null)
      setNotice(result.message)
    } catch (err) {
      setNotice(errorMessage(err, "Gagal mereset kredensial."))
    }
  }

  async function handleRevoke(gw: Gateway) {
    setNotice(null)
    try {
      const result = await revokeMut.mutateAsync(gw.id)
      setNotice(result.message)
    } catch (err) {
      setNotice(errorMessage(err, "Gagal mencabut sesi."))
    }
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
          { label: "Admin", href: "/admin" },
          { label: "Remote Gateway" },
        ]}
        title="Remote Gateway"
        description="Semua gateway yang dibuat pengguna. Admin dapat membuka sesi lewat broker tanpa perlu mengetahui kredensial, dan dapat mereset kredensial ketika pemilik lupa — nilai secret baru hanya bisa diambil oleh pemilik gateway."
      />

      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 pb-3">
        <Link
          to="/admin/gateways"
          className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
            !gatewayType
              ? "bg-primary text-primary-foreground"
              : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground"
          }`}
        >
          Semua Gateway
        </Link>
        {GATEWAY_TYPES.map((t) => (
          <Link
            key={t}
            to={`/admin/gateways/${t}`}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              gatewayType === t
                ? "bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground"
            }`}
          >
            {GATEWAY_TYPE_LABELS[t]}
          </Link>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder="Cari nama, host, atau owner..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8 w-72"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          {filtered.length} dari {items.length} gateway
        </span>
      </div>

      {notice && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          {notice}
        </div>
      )}

      {listQ.isError ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Gagal memuat daftar gateway.</p>
              <p className="mt-0.5 text-xs">
                {errorDetail ?? "Periksa koneksi Anda."}
              </p>
            </div>
          </div>
        </div>
      ) : listQ.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded-md bg-muted/40" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <Users className="mx-auto mb-2 size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Belum ada gateway yang dibuat pengguna.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="py-2.5 pr-3 font-semibold">Gateway</th>
                <th className="py-2.5 pr-3 font-semibold">Tipe</th>
                <th className="py-2.5 pr-3 font-semibold">Pemilik</th>
                <th className="py-2.5 pr-3 font-semibold">Endpoint</th>
                <th className="py-2.5 pr-3 font-semibold">Kredensial</th>
                <th className="py-2.5 pr-0 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((g) => (
                <tr
                  key={g.id}
                  className="border-b last:border-b-0 transition-colors hover:bg-muted/30"
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-mono text-xs font-medium">{g.name}</div>
                    {g.description && (
                      <p className="mt-0.5 max-w-[260px] truncate text-[11px] text-muted-foreground">
                        {g.description}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge variant="outline" className="text-[10px]">
                      {GATEWAY_TYPE_LABELS[g.gateway_type as GatewayType]}
                    </Badge>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="font-mono text-xs">
                      @{g.owner?.username ?? "?"}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {g.owner?.full_name ?? "—"}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                    {g.host}
                    {g.port ? `:${g.port}` : ""}
                  </td>
                  <td className="py-2.5 pr-3">
                    {g.has_credential ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                      >
                        <KeyRound className="size-3" />
                        Tersimpan
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] text-muted-foreground"
                      >
                        Tidak ada
                      </Badge>
                    )}
                    {g.credential_reset_at && (
                      <p className="mt-1 text-[10px] text-amber-600 dark:text-amber-400">
                        di-reset admin
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 pr-0">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenSession(g)}
                        disabled={sessionMut.isPending}
                        className="gap-1.5"
                      >
                        <Play className="size-3.5" />
                        Sesi
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevoke(g)}
                        disabled={revokeMut.isPending}
                        className="gap-1.5"
                      >
                        <RotateCcw className="size-3.5" />
                        Cabut Sesi
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setResetTarget(g)}
                        className="gap-1.5 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <KeyRound className="size-3.5" />
                        Reset Kredensial
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Konfirmasi reset kredensial */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => !open && setResetTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <ShieldAlert className="size-4" /> Reset Kredensial Gateway
            </DialogTitle>
            <DialogDescription>
              {resetTarget ? (
                <>
                  Kredensial gateway{" "}
                  <span className="font-mono font-medium">{resetTarget.name}</span>{" "}
                  milik{" "}
                  <span className="font-mono">@{resetTarget.owner?.username}</span>{" "}
                  akan diganti dengan secret acak baru. Secret lama langsung
                  tidak berlaku dan seluruh sesi aktif dicabut. Nilai secret
                  baru{" "}
                  <strong>tidak pernah</strong> ditampilkan di sini — pemilik
                  gateway mengambilnya sendiri di halamannya.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setResetTarget(null)}
              disabled={resetMut.isPending}
            >
              Batal
            </Button>
            <Button
              className="bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700"
              onClick={handleReset}
              disabled={resetMut.isPending}
            >
              {resetMut.isPending ? "Memproses..." : "Reset Kredensial"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const body = err.response?.data as { detail?: string } | undefined
    return body?.detail ?? fallback
  }
  return fallback
}
