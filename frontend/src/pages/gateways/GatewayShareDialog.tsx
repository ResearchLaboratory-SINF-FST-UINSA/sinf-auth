/**
 * @pages/gateways/GatewayShareDialog
 *
 * Bagikan satu gateway ke user lain berdasarkan username.
 *
 * Permission default = "use": penerima bisa memakai gateway (buka sesi)
 * dan melihat metadata, tapi tidak bisa edit, hapus, melihat kredensial,
 * atau=share ulang.
 */

import { useState } from "react"
import { AxiosError } from "axios"
import { Loader2, Trash2, UserPlus } from "lucide-react"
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
import { Badge } from "@/components/ui/badge"
import { useGatewayShares, useShareGateway, useUnshareGateway } from "@/api/hooks"
import type { Gateway } from "@/api/endpoints/gateway.service"

interface GatewayShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  gateway: Gateway | null
}

export function GatewayShareDialog({
  open,
  onOpenChange,
  gateway,
}: GatewayShareDialogProps) {
  const sharesQ = useGatewayShares(open && gateway ? gateway.id : null)
  const shareMut = useShareGateway()
  const unshareMut = useUnshareGateway()

  const [username, setUsername] = useState("")
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [okMsg, setOkMsg] = useState<string | null>(null)

  async function handleShare(e: React.FormEvent) {
    e.preventDefault()
    if (!gateway) return
    setErrMsg(null)
    setOkMsg(null)
    if (!username.trim()) {
      setErrMsg("Username wajib diisi.")
      return
    }
    try {
      await shareMut.mutateAsync({
        id: gateway.id,
        username: username.trim(),
      })
      setOkMsg(`Gateway berhasil dibagikan ke @${username.trim()}.`)
      setUsername("")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal membagikan gateway.")
      } else {
        setErrMsg("Gagal membagikan gateway.")
      }
    }
  }

  async function handleUnshare(shareId: string) {
    if (!gateway) return
    setErrMsg(null)
    try {
      await unshareMut.mutateAsync({ id: gateway.id, shareId })
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal mencabut akses.")
      } else {
        setErrMsg("Gagal mencabut akses.")
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Bagikan Gateway</DialogTitle>
          <DialogDescription>
            {gateway ? (
              <>
                Bagikan{" "}
                <span className="font-mono font-medium">{gateway.name}</span>{" "}
                ke fellow member berdasarkan username. Penerima hanya bisa
                memakai gateway — tidak melihat kredensial dan tidak bisa
                mengubahnya.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleShare} className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="g-share-username">Username Penerima</Label>
            <div className="flex items-center gap-2">
              <Input
                id="g-share-username"
                type="text"
                placeholder="nama-pengguna"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <Button type="submit" disabled={shareMut.isPending} className="gap-1.5">
                {shareMut.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <UserPlus className="size-3.5" />
                )}
                Bagikan
              </Button>
            </div>
          </div>

          {errMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {errMsg}
            </div>
          )}
          {okMsg && (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              {okMsg}
            </div>
          )}
        </form>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Sudah dibagikan ({sharesQ.data?.length ?? 0})
          </p>
          {sharesQ.isLoading ? (
            <div className="h-10 animate-pulse rounded-md bg-muted/40" />
          ) : (sharesQ.data?.length ?? 0) === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
              Belum ada yang berbagi gateway ini.
            </p>
          ) : (
            <div className="space-y-1.5">
              {sharesQ.data?.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">
                      @{s.shared_with.username}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {s.shared_with.full_name}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">
                      {s.permission === "use" ? "Pakai saja" : s.permission}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="Cabut akses"
                      disabled={unshareMut.isPending}
                      onClick={() => handleUnshare(s.id)}
                      className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
