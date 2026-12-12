/**
 * @pages/gateways/GatewayListPage
 *
 * Halaman daftar gateway untuk user biasa. Satu komponen dipakai untuk
 * semua submenu tipe (route `/gateways/:type`) dan untuk halaman
 * "Dibagikan dengan Saya" (`/gateways/shared`).
 *
 * Tampilan mengikuti kartu di reff.tsx (mock awal),Tapi ditulis di atas
 * design system aplikasi (token shadcn + dark mode).
 */

import { useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { AxiosError } from "axios"
import { Plus, Search, Terminal, TriangleAlert, Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/PageHeader"
import { useAppName } from "@/components/providers/SettingsProvider"
import {
  useDeleteGateway,
  useGateways,
  useCreateGatewaySession,
} from "@/api/hooks"
import {
  GATEWAY_TYPE_LABELS,
  GATEWAY_TYPES,
  type Gateway,
  type GatewayType,
} from "@/api/endpoints/gateway.service"
import { GatewayCard } from "./GatewayCard"
import { GatewayFormDialog } from "./GatewayFormDialog"
import { GatewayShareDialog } from "./GatewayShareDialog"
import { GatewayCredentialDialog } from "./GatewayCredentialDialog"
import { ConfirmDialog } from "@/pages/admin/components/ConfirmDialog"

interface GatewayListPageProps {
  /** "shared" = hanya gateway yang dibagikan ke user ini. */
  scope?: "mine" | "shared"
}

export default function GatewayListPage({ scope = "mine" }: GatewayListPageProps) {
  const params = useParams()
  const appName = useAppName()

  const typeParam = params.type as GatewayType | undefined
  const isSharedScope = scope === "shared"
  const gatewayType = typeParam && GATEWAY_TYPES.includes(typeParam) ? typeParam : undefined

  const listQ = useGateways({ scope, type: gatewayType })
  const deleteMut = useDeleteGateway()
  const sessionMut = useCreateGatewaySession()

  const [search, setSearch] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [editing, setEditing] = useState<Gateway | null>(null)
  const [shareTarget, setShareTarget] = useState<Gateway | null>(null)
  const [credentialTarget, setCredentialTarget] = useState<Gateway | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Gateway | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const items = useMemo(() => listQ.data ?? [], [listQ.data])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.host.toLowerCase().includes(q) ||
        (g.description ?? "").toLowerCase().includes(q) ||
        (g.owner?.username ?? "").toLowerCase().includes(q),
    )
  }, [items, search])

  const title = isSharedScope
    ? "Dibagikan dengan Saya"
    : gatewayType
      ? GATEWAY_TYPE_LABELS[gatewayType]
      : "Remote Gateway"

  function openForm(gw: Gateway | null) {
    setEditing(gw)
    // Remount form supaya isian lama tidak terbawa (form di-reset via key).
    setFormKey((k) => k + 1)
    setFormOpen(true)
  }

  async function handleOpenSession(gw: Gateway) {
    setNotice(null)
    try {
      const session = await sessionMut.mutateAsync(gw.id)
      if (session.session_url) {
        window.open(session.session_url, "_blank", "noopener,noreferrer")
      } else {
        setNotice(
          "Sesi berhasil dibuat, tapi service proxy gateway belum menentukan URL sesi.",
        )
      }
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setNotice(body?.detail ?? "Gagal membuka sesi.")
      } else {
        setNotice("Gagal membuka sesi.")
      }
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setNotice(null)
    try {
      await deleteMut.mutateAsync(deleteTarget.id)
      setDeleteTarget(null)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setNotice(body?.detail ?? "Gagal menghapus gateway.")
      } else {
        setNotice("Gagal menghapus gateway.")
      }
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
          ...(isSharedScope
            ? [{ label: "Remote Gateway", href: "/gateways/ssh" }]
            : []),
          { label: title },
        ]}
        title={title}
        description={
          isSharedScope
            ? "Gateway milik fellow member yang dibagikan ke Anda. Anda bisa memakainya, tapi tidak melihat kredensial dan tidak bisa mengubahnya."
            : "Koneksi yang Anda buat sendiri (SSH, Remote Desktop, Database, Compute, Container, Storage, Tunneling). Admin dapat melihat metadata dan mereset kredensial bila Anda lupa, tanpa pernah membaca secret Anda."
        }
        actions={
          !isSharedScope ? (
            <Button
              onClick={() => openForm(null)}
              className="gap-1.5"
            >
              <Plus className="size-3.5" />
              Tambah Gateway
            </Button>
          ) : undefined
        }
      />

      {/* Navigasi cepat antar tipe (submenu sidebar punya route yang sama). */}
      {!isSharedScope && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 pb-3">
          {GATEWAY_TYPES.map((t) => (
            <Link
              key={t}
              to={`/gateways/${t}`}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                gatewayType === t
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted hover:text-foreground"
              }`}
            >
              {GATEWAY_TYPE_LABELS[t]}
            </Link>
          ))}
          <Link
            to="/gateways/shared"
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <Share2 className="size-3.5" />
            Dibagikan dengan Saya
          </Link>
        </div>
      )}

      {/* Filter */}
      <div className="flex items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder="Cari nama, host, atau deskripsi..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8 w-64"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          {filtered.length} dari {items.length} gateway
        </span>
      </div>

      {notice && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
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
                {errorDetail ?? "Periksa koneksi Anda atau hubungi admin."}
              </p>
            </div>
          </div>
        </div>
      ) : listQ.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-48 animate-pulse rounded-xl bg-card ring-1 ring-border" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <Terminal className="mx-auto mb-2 size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {isSharedScope
              ? "Belum ada gateway yang dibagikan ke Anda."
              : "Belum ada gateway pada kategori ini. Tambahkan koneksi pertama Anda."}
          </p>
          {!isSharedScope && (
            <Button
              onClick={() => openForm(null)}
              size="sm"
              className="mt-3 gap-1.5"
            >
              <Plus className="size-3.5" />
              Tambah Gateway
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((gw) => (
            <GatewayCard
              key={gw.id}
              gateway={gw}
              onOpenSession={handleOpenSession}
              onEdit={(g) => openForm(g)}
              onShare={setShareTarget}
              onCredential={setCredentialTarget}
              onDelete={setDeleteTarget}
              sessionPending={sessionMut.isPending}
            />
          ))}
        </div>
      )}

      <GatewayFormDialog
        key={formKey}
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        defaultType={gatewayType ?? "ssh"}
      />

      <GatewayShareDialog
        open={Boolean(shareTarget)}
        onOpenChange={(open) => !open && setShareTarget(null)}
        gateway={shareTarget}
      />

      <GatewayCredentialDialog
        open={Boolean(credentialTarget)}
        onOpenChange={(open) => !open && setCredentialTarget(null)}
        gateway={credentialTarget}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Hapus Gateway?"
        description={
          deleteTarget ? (
            <>
              Gateway{" "}
              <span className="font-mono font-medium">{deleteTarget.name}</span>{" "}
              akan dihapus, termasuk riwayat bagikannya. Tindakan ini tidak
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
