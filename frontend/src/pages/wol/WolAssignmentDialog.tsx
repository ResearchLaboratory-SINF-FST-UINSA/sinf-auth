/**
 * @pages/wol/WolAssignmentDialog
 *
 * Kelola user yang boleh melihat satu perangkat WOL.
 *
 * Visibility aturan (backend):
 *   - SysAdmin → semua perangkat.
 *   - User biasa → perangkat miliknya sendiri, perangkat yang di-assign ke
 *     dia, dan perangkat milik admin yang belum di-assign ke siapa pun.
 *
 * Perangkat milik user TIDAK bisa disembunyikan dari admin.
 */

import { useEffect, useMemo, useState } from "react"
import { AxiosError } from "axios"
import { Loader2, Search } from "lucide-react"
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
import {
  useSetWolAssignments,
  useWolAssignableUsers,
  useWolAssignments,
} from "@/api/hooks"
import type { WolDevice } from "@/api/endpoints/wol.service"
import { WolNotice } from "./WolNotice"

interface WolAssignmentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  device: WolDevice | null
}

export function WolAssignmentDialog({
  open,
  onOpenChange,
  device,
}: WolAssignmentDialogProps) {
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  const [errMsg, setErrMsg] = useState<string | null>(null)

  const setAssignmentsMut = useSetWolAssignments()
  const deviceId = device?.id ?? null
  const assignmentsQ = useWolAssignments(open ? deviceId : null)
  const usersQ = useWolAssignableUsers(search)

  // Sinkronkan pilihan dengan assignment yang tersimpan di server.
  useEffect(() => {
    if (!open) return
    if (assignmentsQ.data) {
      setSelected(assignmentsQ.data.map((u) => u.user_id))
    }
  }, [open, assignmentsQ.data])

  const users = useMemo(() => usersQ.data ?? [], [usersQ.data])
  const assignedNames = useMemo(() => {
    const map: Record<string, string> = {}
    for (const u of assignmentsQ.data ?? []) map[u.user_id] = u.full_name
    return map
  }, [assignmentsQ.data])

  function toggle(userId: string) {
    setSelected((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    )
  }

  async function handleSave() {
    if (!deviceId) return
    setErrMsg(null)
    try {
      await setAssignmentsMut.mutateAsync({ deviceId, userIds: selected })
      onOpenChange(false)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setErrMsg(body?.detail ?? "Gagal menyimpan assignment.")
      } else {
        setErrMsg("Gagal menyimpan assignment.")
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>Kelola Akses Perangkat</DialogTitle>
          <DialogDescription>
            {device ? (
              <>
                Pilih user yang boleh melihat dan membangunkan perangkat{" "}
                <span className="font-medium">{device.name}</span>. Perangkat
                milik user tetap bisa diakses SysAdmin.
              </>
            ) : (
              "Pilih perangkat terlebih dahulu."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder="Cari nama atau username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-9"
          />
        </div>

        <div className="min-h-40 flex-1 overflow-y-auto rounded-md border">
          {usersQ.isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : users.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Tidak ada user yang cocok.
            </p>
          ) : (
            <ul className="divide-y">
              {users.map((user) => {
                const checked = selected.includes(user.user_id)
                return (
                  <li key={user.user_id}>
                    <button
                      type="button"
                      onClick={() => toggle(user.user_id)}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        readOnly
                        className="size-4 accent-primary"
                      />
                      <span className="flex-1">
                        <span className="block text-sm">{user.full_name}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {user.username} · {user.email}
                        </span>
                      </span>
                      {assignedNames[user.user_id] && (
                        <span className="text-[10px] text-muted-foreground">
                          ter-assign
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {errMsg && <WolNotice variant="error" message={errMsg} />}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={setAssignmentsMut.isPending}
          >
            Batal
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={setAssignmentsMut.isPending}
          >
            {setAssignmentsMut.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin" />
                Menyimpan...
              </span>
            ) : (
              "Simpan Akses"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
