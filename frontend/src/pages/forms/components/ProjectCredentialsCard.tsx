/**
 * @components/ProjectCredentialsCard
 *
 * Kartu kredensial service proyek: connection string database dan
 * kredensial object storage. Kredensial hanya dikembalikan ke anggota
 * proyek; kalau user tidak punya akses, kartu tidak dirender.
 *
 * Backend:
 *   GET /api/deployments/{id}/credentials
 *   PUT /api/deployments/{id}/credentials
 */

import { useState } from "react"
import { AxiosError } from "axios"
import {
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  RefreshCw,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useProjectCredentials, useRotateCredentials } from "@/api/hooks"

interface ProjectCredentialsCardProps {
  projectId: string
}

function CredentialRow({
  label,
  value,
  secret = false,
}: {
  label: string
  value?: string | null
  secret?: boolean
}) {
  const [revealed, setRevealed] = useState(!secret)
  const [copied, setCopied] = useState(false)

  if (!value) {
    return (
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="text-muted-foreground">-</span>
      </div>
    )
  }

  const shown = revealed ? value : "•".repeat(Math.min(value.length, 24))

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value as string)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard ditolak browser — user menyalin manual dari teks.
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center gap-1">
        <code className="truncate rounded bg-muted px-1.5 py-0.5 font-mono">
          {shown}
        </code>
        {secret && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setRevealed(!revealed)}
            aria-label={revealed ? "Sembunyikan" : "Tampilkan"}
          >
            {revealed ? (
              <EyeOff className="h-3.5 w-3.5" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={handleCopy}
          aria-label="Salin"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </div>
  )
}

export function ProjectCredentialsCard({ projectId }: ProjectCredentialsCardProps) {
  const { data, isError, error } = useProjectCredentials(projectId)
  const rotate = useRotateCredentials()
  const [notice, setNotice] = useState<string | null>(null)

  const forbidden =
    isError && (error as AxiosError<{ detail?: string }>)?.response?.status === 403
  if (forbidden || (!data && isError)) return null
  if (!data?.database && !data?.storage) return null

  async function handleRotate(payload: {
    rotateDbPassword?: boolean
    rotateStorageKey?: boolean
  }) {
    try {
      await rotate.mutateAsync({ id: projectId, ...payload })
      setNotice("Kredensial berhasil diperbarui.")
      setTimeout(() => setNotice(null), 4000)
    } catch {
      setNotice("Gagal memperbarui kredensial.")
      setTimeout(() => setNotice(null), 4000)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" />
          Kredensial service
        </CardTitle>
        <CardDescription>
          Kredensial khusus proyek ini. Object storage memakai user khusus
          yang hanya bisa mengakses bucket proyek Anda, database memakai user
          yang hanya punya hak pada database proyek Anda.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.database && (
          <div className="space-y-2 rounded-md border border-border/60 p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Database className="h-4 w-4" />
              Database
            </p>
            <CredentialRow label="Host" value={data.database.host} />
            <CredentialRow
              label="Port"
              value={data.database.port ? String(data.database.port) : null}
            />
            <CredentialRow label="Database" value={data.database.name} />
            <CredentialRow label="User" value={data.database.user} />
            <CredentialRow
              label="Password"
              value={data.database.password}
              secret
            />
            <CredentialRow label="Connection string" value={data.database.url} />
            <Button
              size="sm"
              variant="outline"
              disabled={rotate.isPending}
              onClick={() =>
                handleRotate({ rotateDbPassword: true })
              }
            >
              {rotate.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Putarkan password database
            </Button>
          </div>
        )}

        {data.storage && (
          <div className="space-y-2 rounded-md border border-border/60 p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <HardDrive className="h-4 w-4" />
              Object storage
            </p>
            <CredentialRow label="Endpoint" value={data.storage.endpoint} />
            <CredentialRow label="Bucket" value={data.storage.bucket} />
            <CredentialRow label="Region" value={data.storage.region} />
            <CredentialRow label="Access key" value={data.storage.access_key} />
            <CredentialRow
              label="Secret key"
              value={data.storage.secret_key}
              secret
            />
            <Button
              size="sm"
              variant="outline"
              disabled={rotate.isPending}
              onClick={() => handleRotate({ rotateStorageKey: true })}
            >
              {rotate.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Buat ulang secret key
            </Button>
          </div>
        )}

        {notice && (
          <p className="text-xs text-muted-foreground">{notice}</p>
        )}
      </CardContent>
    </Card>
  )
}
