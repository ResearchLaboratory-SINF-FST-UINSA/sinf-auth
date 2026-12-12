/**
 * @pages/gateways/GatewayCard
 *
 * Kartu satu koneksi gateway. Menampilkan metadata koneksi (tanpa secret)
 * + aksi sesuai hak akses caller:
 *   - Semua user (owner maupun penerima share): copy koneksi, buka sesi.
 *   - Owner saja: bagikan, kredensial, edit, hapus.
 *
 * Design memakai token shadcn (bg-card, text-muted-foreground, primary)
 * supaya konsisten dengan halaman lain di aplikasi.
 */

import { useState } from "react"
import {
  Copy,
  Check,
  Pencil,
  Share2,
  KeyRound,
  Trash2,
  Play,
  Terminal,
  User,
} from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  GATEWAY_TYPE_LABELS,
  type Gateway,
  type GatewayType,
} from "@/api/endpoints/gateway.service"

/** Ringkasan perintah CLI per tipe — dipakai tombol "Copy". */
export function buildConnectionHint(gw: Gateway): string {
  const host = gw.host
  const port = gw.port ? `:${gw.port}` : ""
  const user = gw.login_username ? `${gw.login_username}@` : ""
  switch (gw.gateway_type) {
    case "ssh":
      return `ssh -J ${user}gw.sinflab.my.id ${user}${host}${port ? ` -p ${gw.port}` : ""}`
    case "rdp":
      return `xfreerdp /v:${host}${port} /u:${gw.login_username ?? "user"}`
    case "db":
      return gw.connection_uri ?? `${host}${port}`
    case "compute":
      return gw.connection_uri ?? `https://${host}${port}`
    case "containers":
      return `docker logs -f ${host}`
    case "storage":
      return gw.connection_uri ?? `https://${host}`
    case "tunnel":
      return `sinf-tunnel http ${gw.port ?? 8000} --host ${host}`
    default:
      return `${user}${host}${port}`
  }
}

interface GatewayCardProps {
  gateway: Gateway
  /** True untuk scope admin (tampilkan kolom owner + aksi admin). */
  showOwner?: boolean
  onOpenSession?: (gw: Gateway) => void
  onEdit?: (gw: Gateway) => void
  onShare?: (gw: Gateway) => void
  onCredential?: (gw: Gateway) => void
  onDelete?: (gw: Gateway) => void
  sessionPending?: boolean
}

export function GatewayCard({
  gateway: gw,
  showOwner = false,
  onOpenSession,
  onEdit,
  onShare,
  onCredential,
  onDelete,
  sessionPending = false,
}: GatewayCardProps) {
  const [copied, setCopied] = useState(false)
  const hint = buildConnectionHint(gw)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(hint)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard ditolak browser — biarkan user salin manual dari teks.
    }
  }

  const ownerActions = gw.is_owner

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="font-mono text-sm truncate">{gw.name}</CardTitle>
            <CardDescription className="text-xs">
              {GATEWAY_TYPE_LABELS[gw.gateway_type as GatewayType]}
              {gw.subtype ? ` • ${gw.subtype}` : ""}
            </CardDescription>
          </div>
          <Badge variant="outline" className="shrink-0 text-[10px]">
            {gw.is_active ? "Aktif" : "Nonaktif"}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <Badge variant="secondary" className="text-[10px] font-mono">
            {gw.host}
            {gw.port ? `:${gw.port}` : ""}
          </Badge>
          {gw.login_username && (
            <Badge variant="outline" className="text-[10px] font-mono">
              <User className="size-3" />
              {gw.login_username}
            </Badge>
          )}
          {gw.has_credential ? (
            <Badge
              variant="outline"
              className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
            >
              <KeyRound className="size-3" />
              Kredensial tersimpan
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              Tanpa kredensial
            </Badge>
          )}
          {!gw.is_owner && (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              Dibagikan oleh @{gw.owner?.username ?? "?"}
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-3">
        {gw.description && (
          <p className="text-xs text-muted-foreground line-clamp-2">{gw.description}</p>
        )}

        {showOwner && gw.owner && (
          <p className="text-[11px] text-muted-foreground">
            Pemilik:{" "}
            <span className="font-mono text-foreground">
              @{gw.owner.username}
            </span>{" "}
            — {gw.owner.full_name}
          </p>
        )}

        {gw.credential_reset_at && gw.is_owner && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-200">
            Kredensial direset admin — secret lama tidak berlaku lagi. Ambil
            secret baru lewat tombol "Kredensial".
          </p>
        )}

        <div className="rounded-md border bg-muted/40 px-2.5 py-2">
          <p className="font-mono text-[11px] text-muted-foreground break-all">
            {hint}
          </p>
        </div>
      </CardContent>

      <CardFooter className="flex flex-wrap items-center gap-1.5 border-t pt-3">
        <Button
          variant="outline"
          size="sm"
          onClick={handleCopy}
          className="gap-1.5"
          title="Copy perintah koneksi"
        >
          {copied ? (
            <Check className="size-3.5 text-emerald-600" />
          ) : (
            <Copy className="size-3.5" />
          )}
          {copied ? "Tersalin" : "Copy"}
        </Button>

        {onOpenSession && (
          <Button
            size="sm"
            onClick={() => onOpenSession(gw)}
            disabled={sessionPending}
            className="gap-1.5"
            title="Buka sesi lewat gateway (tanpa melihat kredensial)"
          >
            <Play className="size-3.5" />
            {sessionPending ? "Membuka..." : "Buka Sesi"}
          </Button>
        )}

        {ownerActions && onShare && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onShare(gw)}
            className="gap-1.5"
          >
            <Share2 className="size-3.5" />
            Bagikan
          </Button>
        )}

        {ownerActions && onCredential && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onCredential(gw)}
            className="gap-1.5"
          >
            <KeyRound className="size-3.5" />
            Kredensial
          </Button>
        )}

        {ownerActions && onEdit && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onEdit(gw)}
            title="Edit gateway"
          >
            <Pencil className="size-3.5" />
          </Button>
        )}

        {ownerActions && onDelete && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onDelete(gw)}
            title="Hapus gateway"
            className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}

        {!ownerActions && (
          <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Terminal className="size-3" />
            Akses pakai saja
          </span>
        )}
      </CardFooter>
    </Card>
  )
}
