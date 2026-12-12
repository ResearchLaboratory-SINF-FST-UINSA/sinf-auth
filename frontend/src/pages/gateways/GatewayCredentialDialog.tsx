/**
 * @pages/gateways/GatewayCredentialDialog
 *
 * Kelola kredensial gateway milik sendiri.
 *
 *   - "Tampilkan" → minta secret plaintext ke backend (HANYA owner punya
 *     endpoint ini; admin ditolak 403).
 *   - "Putar"     → ganti secret dengan nilai acak baru. Versi kredensial
 *     naik sehingga semua sesi lama otomatis invalid.
 *
 * Secret ditampilkan di layar hanya untuk owner yang sedang melihat —
 * tiap汗水 dicatat di audit log backend.
 */

import { useState } from "react"
import { AxiosError } from "axios"
import { Copy, Check, Eye, Loader2, RotateCcw, TriangleAlert } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useRevealCredential, useRotateCredential } from "@/api/hooks"
import type { Gateway } from "@/api/endpoints/gateway.service"

interface GatewayCredentialDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  gateway: Gateway | null
}

export function GatewayCredentialDialog({
  open,
  onOpenChange,
  gateway,
}: GatewayCredentialDialogProps) {
  const revealMut = useRevealCredential()
  const rotateMut = useRotateCredential()

  const [secret, setSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [confirmRotate, setConfirmRotate] = useState(false)

  async function handleReveal() {
    if (!gateway) return
    setErrMsg(null)
    try {
      const result = await revealMut.mutateAsync(gateway.id)
      setSecret(result.secret)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal mengambil kredensial.")
      } else {
        setErrMsg("Gagal mengambil kredensial.")
      }
    }
  }

  async function handleCopy() {
    if (!secret) return
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // biarkan user salin manual
    }
  }

  async function handleRotate() {
    if (!gateway) return
    setErrMsg(null)
    try {
      await rotateMut.mutateAsync(gateway.id)
      setSecret(null)
      setConfirmRotate(false)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal memutar kredensial.")
      } else {
        setErrMsg("Gagal memutar kredensial.")
      }
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setSecret(null)
      setErrMsg(null)
      setConfirmRotate(false)
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kredensial Gateway</DialogTitle>
          <DialogDescription>
            {gateway ? (
              <>
                <span className="font-mono font-medium">{gateway.name}</span> —
                kredensial disimpan terenkripsi. Secret hanya bisa dilihat
                oleh pemilik gateway; admin hanya dapat mereset bila lupa.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        {gateway?.credential_reset_at && (
          <p className="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            Kredensial terakhir di-reset admin. Secret yang ditampilkan di
            bawah adalah secret terbaru.
          </p>
        )}

        {secret ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
              <code className="flex-1 break-all font-mono text-xs">{secret}</code>
              <Button variant="outline" size="sm" onClick={handleCopy}>
                {copied ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {copied ? "Tersalin" : "Copy"}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Tampilan ini tercatat di audit log.
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleReveal}
              disabled={revealMut.isPending || !gateway?.has_credential}
              className="gap-1.5"
            >
              {revealMut.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Eye className="size-3.5" />
              )}
              Tampilkan Kredensial
            </Button>
            <Button
              variant="outline"
              onClick={() => setConfirmRotate(true)}
              disabled={rotateMut.isPending || !gateway}
              className="gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              Putar Kredensial
            </Button>
            {gateway && !gateway.has_credential && (
              <span className="text-[11px] text-muted-foreground">
                Gateway ini belum punya kredensial tersimpan.
              </span>
            )}
          </div>
        )}

        {confirmRotate && (
          <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
            <p className="text-xs text-amber-800 dark:text-amber-200">
              Memutar kredensial generating secret acak baru. Secret lama
              langsung tidak berlaku dan semua sesi aktif dicabut.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmRotate(false)}
                disabled={rotateMut.isPending}
              >
                Batal
              </Button>
              <Button
                size="sm"
                onClick={handleRotate}
                disabled={rotateMut.isPending}
              >
                {rotateMut.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )}
                Putar Sekarang
              </Button>
            </div>
          </div>
        )}

        {errMsg && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {errMsg}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            Tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
