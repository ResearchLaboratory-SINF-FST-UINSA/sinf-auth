# Plan 4 — Frontend: Reset Kredensial, Import, dan Export

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** User dan admin bisa reset kredensial dengan secret acak ATAU dengan teks yang mereka tentukan sendiri; admin bisa meng-import gateway massal (JSON/CSV/XLSX) dengan preview sebelum commit; admin dan user bisa export daftar gateway.

**Architecture:** Lapisan API (`gateway.service.ts` + `config.ts` + `hooks.ts`) exposes operasi baru. Dialog kredensial yang sudah ada (`GatewayCredentialDialog`) ditambah mode "Teks Sendiri" selain "Acak". Dialog baru `GatewayImportDialog` (admin) menangani upload → preview → commit dua tahap. Export memakai `URL.createObjectURL` atas response blob.

**Tech Stack:** React 19, TypeScript, Vite 8, TanStack Query v5, Axios 1.20, shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-27-gateway-per-type-pages-design.md` — bagian "Reset kredensial", "Import massal (admin)", "Export".

**Depends on:** Plan 1 (backend rotate/reset menerima body + `secret` di `GatewayResetResult`), Plan 2 (backend import preview/commit + export), Plan 3 (frontend per tipe).

## Global Constraints

- **TIDAK ada test runner frontend.** Verifikasi = `npx tsc -b` + `npm run build` + cek manual browser. Jangan menambah dependency test.
- Upload multipart WAJIB override header per-request: `headers: { "Content-Type": "multipart/form-data" }`. Instance axios bersama menyetel `Content-Type: application/json` secara global, dan tanpa override FormData HANCUR (body jadi string JSON `{"file":{}}`). JANGAN pakai `Content-Type: undefined` — hasilnya `application/x-www-form-urlencoded`.
- Secret plaintext dari server hanya disimpan di state lokal dialog, dibersihkan saat dialog ditutup. Tidak disimpan di localStorage/sessionStorage/query cache.
- Admin TIDAK boleh bisa membaca secret gateway orang lain. Reset admin dengan secret custom berarti admin menjadi TAHU secret itu — itu pilihan yang disetujui, dan dicatat di audit log backend.
- Export owner boleh menyertakan secret gateway sendiri; export admin metadata saja.
- File export owner bersifat sensitif — beri peringatan di UI sebelum mengunduh.
- Tidak ada migrasi database, tidak ada kolom baru.
- Copywriting Bahasa Indonesia.

## Review Focus

- **Secret bocor ke query string** — secret tidak boleh masuk URL. Kalau endpoint export memakai query param untuk secret, ganti ke header atau POST body. (Sesuai Plan 2, `include_secret` cuma flag boolean — secret-nya ada di body response, itu aman.)
- **Secret lama masih dipakai setelah reset custom** — kalau reset custom tidak menaikkan `credential_version`, sesi aktif lama masih berlaku dan user bingung kenapa kredensial baru tidak dipakai. Backend sudah menaikkan versi (Plan 1); FE harus menampilkan versi baru di UI.
- **Import yang gagal separuh** — commit import tidak boleh diam-diam leaving file yang tidak terimpor. Tiap baris gagal harus tampil dengan alasannya, dan jumlah berhasil/gagal harus terlihat.
- **File importchosen yang kelewat besar** — upload 6 MB harus ditolak di sisi server (Plan 2) dengan pesan jelas; FE jangan menunjukkan spinner selamanya.
- **Dialog reset yang tidak bisa dibatalkan** — setelah reset secret, secret lama mati permanen. Dialog harus minta konfirmasi, dan untuk mode "teks sendiri" harus mengonfirmasi ulang isi teksnya.
- **Upload multipart yang rusak** — FormData tanpa header override terkirim sebagai JSON dan server membalas error unhelpful. FE harus set header eksplisit.

---

### Task 1: Lapisan API — service, config, hooks

**Files:**
- Modify: `frontend/src/api/config.ts`
- Modify: `frontend/src/api/endpoints/gateway.service.ts`
- Modify: `frontend/src/api/hooks.ts`

**Interfaces:**
- Consumes: Plan 1 (body `secret` opsional pada rotate/reset, `GatewayResetResult.secret`), Plan 2 (endpoint import/export).
- Produces:
  - `config.ts` → `BACKEND_CONFIG.paths.gateways.export`, `BACKEND_CONFIG.paths.gateways.rotate` (sudah ada), `BACKEND_CONFIG.paths.admin.gateways.importPreview`, `BACKEND_CONFIG.paths.admin.gateways.importCommit`, `BACKEND_CONFIG.paths.admin.gateways.export`.
  - `gateway.service.ts` → `GatewayResetResult.secret: string | null`; `rotateCredential(id, secret?)` → `Promise<Gateway>` (rotate owner TIDAK mengembalikan secret); `adminResetCredential(id, secret?)` → `Promise<GatewayResetResult>`; `previewImport(file: File)`; `commitImport(rows)`; `exportGateways(params)`; `exportMyGateways(params)`.
  - `hooks.ts` → `useRotateCredential()` (menerima `{id, secret?}` → `Gateway`), `useAdminResetCredential()` (menerima `{id, secret?}` → `GatewayResetResult`), `useAdminBulkReset()` (menerima `{gatewayIds, secret?}` → `BulkResetResult`), `usePreviewGatewayImport()`, `useCommitGatewayImport()`. Export TIDAK pakai hook — dipanggil langsung dari `gatewayService` di `GatewayExportMenu` (sekali jalan, bukan query).

- [ ] **Step 1: Tambah path di `config.ts`**

Di blok `gateways` (user scope), tambahkan:

```ts
    gateways: {
      list: "/gateways",
      detail: (id: string) => `/gateways/${id}`,
      reveal: (id: string) => `/gateways/${id}/reveal`,
      rotate: (id: string) => `/gateways/${id}/rotate-credential`,
      share: (id: string) => `/gateways/${id}/share`,
      unshare: (id: string, shareId: string) => `/gateways/${id}/share/${shareId}`,
      shares: (id: string) => `/gateways/${id}/shares`,
      session: (id: string) => `/gateways/${id}/session`,
      audit: (id: string) => `/gateways/${id}/audit`,
      export: "/gateways/export",
    },
```

Di blok `admin.gateways`, tambahkan:

```ts
        importPreview: "/admin/gateways/import/preview",
        importCommit: "/admin/gateways/import/commit",
        bulkReset: "/admin/gateways/bulk/reset",
        export: "/admin/gateways/export",
```

- [ ] **Step 2: Tipe & service di `gateway.service.ts`**

a) Ubah `GatewayResetResult` — tambahkan `secret`:

```ts
export interface GatewayResetResult {
  id: string
  credential_version: number
  credential_updated_at: number | null
  credential_reset_at: number | null
  message: string
  /**
   * Secret baru — hanya terisi kalau ADMIN yang menetapkan secret custom
   * (admin yang menetangkannya, jadi wajar dikembalikan). Reset acak TIDAK
   * mengembalikannya, dan rotate oleh owner TIDAK pernah mengembalikannya.
   */
  secret: string | null
}
```

b) Tambahkan tipe baru:

```ts
export interface BulkImportRow {
  sheet: string
  row_number: number
  values: Record<string, unknown>
  errors: string[]
  warnings: string[]
  owner_username: string | null
  owner_resolved: string | null
}

export interface BulkImportPreview {
  rows: BulkImportRow[]
  total: number
  valid: number
  invalid: number
  warnings: string[]
}

export interface BulkImportResult {
  created: {
    row_number: number
    sheet: string
    gateway_id: string
    name: string
    owner_username: string
    owner_note: string | null
  }[]
  failed: { row_number: number; sheet: string; errors: string[] }[]
  summary: { created: number; failed: number; total: number }
}

export interface BulkResetResult {
  reset: { id: string; name: string; credential_version: number; secret: string | null }[]
  failed: { id: string; error: string }[]
  summary: { reset: number; failed: number }
}

export interface GatewayExportParams {
  format: "json" | "csv" | "xlsx"
  type?: GatewayType
  /** Hanya untuk export owner. */
  include_secret?: boolean
}
```

c) Ganti & tambah method service:

```ts
  /**
   * Ganti secret. `secret` kosong → server generate acak.
   *
   * Response TIDAK memuat secret — owner yang menetapkan secret custom
   * sudah tahu nilainya, dan yang tidak menetapkan mengambilnya lewat
   * "Tampilkan Kredensial".
   */
  async rotateCredential(
    id: string,
    secret?: string | null,
  ): Promise<Gateway> {
    const { data } = await api.post<Gateway>(
      BACKEND_CONFIG.paths.gateways.rotate(id),
      { secret: secret?.trim() || null },
    )
    return data
  },
```

```ts
  /** Reset kredensial gateway milik user lain. `secret` opsional. */
  async adminResetCredential(
    id: string,
    secret?: string | null,
  ): Promise<GatewayResetResult> {
    const { data } = await api.post<GatewayResetResult>(
      BACKEND_CONFIG.paths.admin.gateways.resetCredential(id),
      { secret: secret?.trim() || null },
    )
    return data
  },
```

```ts
  /** Upload file import massal → preview (tidak menulis ke database). */
  async previewImport(file: File): Promise<BulkImportPreview> {
    const form = new FormData()
    form.append("file", file)
    const { data } = await api.post<BulkImportPreview>(
      BACKEND_CONFIG.paths.admin.gateways.importPreview,
      form,
      { headers: { "Content-Type": "multipart/form-data" } },
    )
    return data
  },

  /** Commit baris yang lolos preview. */
  async commitImport(rows: BulkImportRow[]): Promise<BulkImportResult> {
    const { data } = await api.post<BulkImportResult>(
      BACKEND_CONFIG.paths.admin.gateways.importCommit,
      { rows },
    )
    return data
  },

  /** Download hasil export. Return blob + nama file. */
  async exportGateways(
    params: GatewayExportParams,
  ): Promise<{ blob: Blob; filename: string }> {
    const { data, headers } = await api.get<Blob>(
      BACKEND_CONFIG.paths.admin.gateways.export,
      {
        params: {
          format: params.format,
          ...(params.type ? { type: params.type } : {}),
        },
        responseType: "blob",
      },
    )
    return { blob: data, filename: filenameFromHeaders(headers) }
  },

  /** Export gateway milik sendiri. */
  /** Reset kredensial banyak gateway sekaligus (admin). */
  async adminBulkReset(
    gatewayIds: string[],
    secret?: string | null,
  ): Promise<BulkResetResult> {
    const { data } = await api.post<BulkResetResult>(
      BACKEND_CONFIG.paths.admin.gateways.bulkReset,
      { gateway_ids: gatewayIds, secret: secret?.trim() || null },
    )
    return data
  },

  async exportMyGateways(
    params: GatewayExportParams,
  ): Promise<{ blob: Blob; filename: string }> {
    const { data, headers } = await api.get<Blob>(
      BACKEND_CONFIG.paths.gateways.export,
      {
        params: {
          format: params.format,
          ...(params.type ? { type: params.type } : {}),
          ...(params.include_secret ? { include_secret: true } : {}),
        },
        responseType: "blob",
      },
    )
    return { blob: data, filename: filenameFromHeaders(headers) }
  },
```

d) Tambahkan helper filename di akhir file:

```ts
/** Ambil nama file dari header Content-Disposition, fallback ke default. */
function filenameFromHeaders(headers: unknown, fallback = "gateways.json"): string {
  const raw = (headers as { ["content-disposition"]?: string } | undefined)?.[
    "content-disposition"
  ]
  if (!raw) return fallback
  const match = /filename="?([^";]+)"?/i.exec(raw)
  return match?.[1] ?? fallback
}
```

- [ ] **Step 3: Hooks di `hooks.ts`**

Ganti `useRotateCredential` dan `useAdminResetCredential`:

```ts
export function useRotateCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; secret?: string | null }) =>
      gatewayService.rotateCredential(vars.id, vars.secret),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}

export function useAdminResetCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; secret?: string | null }) =>
      gatewayService.adminResetCredential(vars.id, vars.secret),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
    },
  })
}

export function useAdminBulkReset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { gatewayIds: string[]; secret?: string | null }) =>
      gatewayService.adminBulkReset(vars.gatewayIds, vars.secret),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
    },
  })
}

export function usePreviewGatewayImport() {
  return useMutation({
    mutationFn: (file: File) => gatewayService.previewImport(file),
  })
}

export function useCommitGatewayImport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (rows: BulkImportRow[]) => gatewayService.commitImport(rows),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "gateways"] })
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}
```

Tambahkan import `BulkImportRow` di header `hooks.ts` dari `gateway.service`.

- [ ] **Step 4: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0. Kalau ada call site lama yang memanggil `rotateMut.mutateAsync(gw.id)` — Task 2 akan memperbaikinya; sementara ini tambahkan overload yang menerima string:

```ts
export function useRotateCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; secret?: string | null } | string) =>
      typeof vars === "string"
        ? gatewayService.rotateCredential(vars)
        : gatewayService.rotateCredential(vars.id, vars.secret),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gateways"] })
    },
  })
}
```

Pakai bentuk union ini sampai Task 2 selesai, lalu boleh disederhanakan.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api/config.ts frontend/src/api/endpoints/gateway.service.ts frontend/src/api/hooks.ts
git commit -m "feat(gateway): API client untuk reset kredensial, import, dan export"
```

---

### Task 2: `GatewayCredentialDialog` — reset dengan secret acak atau teks sendiri

**Files:**
- Modify: `frontend/src/pages/gateways/GatewayCredentialDialog.tsx`

**Interfaces:**
- Consumes: Task 1 (`useRotateCredential` dengan `{id, secret}`).
- Produces: `GatewayCredentialDialog` dengan dua mode reset. Props TIDAK berubah.

- [ ] **Step 1: Implement**

Ganti isi dialog. Struktur final:

```tsx
/**
 * @pages/gateways/GatewayCredentialDialog
 *
 * Kelola kredensial gateway milik sendiri.
 *
 *   - "Tampilkan" → minta secret plaintext (HANYA owner; admin 403).
 *   - "Reset"     → ganti secret. Dua mode:
 *       • Acak       → server generate secret acak baru.
 *       • Teks Sendiri → Anda menentukan sendiri secretnya.
 *     Keduanya menaikkan versi kredensial sehingga sesi lama mati.
 *
 * Secret hanya tampil di layar selama dialog terbuka; tiap kali secret
 * ditampilkan tercatat di audit log backend.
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useRevealCredential, useRotateCredential } from "@/api/hooks"
import type { Gateway } from "@/api/endpoints/gateway.service"

type ResetMode = "random" | "custom"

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
  const [resetMode, setResetMode] = useState<ResetMode>("random")
  const [customSecret, setCustomSecret] = useState("")
  const [confirming, setConfirming] = useState(false)

  async function handleReveal() {
    if (!gateway) return
    setErrMsg(null)
    try {
      const result = await revealMut.mutateAsync(gateway.id)
      setSecret(result.secret)
    } catch (err) {
      setErrMsg(errorMessage(err, "Gagal mengambil kredensial."))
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

  async function handleReset() {
    if (!gateway) return
    setErrMsg(null)
    try {
      await rotateMut.mutateAsync({
        id: gateway.id,
        secret: resetMode === "custom" ? customSecret : null,
      })
      // Rotate owner TIDAK mengembalikan secret. Kalau user yang
      // menentukan sendiri, tampilkan teksnya (user sudah tahu);
      // kalau acak, user ambil lewat tombol "Tampilkan Kredensial".
      setSecret(resetMode === "custom" ? customSecret : null)
      setConfirming(false)
      setCustomSecret("")
    } catch (err) {
      setErrMsg(errorMessage(err, "Gagal mereset kredensial."))
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setSecret(null)
      setErrMsg(null)
      setConfirming(false)
      setCustomSecret("")
      setResetMode("random")
    }
    onOpenChange(next)
  }

  const customTooShort = resetMode === "custom" && customSecret.trim().length < 8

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
                oleh pemilik gateway.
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
              onClick={() => setConfirming(true)}
              disabled={rotateMut.isPending || !gateway}
              className="gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              Reset Kredensial
            </Button>
          </div>
        )}

        {confirming && (
          <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
            <div className="space-y-2">
              <Label htmlFor="reset-mode">Metode reset</Label>
              <select
                id="reset-mode"
                value={resetMode}
                onChange={(e) => setResetMode(e.target.value as ResetMode)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              >
                <option value="random">Secret acak (dihasilkan server)</option>
                <option value="custom">Teks sendiri yang saya tentukan</option>
              </select>
            </div>

            {resetMode === "custom" && (
              <div className="space-y-2">
                <Label htmlFor="reset-secret">Secret baru</Label>
                <Input
                  id="reset-secret"
                  type="password"
                  value={customSecret}
                  onChange={(e) => setCustomSecret(e.target.value)}
                  placeholder="Minimal 8 karakter"
                />
                {customTooShort && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Secret minimal 8 karakter.
                  </p>
                )}
              </div>
            )}

            <p className="text-xs text-amber-800 dark:text-amber-200">
              Secret lama langsung tidak berlaku dan semua sesi aktif dicabut.
              Tindakan ini tidak dapat dibatalkan.
            </p>

            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirming(false)}
                disabled={rotateMut.isPending}
              >
                Batal
              </Button>
              <Button
                size="sm"
                onClick={handleReset}
                disabled={rotateMut.isPending || customTooShort}
              >
                {rotateMut.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )}
                Reset Sekarang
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

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const body = err.response?.data as { detail?: string } | undefined
    return body?.detail ?? fallback
  }
  return fallback
}
```

- [ ] **Step 2: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/gateways/GatewayCredentialDialog.tsx
git commit -m "feat(gateway): reset kredensial dengan secret acak atau teks sendiri"
```

---

### Task 3: Reset kredensial admin dengan secret acak atau teks sendiri

**Files:**
- Modify: `frontend/src/pages/admin/AdminGatewayPage.tsx`

**Interfaces:**
- Consumes: Task 1 (`useAdminResetCredential` dengan `{id, secret}`).
- Produces: dialog reset admin dengan dua mode. `AdminGatewayPage` TIDAK pernah menampilkan secret gateway orang lain.

- [ ] **Step 1: Implement**

Di `AdminGatewayPage.tsx`, ganti pemanggilan reset:

```tsx
  async function handleReset() {
    if (!resetTarget) return
    setNotice(null)
    try {
      const result = await resetMut.mutateAsync({
        id: resetTarget.id,
        secret: resetMode === "custom" ? customSecret : null,
      })
      const note =
        resetMode === "custom"
          ? `${result.message} Secret yang Anda tentukan: ${result.secret ?? "-"}`
          : result.message
      setResetTarget(null)
      setCustomSecret("")
      setResetMode("random")
      setNotice(note)
    } catch (err) {
      setNotice(errorMessage(err, "Gagal mereset kredensial."))
    }
  }
```

Tambahkan state:

```tsx
  const [resetMode, setResetMode] = useState<"random" | "custom">("random")
  const [customSecret, setCustomSecret] = useState("")
```

Di dalam dialog konfirmasi reset yang sudah ada, ganti isinya dengan dua mode + input secret:

```tsx
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="admin-reset-mode">Metode reset</Label>
            <select
              id="admin-reset-mode"
              value={resetMode}
              onChange={(e) => setResetMode(e.target.value as "random" | "custom")}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
            >
              <option value="random">Secret acak (dihasilkan server)</option>
              <option value="custom">Teks sendiri yang saya tentukan</option>
            </select>
          </div>

          {resetMode === "custom" && (
            <div className="space-y-2">
              <Label htmlFor="admin-reset-secret">Secret baru</Label>
              <Input
                id="admin-reset-secret"
                type="password"
                value={customSecret}
                onChange={(e) => setCustomSecret(e.target.value)}
                placeholder="Minimal 8 karakter"
              />
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                Dengan memilih "teks sendiri", Anda menjadi pihak yang tahu
                secret ini. Tindakan tercatat di audit log.
              </p>
            </div>
          )}

          <p className="text-xs text-amber-800 dark:text-amber-200">
            Secret lama langsung tidak berlaku dan semua sesi aktif dicabut.
          </p>

          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setResetTarget(null)
                setResetMode("random")
                setCustomSecret("")
              }}
              disabled={resetMut.isPending}
            >
              Batal
            </Button>
            <Button
              size="sm"
              onClick={handleReset}
              disabled={
                resetMut.isPending ||
                (resetMode === "custom" && customSecret.trim().length < 8)
              }
            >
              {resetMut.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <KeyRound className="size-3.5" />
              )}
              Reset Sekarang
            </Button>
          </div>
        </div>
```

Tambahkan import `Label`, `Input`, `Loader2` kalau belum ada di file.

- [ ] **Step 2: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0.

---

### Task 4: `GatewayBulkResetDialog` — reset kredensial banyak gateway sekaligus (admin)

**Files:**
- Create: `frontend/src/pages/admin/GatewayBulkResetDialog.tsx`
- Modify: `frontend/src/pages/admin/AdminGatewayPage.tsx` — checkbox per baris + toolbar bulk

**Interfaces:**
- Consumes: Task 1 (`useAdminResetCredential` dengan `{id, secret}`).
- Produces:
  - `export function GatewayBulkResetDialog({ open, onOpenChange, targets }: { open: boolean; onOpenChange: (open: boolean) => void; targets: Gateway[] }): JSX.Element`
  - `AdminGatewayPage` — state `selected: Set<string>`, checkbox per baris tabel, toolbar `[N dipilih] [Reset Kredensial]`.

**Kenapa perlu:** admin sering perlu mereset banyak gateway sekaligus (mis. setelah rotasi password massal). Sekali-sekali per baris terlalu lambat.

**Batasan:** bulk reset memakai SATU secret untuk semua gateway yang dipilih (bisa acak, bisa teks yang ditentukan). Secret acak yang sama untuk banyak gateway itu Jurusan yang serene — server meng-generate satu secret lalu menerapkannya ke semua target. Kalau user butuh secret berbeda per gateway, reset manual per baris.

- [ ] **Step 1: Implement the dialog**

Buat `frontend/src/pages/admin/GatewayBulkResetDialog.tsx`:

```tsx
/**
 * @pages/admin/GatewayBulkResetDialog
 *
 * Reset kredensial banyak gateway sekaligus (admin). Satu secret dipakai
 * untuk semua target: acak (dihasilkan server) atau teks yang ditentukan.
 *
 * Secret lama dari semua target langsung mati dan sesi aktif dicabut.
 */

import { useState } from "react"
import { AxiosError } from "axios"
import { Loader2, TriangleAlert } from "lucide-react"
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
import { useAdminBulkReset } from "@/api/hooks"
import type { Gateway } from "@/api/endpoints/gateway.service"

interface GatewayBulkResetDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  targets: Gateway[]
}

export function GatewayBulkResetDialog({
  open,
  onOpenChange,
  targets,
}: GatewayBulkResetDialogProps) {
  const bulkMut = useAdminBulkReset()
  const [mode, setMode] = useState<"random" | "custom">("random")
  const [customSecret, setCustomSecret] = useState("")
  const [report, setReport] = useState<{ ok: string[]; failed: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const tooShort = mode === "custom" && customSecret.trim().length < 8

  async function handleReset() {
    setError(null)
    setReport(null)
    try {
      // Satu request ke /admin/gateways/bulk/reset. Server mengembalikan
      // laporan per gateway: yang berhasil dan yang gagal (mis. gateway
      // dihapus di antara waktu select dan klik).
      const result = await bulkMut.mutateAsync({
        gatewayIds: targets.map((gw) => gw.id),
        secret: mode === "custom" ? customSecret : null,
      })
      const nameById = new Map(targets.map((gw) => [gw.id, gw.name]))
      setReport({
        ok: result.reset.map((r) => nameById.get(r.id) ?? r.name),
        failed: result.failed.map(
          (f) => `${nameById.get(f.id) ?? f.id}: ${f.error}`,
        ),
      })
    } catch (err) {
      setError(errorMessage(err, "Gagal mereset kredensial."))
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setMode("random")
      setCustomSecret("")
      setReport(null)
      setError(null)
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset Kredensial ({targets.length} gateway)</DialogTitle>
          <DialogDescription>
            Secret lama dari semua gateway yang dipilih langsung tidak berlaku
            dan sesi aktif dicabut.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="bulk-reset-mode">Metode reset</Label>
            <select
              id="bulk-reset-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as "random" | "custom")}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
            >
              <option value="random">Secret acak (dihasilkan server)</option>
              <option value="custom">Teks sendiri yang saya tentukan</option>
            </select>
          </div>

          {mode === "custom" && (
            <div className="space-y-2">
              <Label htmlFor="bulk-reset-secret">Secret baru</Label>
              <Input
                id="bulk-reset-secret"
                type="password"
                value={customSecret}
                onChange={(e) => setCustomSecret(e.target.value)}
                placeholder="Minimal 8 karakter"
              />
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                Secret yang sama dipakai untuk semua gateway yang dipilih.
                Dengan memilih "teks sendiri", Anda menjadi pihak yang tahu
                secret ini. Tindakan tercatat di audit log.
              </p>
            </div>
          )}

          <div className="max-h-32 overflow-y-auto rounded-md border bg-muted/40 px-3 py-2">
            <ul className="space-y-0.5 font-mono text-[11px]">
              {targets.map((gw) => (
                <li key={gw.id}>{gw.name}</li>
              ))}
            </ul>
          </div>

          {report && (
            <div className="space-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
              <p className="font-medium">
                {report.ok.length} berhasil, {report.failed.length} gagal
              </p>
              {report.failed.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-red-600 dark:text-red-400">
                  {report.failed.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            Tutup
          </Button>
          <Button
            onClick={handleReset}
            disabled={bulkMut.isPending || tooShort || targets.length === 0}
          >
            {bulkMut.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <KeyRound className="size-3.5" />
            )}
            Reset {targets.length} Gateway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
```

Tambahkan import `KeyRound` dari lucide-react.

- [ ] **Step 2: Tambahkan checkbox + toolbar di `AdminGatewayPage`**

Di `AdminGatewayPage.tsx`:

a) State:

```tsx
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkResetOpen, setBulkResetOpen] = useState(false)
```

b) Helper:

```tsx
  const selectedGateways = useMemo(
    () => items.filter((g) => selected.has(g.id)),
    [items, selected],
  )

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
```

c) Toolbar di atas tabel:

```tsx
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">
          {selected.size} dipilih
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setBulkResetOpen(true)}
          disabled={selected.size === 0}
          className="gap-1.5"
        >
          <KeyRound className="size-3.5" />
          Reset Kredensial
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSelected(new Set())}
          disabled={selected.size === 0}
        >
          Batalkan Pilihan
        </Button>
      </div>
```

d) Kolom checkbox di `<thead>` dan `<tbody>` tabel yang sudah ada — tambahkan kolom pertama:

```tsx
                <th className="w-10 py-2.5 pr-1">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua"
                    checked={
                      items.length > 0 && selected.size === items.length
                    }
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? new Set(items.map((g) => g.id))
                          : new Set(),
                      )
                    }
                  />
                </th>
```

dan per baris:

```tsx
                      <td className="py-2.5 pr-1">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${g.name}`}
                          checked={selected.has(g.id)}
                          onChange={() => toggleSelected(g.id)}
                        />
                      </td>
```

e) Render dialog di akhir:

```tsx
      <GatewayBulkResetDialog
        open={bulkResetOpen}
        onOpenChange={setBulkResetOpen}
        targets={selectedGateways}
      />
```

f) Setelah bulk reset selesai, kosongkan pilihan: ubah `handleOpenChange` di dialog menjadi menerima callback, atau cukup panggil `setSelected(new Set())` saat dialog ditutup. Implementasikan dengan `onOpenChange={(open) => { if (!open) setSelected(new Set()); setBulkResetOpen(open) }}`.

- [ ] **Step 3: Type-check and build**

Run: `cd frontend && npx tsc -b && npm run build`
Expected: sukses.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/admin/GatewayBulkResetDialog.tsx frontend/src/pages/admin/AdminGatewayPage.tsx
git commit -m "feat(gateway): reset kredensial massal untuk beberapa gateway admin"
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/admin/AdminGatewayPage.tsx
git commit -m "feat(gateway): reset kredensial admin dengan secret acak atau teks sendiri"
```

---

### Task 5: User memperbarui koneksi gateway (metadata + ganti secret)

**Files:**
- Modify: `frontend/src/pages/gateways/dialogs/shared.tsx`
- Modify: `frontend/src/pages/gateways/dialogs/SshGatewayDialog.tsx` (dan 6 dialog lain)

**Interfaces:**
- Consumes: Task 1 (`useRotateCredential`).
- Produces: saat edit, perubahan metadata dikirim lewat `update`, dan bila secret baru diisi, secret dikirim lewat `rotate` (BUKAN lewat `update`).

**Kenapa bukan lewat update:** backend Plan 1 sudah menghapus `credential_secret` dari `GatewayUpdate`. Mengganti secret harus menaikkan `credential_version` supaya sesi lama mati — hanya endpoint rotate yang melakukannya.

- [ ] **Step 1: Tambahkan helper di `shared.tsx`**

Tambahkan ke `frontend/src/pages/gateways/dialogs/shared.tsx`:

```ts
/** Split payload edit menjadi bagian metadata dan bagian secret. */
export function splitSecretFromPayload(
  values: GatewayFormValues,
): { payload: GatewayUpdatePayload; secret: string | null } {
  return {
    payload: toUpdatePayload(values),
    secret: values.credential_secret.trim() || null,
  }
}
```

- [ ] **Step 2: Ubah alur submit di tiap dialog**

Di setiap file dialog (7 file), ganti blok `if (editing) { ... }` jadi:

```tsx
      if (editing) {
        const { payload, secret } = splitSecretFromPayload(values)
        await updateMut.mutateAsync({ id: editing.id, payload })
        if (secret) {
          // Ganti secret lewat rotate supaya versi kredensial naik dan
          // sesi lama otomatis invalid. Rotate owner tidak mengembalikan
          // secret — user yang mengetik secret itu sudah tahu nilainya.
          try {
            await rotateMut.mutateAsync({ id: editing.id, secret })
          } catch {
            setError(
              "Metadata tersimpan, tetapi penggantian kredensial gagal. Coba lagi lewat tombol Kredensial.",
            )
            return
          }
          setGenerated(secret)
          return
        }
        onOpenChange(false)
      } else {
```

Tambahkan `const rotateMut = useRotateCredential()` di tiap dialog.

`setGenerated(secret)` menampilkan secret yang barusan diketik user — server TIDAK pernah mengirimkannya kembali, jadi nilainya ini datang dari form. Ini hanya berlaku saat EDIT: pada create, secret sudah ditampilkan lewat `generated_credential` dari server.

- [ ] **Step 3: Perbarui label kolom secret di `shared.tsx`**

Ganti teks label:

```tsx
          <Label htmlFor="g-secret">
            {isEdit
              ? "Kredensial baru (kosongkan bila tak diubah)"
              : credentialSecretLabel}
          </Label>
```

dan placeholder:

```tsx
            placeholder={
              isEdit
                ? "Kosongkan bila tidak ingin mengganti"
                : "Kosongkan untuk generate otomatis"
            }
```

- [ ] **Step 4: Type-check and build**

Run: `cd frontend && npx tsc -b && npm run build`
Expected: sukses.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/gateways/dialogs/
git commit -m "feat(gateway): update koneksi user ganti metadata dan secret sekaligus"
```

---

### Task 6: `GatewayImportDialog` — import massal admin (preview lalu commit)

**Files:**
- Create: `frontend/src/pages/admin/GatewayImportDialog.tsx`
- Modify: `frontend/src/pages/admin/AdminGatewayPage.tsx` — tombol "Import Gateway"

**Interfaces:**
- Consumes: Task 1 (`usePreviewGatewayImport`, `useCommitGatewayImport`, `BulkImportRow`).
- Produces: `export function GatewayImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): JSX.Element`

- [ ] **Step 1: Implement the dialog**

Buat `frontend/src/pages/admin/GatewayImportDialog.tsx`:

```tsx
/**
 * @pages/admin/GatewayImportDialog
 *
 * Import gateway massal untuk admin. Dua tahap:
 *   1. Upload file → preview (validasi per baris, TIDAK menulis apa pun).
 *   2. Commit baris yang lolos → gateway dibuat.
 *
 * Kepemilikan tiap baris ditentukan dari kolom `owner` di file:
 *   - kosong → gateway milik admin yang meng-import (bisa di-share).
 *   - username yang ADA → gateway murni milik user itu.
 *   - username yang TIDAK ADA → fallback ke admin + warning.
 *
 * File import boleh memuat secret. Isi file tidak pernah disimpan di
 * state setelah dialog ditutup.
 */

import { useState } from "react"
import { AxiosError } from "axios"
import { Loader2, TriangleAlert, Upload } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  useCommitGatewayImport,
  usePreviewGatewayImport,
  type BulkImportRow,
} from "@/api/hooks"

interface GatewayImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function GatewayImportDialog({ open, onOpenChange }: GatewayImportDialogProps) {
  const previewMut = usePreviewGatewayImport()
  const commitMut = useCommitGatewayImport()

  const [rows, setRows] = useState<BulkImportRow[] | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{
    created: number
    failed: number
    notes: string[]
  } | null>(null)

  async function handleFile(file: File) {
    setError(null)
    setResult(null)
    setFileName(file.name)
    try {
      const preview = await previewMut.mutateAsync(file)
      setRows(preview.rows)
      setWarnings(preview.warnings)
    } catch (err) {
      setRows(null)
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setError(body?.detail ?? "Gagal membaca file.")
      } else {
        setError("Gagal membaca file.")
      }
    }
  }

  async function handleCommit() {
    if (!rows) return
    setError(null)
    try {
      const res = await commitMut.mutateAsync(
        rows.filter((r) => r.errors.length === 0),
      )
      setResult({
        created: res.summary.created,
        failed: res.summary.failed,
        notes: res.failed.map(
          (f) => `Baris ${f.row_number} (${f.sheet}): ${f.errors.join("; ")}`,
        ),
      })
      setRows(null)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setError(body?.detail ?? "Gagal menyimpan import.")
      } else {
        setError("Gagal menyimpan import.")
      }
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setRows(null)
      setFileName(null)
      setWarnings([])
      setError(null)
      setResult(null)
    }
    onOpenChange(next)
  }

  const validCount = rows?.filter((r) => r.errors.length === 0).length ?? 0
  const invalidCount = rows?.filter((r) => r.errors.length > 0).length ?? 0

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import Gateway Massal</DialogTitle>
          <DialogDescription>
            Unggah file .json, .csv, atau .xlsx (multi-tab). File diperiksa
            dulu dan ditampilkan per baris — belum ada yang tersimpan sampai
            Anda menekan Simpan.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted">
              <Upload className="size-3.5" />
              {previewMut.isPending ? "Membaca file..." : "Pilih File"}
              <input
                type="file"
                accept=".json,.csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleFile(file)
                  e.target.value = ""
                }}
              />
            </label>
            {fileName && (
              <span className="font-mono text-xs text-muted-foreground">
                {fileName}
              </span>
            )}
          </div>

          <p className="rounded-md border border-border/70 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
            Kolom <code className="font-mono">owner</code> menentukan pemilik:
            kosong → milik admin; berisi username yang ada → milik user itu;
            username yang tidak dikenal → milik admin + peringatan.
          </p>

          {warnings.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <p className="mb-1 font-medium">{warnings.length} peringatan</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {warnings.slice(0, 5).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {rows && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline">{rows.length} baris</Badge>
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                >
                  {validCount} valid
                </Badge>
                <Badge
                  variant="outline"
                  className="border-red-500/40 text-red-700 dark:text-red-300"
                >
                  {invalidCount} bermasalah
                </Badge>
              </div>

              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-2 py-1.5 font-semibold">Sheet</th>
                      <th className="px-2 py-1.5 font-semibold">Baris</th>
                      <th className="px-2 py-1.5 font-semibold">Nama</th>
                      <th className="px-2 py-1.5 font-semibold">Tipe</th>
                      <th className="px-2 py-1.5 font-semibold">Host</th>
                      <th className="px-2 py-1.5 font-semibold">Pemilik</th>
                      <th className="px-2 py-1.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 200).map((r) => (
                      <tr key={`${r.sheet}-${r.row_number}`} className="border-b last:border-b-0">
                        <td className="px-2 py-1.5">{r.sheet}</td>
                        <td className="px-2 py-1.5 font-mono">{r.row_number}</td>
                        <td className="px-2 py-1.5 font-mono">{String(r.values.name ?? "")}</td>
                        <td className="px-2 py-1.5">{String(r.values.gateway_type ?? "-")}</td>
                        <td className="px-2 py-1.5 font-mono">{String(r.values.host ?? "")}</td>
                        <td className="px-2 py-1.5 font-mono">
                          {r.owner_username ?? "admin"}
                        </td>
                        <td className="px-2 py-1.5">
                          {r.errors.length > 0 ? (
                            <span className="text-red-600 dark:text-red-400">
                              {r.errors.join("; ")}
                            </span>
                          ) : r.warnings.length > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {r.warnings.join("; ")}
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length > 200 && (
                <p className="text-[11px] text-muted-foreground">
                  Menampilkan 200 baris pertama dari {rows.length}.
                </p>
              )}
            </div>
          )}

          {result && (
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
              <p className="font-medium">
                {result.created} gateway dibuat, {result.failed} gagal.
              </p>
              {result.notes.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                  {result.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            Tutup
          </Button>
          <Button
            onClick={handleCommit}
            disabled={!rows || validCount === 0 || commitMut.isPending}
          >
            {commitMut.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin" />
                Menyimpan...
              </span>
            ) : (
              `Simpan ${validCount} Gateway`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
```

Tambahkan `BulkImportRow` ke import type di `hooks.ts` — hook module harus meng-export tipe itu:

```ts
export type { BulkImportRow } from "@/api/endpoints/gateway.service"
```

- [ ] **Step 2: Tambahkan tombol di `AdminGatewayPage`**

Di `AdminGatewayPage.tsx`, tambahkan state + tombol:

```tsx
  const [importOpen, setImportOpen] = useState(false)
```

Tambahkan ke `PageHeader` (prop `actions`):

```tsx
        actions={
          <Button onClick={() => setImportOpen(true)} className="gap-1.5">
            <Upload className="size-3.5" />
            Import Gateway
          </Button>
        }
```

Dan render dialog di akhir:

```tsx
      <GatewayImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
      />
```

Import `GatewayImportDialog` dari `@/pages/admin/GatewayImportDialog` dan `Upload` dari lucide-react.

- [ ] **Step 3: Type-check and build**

Run: `cd frontend && npx tsc -b && npm run build`
Expected: sukses.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/admin/GatewayImportDialog.tsx frontend/src/pages/admin/AdminGatewayPage.tsx frontend/src/api/hooks.ts
git commit -m "feat(gateway): dialog import massal dengan preview per baris"
```

---

### Task 7: Export gateway (admin metadata saja, owner boleh sertakan secret)

**Files:**
- Create: `frontend/src/pages/gateways/GatewayExportMenu.tsx`
- Modify: `frontend/src/pages/admin/AdminGatewayPage.tsx`
- Modify: `frontend/src/pages/gateways/GatewayTypePage.tsx`

**Interfaces:**
- Consumes: Task 1 (`gatewayService.exportGateways`, `exportMyGateways`).
- Produces: `export function GatewayExportMenu({ scope, gatewayType }: { scope: "admin" | "mine"; gatewayType?: GatewayType }): JSX.Element`

- [ ] **Step 1: Implement the menu**

Buat `frontend/src/pages/gateways/GatewayExportMenu.tsx`:

```tsx
/**
 * @pages/gateways/GatewayExportMenu
 *
 * Tombol export daftar gateway.
 *
 *   - scope "admin" → metadata saja. Backend TIDAK punya jalur admin untuk
 *     membaca secret gateway orang lain, jadi file export admin tidak
 *     pernah memuat secret.
 *   - scope "mine"  → gateway milik sendiri; boleh sertakan secret.
 *
 * Berkas export owner bersifat sensitif — ada konfirmasi dulu.
 */

import { useState } from "react"
import { AxiosError } from "axios"
import { Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { gatewayService, type GatewayType } from "@/api/endpoints/gateway.service"

interface GatewayExportMenuProps {
  scope: "admin" | "mine"
  gatewayType?: GatewayType
}

export function GatewayExportMenu({ scope, gatewayType }: GatewayExportMenuProps) {
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [includeSecret, setIncludeSecret] = useState(false)

  async function download(format: "json" | "csv" | "xlsx") {
    setPending(format)
    setError(null)
    const withSecret = scope === "mine" && includeSecret
    if (withSecret) {
      const ok = window.confirm(
        "Berkas export akan memuat secret gateway Anda dalam bentuk teks biasa. Simpan di tempat aman. Lanjutkan?",
      )
      if (!ok) {
        setPending(null)
        return
      }
    }
    try {
      const result =
        scope === "admin"
          ? await gatewayService.exportGateways({ format, type: gatewayType })
          : await gatewayService.exportMyGateways({
              format,
              type: gatewayType,
              include_secret: withSecret,
            })
      const url = URL.createObjectURL(result.blob)
      const link = document.createElement("a")
      link.href = url
      link.download = result.filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setError(body?.detail ?? "Gagal export gateway.")
      } else {
        setError("Gagal export gateway.")
      }
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {scope === "mine" && (
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={includeSecret}
            onChange={(e) => setIncludeSecret(e.target.checked)}
          />
          Sertakan secret
        </label>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={() => void download("xlsx")}
        disabled={pending !== null}
        className="gap-1.5"
      >
        {pending === "xlsx" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Download className="size-3.5" />
        )}
        Excel
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void download("csv")}
        disabled={pending !== null}
        className="gap-1.5"
      >
        CSV
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void download("json")}
        disabled={pending !== null}
        className="gap-1.5"
      >
        JSON
      </Button>
      {error && (
        <span className="text-[11px] text-red-600 dark:text-red-400">{error}</span>
      )}
    </div>
  )
}
```

CATATAN: checkbox "Sertakan secret" hanya untuk scope "mine". Scope "admin" TIDAK pernah punya opsi secret — backend admin export tidak punya jalur membaca secret gateway orang lain sama sekali.

- [ ] **Step 2: Pasang di halaman admin**

Di `AdminGatewayPage.tsx`, di dalam `PageHeader` `actions`, tambahkan:

```tsx
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <GatewayExportMenu scope="admin" gatewayType={gatewayType} />
            <Button onClick={() => setImportOpen(true)} className="gap-1.5">
              <Upload className="size-3.5" />
              Import Gateway
            </Button>
          </div>
        }
```

- [ ] **Step 3: Pasang di halaman user**

Di `GatewayTypePage.tsx`, di dalam `PageHeader` `actions`, ubah jadi:

```tsx
        actions={
          scope === "mine" ? (
            <div className="flex flex-wrap items-center gap-2">
              <GatewayExportMenu scope="mine" gatewayType={gatewayType} />
              <Button onClick={() => openForm(null)} className="gap-1.5">
                <Plus className="size-3.5" />
                Tambah Gateway
              </Button>
            </div>
          ) : undefined
        }
```

- [ ] **Step 4: Type-check and build**

Run: `cd frontend && npx tsc -b && npm run build`
Expected: sukses.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/gateways/GatewayExportMenu.tsx frontend/src/pages/admin/AdminGatewayPage.tsx frontend/src/pages/gateways/GatewayTypePage.tsx
git commit -m "feat(gateway): export gateway untuk admin dan owner"
```

---

## Deploy

Frontend build statis — rebuild image:

```bash
docker compose build frontend && docker compose up -d frontend
```

Backend tidak perlu rebuild untuk plan ini (semua perubahan backend sudah ada di Plan 1 & 2). Kalau Plan 2 belum dideploy, deploy backend juga:

```bash
docker compose build backend && docker compose up -d backend
```

## Verifikasi Manual

1. Halaman gateway saya → klik "Kredensial" → "Reset Kredensial" → mode "Teks sendiri", isi secret ≥ 8 karakter → "Reset Sekarang" → secret baru tampil, secret lama tidak berlaku.
2. Mode "Secret acak" → secret acak baru tampil.
3. Edit gateway (dialog per tipe) → isi kredensial baru → Simpan → secret berubah, `credential_version` naik, sesi lama invalid.
4. Edit gateway tanpa mengisi secret → kredensial lama TIDAK berubah.
5. Edit gateway tipe DB → `meta` (engine/database) tetap ada setelah disimpan.
6. Halaman admin → "Reset Kredensial" → mode "Teks sendiri" → muncul peringatan bahwa admin menjadi pihak yang tahu secret; secret tampil di notifikasi.
7. Admin → "Import Gateway" → upload CSV 3 baris (1 valid, 1 port salah, 1 tanpa name) → preview: 3 baris, 1 valid, 2 bermasalah; kolom "Status" menampilkan alasannya; "Simpan 1 Gateway" disabled kalau 0 valid.
8. Preview → "Simpan" → 1 gateway dibuat; notifikasi "1 gateway dibuat, 0 gagal".
9. Upload CSV dengan kolom `owner` = username yang ADA → baris itu milik user tersebut.
10. Upload CSV dengan kolom `owner` = username TIDAK ADA → warning muncul di preview, gateway tetap dibuat milik admin.
11. Upload file > 5 MB → error "Ukuran file melebihi batas 5 MB", tidak spinner selamanya.
12. Upload file .txt → error format tidak didukung.
13. Admin → tombol "Excel" → file terunduh dengan sheet per tipe; TIDAK ada kolom secret, dan TIDAK ada checkbox "Sertakan secret" di halaman admin.
14. User → centang "Sertakan secret" → tombol "JSON" → konfirmasi muncul, file memuat kolom secret.
15. Admin → reset kredensial gateway orang lain → cek di halaman owner: secret yang ditampilkan owner = secret yang admin tentukan.
16. Admin → centang 3 baris di tabel → toolbar "3 dipilih" → "Reset Kredensial" → "Acak" → laporan "3 berhasil, 0 gagal"; secret ketiga gateway sama.
17. Bulk reset mode "Teks sendiri" → secret yang sama dipakai semua gateway terpilih.
18. Bulk reset dengan 1 gateway yang gagal (mis. dihapus baris lain) → laporan "0 berhasil, 1 gagal" menyebut nama gateway + alasannya.
19. Semua plan: `npx tsc -b` exit 0 dan `npm run build` sukses.
