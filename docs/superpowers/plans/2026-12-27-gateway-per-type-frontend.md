# Plan 3 — Frontend: Halaman & Dialog Gateway Per Tipe

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tiap tipe gateway punya halaman dan dialog sendiri dengan field yang relevan saja — tidak lagi satu form generik untuk 7 tipe; chip navigasi cepat di dalam halaman dihapus dan andalkan sidebar.

**Architecture:** `GatewayTypePage.tsx` jadi komponen daftar yang dipakai bersama oleh 7 halaman per tipe + `SharedGatewayPage`. Tiap tipe punya file dialog sendiri yang merakit field khas tipe tersebut di atas `dialogs/shared.tsx` (shell form: nama, host, port, deskripsi, jenis kredensial, secret, URI) plus field khas yang disimpan ke `meta`.

**Tech Stack:** React 19, TypeScript, Vite 8, TanStack Query v5, shadcn/ui (Base UI), lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-27-gateway-per-type-pages-design.md` — bagian "Struktur file", "Routing", "Matriks field per tipe", "Dialog per tipe".

**Depends on:** Plan 1 (backend kredensial), Plan 2 (backend import/export). Plan 3 hanya menyentuh frontend + satu test parity di backend.

## Global Constraints

- **TIDAK ada test runner frontend** (tidak ada vitest/jest di repo). Verifikasi FE = `npx tsc -b` (harus exit 0) + `npm run build` (harus sukses) + cek manual di browser. Jangan menambah dependency test baru.
- Satu-satunya test yang boleh ditulis di plan ini adalah test **parity backend↔frontend** (backend pytest membaca file TS frontend) — sudah punya runner.
- Field khas per tipe disimpan di `meta` (JSONB). Tidak ada kolom DB baru.
- Tipe gateway selalu terkunci saat edit — user tidak bisa mengubah `gateway_type` lewat UI.
- Dialog create menampilkan secret hasil generate SEKALI (mirip perilaku sekarang).
- Secret plaintext TIDAK pernah disimpan di state yang bertahan, localStorage, atau query cache TanStack.
- Tidak ada migrasi database, tidak ada kolom baru.
- Copywriting Bahasa Indonesia.

## Review Focus

- **Field khas tipe yang tertinggal saat edit** — user membuat gateway tipe DB dengan `engine: postgres`; edit form harus pre-fill `meta.engine` dari gateway, bukan blank. Kalau pre-fill hilang, user diam-diam menghapus `meta` tiap kali edit disimpan.
- **Dialog tipe yang salah dipakai** — dialog SSH muncul di halaman Tunnel karena pemetaan tipe salah; setiap route harus pakai dialog yang sesuai tipenya, tidak ada dialog generik yang tersisa.
- **Route `/gateways/shared` tertangkap `/gateways/:type`** — `shared` bukan tipe gateway; kalau route dynamic di-deklarasikan sebelum static, `shared` akan dirender sebagai tipe dan gagal diam-diam.
- **Secret yang bocor ke URL** — export dengan `include_secret=true` jangan pernah menaruh secret di query string yang masuk history browser; pakai header atau POST body.
- **Session storage dari form** — dialog edit tidak boleh menyalin secret lama ke field input; pre-fill hanya metadata.

---

### Task 1: `gateway-type-fields.ts` — definisi field khas per tipe (sumber kebenaran FE)

**Files:**
- Create: `frontend/src/pages/gateways/gateway-type-fields.ts`
- Create: `backend/tests/test_gateway_type_fields_parity.py`

**Interfaces:**
- Consumes: `GatewayType`, `CredentialType` dari `frontend/src/api/endpoints/gateway.service`.
- Produces:
  - `export interface TypeFieldDef { key: string; label: string; placeholder?: string; kind: "text" | "select"; options?: { value: string; label: string }[]; help?: string }`
  - `export const GATEWAY_TYPE_FIELDS: Record<GatewayType, TypeFieldDef[]>`
  - `export const GATEWAY_TYPE_CREDENTIAL_TYPES: Record<GatewayType, CredentialType[]>`
  - `export const GATEWAY_TYPE_HINTS: Record<GatewayType, string>` — kalimat petunjuk singkat per tipe untuk header dialog.
  - `export function metaValue(gateway: Gateway, key: string): string` — baca `meta[key]` sebagai string, `""` kalau null/ bukan string.
  - `export function metaFromFields(values: Record<string, string>): Record<string, unknown> | null` — ubah isian form jadi objek `meta`; `null` kalau semua kosong.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_type_fields_parity.py`:

```python
"""Parity definisi field khas per tipe: backend (type_fields.py) vs frontend (TS).

Frontend tidak punya test runner, jadi parity dicek dari pytest backend:
file TS frontend dibaca sebagai teks dan dibandingkan dengan definisi Python.
"""
import re
from pathlib import Path

import pytest

from app.modules.gateways.type_fields import (
    TYPE_CREDENTIAL_TYPES,
    TYPE_META_FIELDS,
)

FRONTEND_FILE = (
    Path(__file__).resolve().parents[2]
    / "frontend"
    / "src"
    / "pages"
    / "gateways"
    / "gateway-type-fields.ts"
)


def _read_frontend() -> str:
    assert FRONTEND_FILE.exists(), f"File frontend tidak ditemukan: {FRONTEND_FILE}"
    return FRONTEND_FILE.read_text(encoding="utf-8")


def _meta_keys_from_ts(source: str, gateway_type: str) -> tuple[str, ...]:
    """Ambil daftar key meta untuk satu tipe dari blok GATEWAY_TYPE_FIELDS."""
    match = re.search(
        rf'\b{gateway_type}:\s*\[(.*?)\],',
        source,
        re.DOTALL,
    )
    assert match, f"Blok '{gateway_type}' tidak ditemukan di file frontend"
    body = match.group(1)
    return tuple(re.findall(r'key:\s*"([^"]+)"', body))


def _credential_types_from_ts(source: str, gateway_type: str) -> tuple[str, ...]:
    match = re.search(
        rf'\b{gateway_type}:\s*\[([^\]]*)\],',
        source.split("GATEWAY_TYPE_CREDENTIAL_TYPES", 1)[-1],
    )
    assert match, f"Blok credential '{gateway_type}' tidak ditemukan"
    return tuple(re.findall(r'"([^"]+)"', match.group(1)))


def test_frontend_file_exists():
    assert FRONTEND_FILE.exists()


@pytest.mark.parametrize("gateway_type", sorted(TYPE_META_FIELDS))
def test_meta_fields_match_frontend(gateway_type):
    source = _read_frontend()
    assert _meta_keys_from_ts(source, gateway_type) == TYPE_META_FIELDS[gateway_type]


@pytest.mark.parametrize("gateway_type", sorted(TYPE_CREDENTIAL_TYPES))
def test_credential_types_match_frontend(gateway_type):
    source = _read_frontend()
    assert (
        _credential_types_from_ts(source, gateway_type)
        == TYPE_CREDENTIAL_TYPES[gateway_type]
    )


def test_frontend_covers_every_type():
    source = _read_frontend()
    for gateway_type in TYPE_META_FIELDS:
        assert f"{gateway_type}: [" in source
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_type_fields_parity.py -v`
Expected: FAIL — `assert False, "File frontend tidak ditemukan: .../gateway-type-fields.ts"`.

- [ ] **Step 3: Implement**

Buat `frontend/src/pages/gateways/gateway-type-fields.ts`:

```ts
/**
 * @pages/gateways/gateway-type-fields
 *
 * Definisi field khas per tipe gateway. Cermin dari
 * `backend/app/modules/gateways/type_fields.py` — parity-nya dijaga oleh
 * `backend/tests/test_gateway_type_fields_parity.py`.
 *
 * Semua nilai field khas disimpan di kolom `meta` (JSONB), bukan kolom
 * terpisah, jadi menambah tipe baru tidak butuh migrasi database.
 */

import type {
  CredentialType,
  Gateway,
  GatewayType,
} from "@/api/endpoints/gateway.service"

export interface TypeFieldDef {
  /** Kunci di dalam `meta`. */
  key: string
  label: string
  placeholder?: string
  kind: "text" | "select"
  options?: { value: string; label: string }[]
  help?: string
}

export const GATEWAY_TYPE_FIELDS: Record<GatewayType, TypeFieldDef[]> = {
  ssh: [
    {
      key: "fingerprint",
      label: "Host Key Fingerprint",
      placeholder: "SHA256:abcdefghijklmnop",
      kind: "text",
      help: "Opsional. Cocokkan dengan fingerprint server untuk mendeteksi man-in-the-middle.",
    },
  ],
  rdp: [
    {
      key: "domain",
      label: "Domain Windows",
      placeholder: "LAB",
      kind: "text",
      help: "Opsional. Untuk mesin yang Joined Domain.",
    },
  ],
  db: [
    {
      key: "engine",
      label: "Engine Database",
      kind: "select",
      options: [
        { value: "postgres", label: "PostgreSQL" },
        { value: "mysql", label: "MySQL / MariaDB" },
        { value: "mssql", label: "SQL Server" },
      ],
    },
    {
      key: "database",
      label: "Nama Database",
      placeholder: "app_praktikum",
      kind: "text",
    },
    {
      key: "ssl_mode",
      label: "Mode SSL",
      kind: "select",
      options: [
        { value: "disable", label: "disable" },
        { value: "require", label: "require" },
        { value: "verify-ca", label: "verify-ca" },
        { value: "verify-full", label: "verify-full" },
      ],
    },
  ],
  compute: [
    {
      key: "editor",
      label: "Editor",
      kind: "select",
      options: [
        { value: "jupyter", label: "Jupyter Notebook" },
        { value: "webide", label: "Web IDE" },
        { value: "code-server", label: "code-server" },
      ],
    },
    {
      key: "path",
      label: "Path Workdir",
      placeholder: "/home/lab/ws",
      kind: "text",
    },
  ],
  containers: [
    {
      key: "registry",
      label: "Registry",
      placeholder: "registry.lab.internal",
      kind: "text",
    },
    {
      key: "namespace",
      label: "Namespace",
      placeholder: "default",
      kind: "text",
    },
  ],
  storage: [
    {
      key: "bucket",
      label: "Bucket",
      placeholder: "modul-praktikum",
      kind: "text",
    },
    {
      key: "region",
      label: "Region",
      placeholder: "id-jkt-1",
      kind: "text",
    },
    {
      key: "access_key_id",
      label: "Access Key ID",
      placeholder: "AKIA...",
      kind: "text",
      help: "Disimpan di meta, bukan sebagai secret.",
    },
  ],
  tunnel: [
    {
      key: "target",
      label: "URL Target",
      placeholder: "https://app-praktikum.lab.internal",
      kind: "text",
      help: "Alamat tujuan yang diteruskan tunnel ini.",
    },
  ],
}

export const GATEWAY_TYPE_CREDENTIAL_TYPES: Record<GatewayType, CredentialType[]> = {
  ssh: ["password", "private_key"],
  rdp: ["password"],
  db: ["password"],
  compute: ["token"],
  containers: ["token", "none"],
  storage: ["token", "none"],
  tunnel: ["token", "none"],
}

export const GATEWAY_TYPE_HINTS: Record<GatewayType, string> = {
  ssh: "Koneksi shell jarak jauh ke server Linux. Password atau private key.",
  rdp: "Koneksi desktop remote ke mesin Windows atau VNC.",
  db: "Koneksi langsung ke database SQL di server.",
  compute: "Jupyter Notebook atau Web IDE yang dijalankan di komputasi lab.",
  containers: "Akses log dan shell ke container pada klaster.",
  storage: "Akses object storage untuk bucket modul dan berkas praktikum.",
  tunnel: "Tunnel webhook yang meneruskan trafik ke layanan internal.",
}

/** Baca satu nilai dari `meta` sebagai string. `""` kalau tidak ada. */
export function metaValue(gateway: Gateway, key: string): string {
  const raw = gateway.meta?.[key]
  return typeof raw === "string" ? raw : ""
}

/** Ubah isian field khas form → objek `meta`. `null` kalau semuanya kosong. */
export function metaFromFields(
  values: Record<string, string>,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values)) {
    const trimmed = value.trim()
    if (trimmed) out[key] = trimmed
  }
  return Object.keys(out).length > 0 ? out : null
}
```

PENTING: format file harus PERSIS seperti di atas — `ssh: [` … `],` dengan `key: "…"` — karena test parity mem-parsing teks dengan regex.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_type_fields_parity.py -v`
Expected: PASS — 16 passed (1 + 7 + 7 + 1).

- [ ] **Step 5: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/gateways/gateway-type-fields.ts backend/tests/test_gateway_type_fields_parity.py
git commit -m "feat(gateway): definisi field khas per tipe di frontend dengan parity test"
```

---

### Task 2: `dialogs/shared.tsx` — shell form bersama

**Files:**
- Create: `frontend/src/pages/gateways/dialogs/shared.tsx`

**Interfaces:**
- Consumes: Task 1 (`TypeFieldDef`, `GATEWAY_TYPE_FIELDS`, `metaFromFields`).
- Produces:
  - `export interface GatewayFormValues { name: string; description: string; host: string; port: string; login_username: string; credential_type: CredentialType; credential_secret: string; connection_uri: string; meta: Record<string, string>; }`
  - `export interface GatewayFormShellProps { type: GatewayType; editing: Gateway | null; values: GatewayFormValues; onChange: (patch: Partial<GatewayFormValues>) => void; typeFields: TypeFieldDef[]; credentialSecretLabel?: string; onSubmit: (e: React.FormEvent) => void; pending: boolean; error: string | null; children?: React.ReactNode }`
  - `export function GatewayFormShell(props: GatewayFormShellProps): JSX.Element` — merender field umum + `typeFields` + `children`.
  - `export function initialFormValues(editing: Gateway | null, type: GatewayType): GatewayFormValues` — state awal create/edit (pre-fill `meta` dari `editing`, TIDAK pre-fill secret).
  - `export function toCreatePayload(values: GatewayFormValues, type: GatewayType): GatewayCreatePayload`
  - `export function toUpdatePayload(values: GatewayFormValues): GatewayUpdatePayload`

- [ ] **Step 1: Write the failing test**

Frontend tidak punya test runner — verifikasi task ini lewat type-check. Tidak ada file test.

- [ ] **Step 2: Implement**

Buat `frontend/src/pages/gateways/dialogs/shared.tsx`:

```tsx
/**
 * @pages/gateways/dialogs/shared
 *
 * Shell form yang dipakai semua dialog gateway per tipe. Berisi field
 * yang berlaku untuk SEMUA tipe (nama, endpoint, kredensial, URI), lalu
 * field khas tipe dirender dari `typeFields`.
 *
 * Secret TIDAK pernah di-pre-fill saat edit — kolom secret selalu kosong
 * supaya secret lama tidak tersalin ke DOM.
 */

import type { FormEvent, ReactNode } from "react"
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
  CREDENTIAL_TYPE_LABELS,
  type CredentialType,
  type Gateway,
  type GatewayCreatePayload,
  type GatewayType,
  type GatewayUpdatePayload,
} from "@/api/endpoints/gateway.service"
import {
  GATEWAY_TYPE_CREDENTIAL_TYPES,
  metaValue,
  type TypeFieldDef,
} from "../gateway-type-fields"

export interface GatewayFormValues {
  name: string
  description: string
  host: string
  port: string
  login_username: string
  credential_type: CredentialType
  credential_secret: string
  connection_uri: string
  /** Isian field khas tipe, key = `TypeFieldDef.key`. */
  meta: Record<string, string>
}

export interface GatewayFormShellProps {
  type: GatewayType
  editing: Gateway | null
  values: GatewayFormValues
  onChange: (patch: Partial<GatewayFormValues>) => void
  typeFields: TypeFieldDef[]
  credentialSecretLabel?: string
  onSubmit: (e: FormEvent) => void
  pending: boolean
  error: string | null
  children?: ReactNode
}

export function initialFormValues(
  editing: Gateway | null,
  type: GatewayType,
): GatewayFormValues {
  const meta: Record<string, string> = {}
  for (const field of GATEWAY_TYPE_FIELDS[type]) {
    meta[field.key] = editing ? metaValue(editing, field.key) : ""
  }
  return {
    name: editing?.name ?? "",
    description: editing?.description ?? "",
    host: editing?.host ?? "",
    port: editing?.port ? String(editing.port) : "",
    login_username: editing?.login_username ?? "",
    credential_type:
      editing?.credential_type ??
      GATEWAY_TYPE_CREDENTIAL_TYPES[type][0] ??
      "password",
    credential_secret: "",
    connection_uri: editing?.connection_uri ?? "",
    meta,
  }
}

export function toCreatePayload(
  values: GatewayFormValues,
  type: GatewayType,
): GatewayCreatePayload {
  const port = values.port.trim() ? Number(values.port.trim()) : null
  return {
    name: values.name.trim(),
    gateway_type: type,
    description: values.description.trim() || null,
    host: values.host.trim(),
    port: port !== null && Number.isNaN(port) ? null : port,
    login_username: values.login_username.trim() || null,
    credential_type: values.credential_type,
    credential_secret: values.credential_secret.trim() || null,
    connection_uri: values.connection_uri.trim() || null,
    meta: buildMeta(values),
  }
}

export function toUpdatePayload(values: GatewayFormValues): GatewayUpdatePayload {
  const port = values.port.trim() ? Number(values.port.trim()) : null
  return {
    name: values.name.trim(),
    description: values.description.trim() || null,
    host: values.host.trim(),
    port: port !== null && Number.isNaN(port) ? null : port,
    login_username: values.login_username.trim() || null,
    credential_type: values.credential_type,
    connection_uri: values.connection_uri.trim() || null,
    meta: buildMeta(values),
  }
}

function buildMeta(values: GatewayFormValues): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values.meta)) {
    const trimmed = value.trim()
    if (trimmed) out[key] = trimmed
  }
  return Object.keys(out).length > 0 ? out : null
}

export function GatewayFormShell({
  type,
  editing,
  values,
  onChange,
  typeFields,
  credentialSecretLabel = "Kredensial",
  onSubmit,
  onCancel,
  pending,
  error,
  children,
}: GatewayFormShellProps) {
  const isEdit = Boolean(editing?.id)
  const allowedCredentials = GATEWAY_TYPE_CREDENTIAL_TYPES[type]

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="g-name">Nama Koneksi</Label>
        <Input
          id="g-name"
          value={values.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="lab-linux-01.internal"
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="g-host">Host / Endpoint</Label>
          <Input
            id="g-host"
            value={values.host}
            onChange={(e) => onChange({ host: e.target.value })}
            placeholder="10.24.10.11"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="g-port">Port (opsional)</Label>
          <Input
            id="g-port"
            inputMode="numeric"
            value={values.port}
            onChange={(e) => onChange({ port: e.target.value })}
            placeholder="22"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="g-desc">Deskripsi</Label>
        <Input
          id="g-desc"
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Server Praktikum Administrasi Sistem"
        />
      </div>

      {/* Field khas tipe — daftar per tipe, bukan form generik. */}
      {typeFields.length > 0 && (
        <div className="space-y-4 rounded-lg border border-dashed border-border/70 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Pengaturan khusus {type.toUpperCase()}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {typeFields.map((field) => (
              <div key={field.key} className="space-y-2">
                <Label htmlFor={`g-meta-${field.key}`}>{field.label}</Label>
                {field.kind === "select" ? (
                  <select
                    id={`g-meta-${field.key}`}
                    value={values.meta[field.key] ?? ""}
                    onChange={(e) =>
                      onChange({
                        meta: { ...values.meta, [field.key]: e.target.value },
                      })
                    }
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
                  >
                    <option value="">— tidak diisi —</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={`g-meta-${field.key}`}
                    value={values.meta[field.key] ?? ""}
                    onChange={(e) =>
                      onChange({
                        meta: { ...values.meta, [field.key]: e.target.value },
                      })
                    }
                    placeholder={field.placeholder}
                  />
                )}
                {field.help && (
                  <p className="text-[11px] text-muted-foreground">{field.help}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="g-user">Username Login di Target</Label>
        <Input
          id="g-user"
          value={values.login_username}
          onChange={(e) => onChange({ login_username: e.target.value })}
          placeholder="aziz"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="g-credtype">Jenis Kredensial</Label>
          <select
            id="g-credtype"
            value={values.credential_type}
            onChange={(e) =>
              onChange({ credential_type: e.target.value as CredentialType })
            }
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
          >
            {allowedCredentials.map((c) => (
              <option key={c} value={c}>
                {CREDENTIAL_TYPE_LABELS[c]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="g-secret">
            {isEdit ? "Kredensial baru (kosongkan bila tak diubah)" : credentialSecretLabel}
          </Label>
          <Input
            id="g-secret"
            type="password"
            value={values.credential_secret}
            onChange={(e) => onChange({ credential_secret: e.target.value })}
            placeholder="Kosongkan untuk generate otomatis"
          />
        </div>
      </div>

      {children}

      <div className="space-y-2">
        <Label htmlFor="g-uri">URI Koneksi (opsional, tanpa secret)</Label>
        <Input
          id="g-uri"
          value={values.connection_uri}
          onChange={(e) => onChange({ connection_uri: e.target.value })}
          placeholder="postgresql://aziz@sql-gw.sinflab.my.id:15432/db"
        />
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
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
  )
}

export function GatewayDialogFrame({
  type,
  title,
  description,
  children,
}: {
  type: GatewayType
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
    </>
  )
}
```

- [ ] **Step 3: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0. (`gateway-type-fields.ts` sudah ada dari Task 1.)

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/gateways/dialogs/shared.tsx
git commit -m "feat(gateway): shell form bersama untuk dialog per tipe"
```

---

### Task 3: 7 dialog per tipe

**Files:**
- Create: `frontend/src/pages/gateways/dialogs/SshGatewayDialog.tsx`
- Create: `frontend/src/pages/gateways/dialogs/RdpGatewayDialog.tsx`
- Create: `frontend/src/pages/gateways/dialogs/DbGatewayDialog.tsx`
- Create: `frontend/src/pages/gateways/dialogs/ComputeGatewayDialog.tsx`
- Create: `frontend/src/pages/gateways/dialogs/ContainersGatewayDialog.tsx`
- Create: `frontend/src/pages/gateways/dialogs/StorageGatewayDialog.tsx`
- Create: `frontend/src/pages/gateways/dialogs/TunnelGatewayDialog.tsx`

**Interfaces:**
- Consumes: Task 2 (`GatewayFormShell`, `GatewayFormValues`, `initialFormValues`, `toCreatePayload`, `toUpdatePayload`).
- Produces (satu per tipe, semua signature sama):
  - `export function SshGatewayDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (open: boolean) => void; editing: Gateway | null }): JSX.Element`
  - `RdpGatewayDialog`, `DbGatewayDialog`, `ComputeGatewayDialog`, `ContainersGatewayDialog`, `StorageGatewayDialog`, `TunnelGatewayDialog` — signature identik.

  - Semua dialog memanggil `useCreateGateway()` dan `useUpdateGateway()`. Saat edit, `credential_secret` TIDAK ikut `toUpdatePayload` — penggantian secret saat edit ditangani Task 8 (lewati `update`, panggil `rotate`).

- [ ] **Step 1: Implement the shared dialog pattern**

Buat `frontend/src/pages/gateways/dialogs/SshGatewayDialog.tsx` sebagai pola yang dipakai 6 file lain:

```tsx
/**
 * @pages/gateways/dialogs/ssh
 *
 * Dialog gateway tipe SSH. Field khusus SSH (host key fingerprint)
 * disimpan di `meta`.
 */

import { useState, type FormEvent } from "react"
import { AxiosError } from "axios"
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog"
import { useCreateGateway, useUpdateGateway } from "@/api/hooks"
import type { Gateway } from "@/api/endpoints/gateway.service"
import { GATEWAY_TYPE_FIELDS, GATEWAY_TYPE_HINTS } from "../gateway-type-fields"
import {
  GatewayDialogFrame,
  GatewayFormShell,
  initialFormValues,
  toCreatePayload,
  toUpdatePayload,
} from "./shared"

export function SshGatewayDialog({
  open,
  onOpenChange,
  editing,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: Gateway | null
}) {
  const createMut = useCreateGateway()
  const updateMut = useUpdateGateway()
  const [values, setValues] = useState(() => initialFormValues(editing, "ssh"))
  const [error, setError] = useState<string | null>(null)
  const [generated, setGenerated] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!values.name.trim() || !values.host.trim()) {
      setError("Nama dan host gateway wajib diisi.")
      return
    }
    try {
      if (editing) {
        await updateMut.mutateAsync({
          id: editing.id,
          payload: toUpdatePayload(values),
        })
        onOpenChange(false)
      } else {
        const result = await createMut.mutateAsync(toCreatePayload(values, "ssh"))
        if (result.generated_credential) {
          setGenerated(result.generated_credential)
          return
        }
        onOpenChange(false)
      }
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string } | undefined
        setError(body?.detail ?? "Gagal menyimpan gateway.")
      } else {
        setError("Gagal menyimpan gateway.")
      }
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setValues(initialFormValues(editing, "ssh"))
          setError(null)
          setGenerated(null)
        }
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <GatewayDialogFrame
          type="ssh"
          title={editing ? "Edit Gateway SSH" : "Tambah Gateway SSH"}
          description={GATEWAY_TYPE_HINTS.ssh}
        >
          <GatewayFormShell
            type="ssh"
            editing={editing}
            values={values}
            onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
            typeFields={GATEWAY_TYPE_FIELDS.ssh}
            credentialSecretLabel="Password / Private Key"
            onSubmit={handleSubmit}
            onCancel={() => onOpenChange(false)}
            pending={createMut.isPending || updateMut.isPending}
            error={error}
          />
        </GatewayDialogFrame>
      </DialogContent>
    </Dialog>
  )
}
```

PENTING: setelah `setGenerated(...)` dialog menampilkan secret sekali. Untuk 6 dialog lain, sediakan blok "secret dibuat" yang sama: panel menampilkan `generated` + tombol copy + tombol "Saya sudah menyimpan" yang menutup dialog. Rapikan ke komponen bersama di Task 3 akhir (lihat catatan).

CATATAN PENTING soal re-render: `useState(() => initialFormValues(editing, "ssh"))` hanya menghitung nilai awal SEKALI. Karena `editing` bisa berubah (dialog dibuka untuk gateway berbeda tanpa unmount), reset di `onOpenChange` TIDAK CUKUP — `initialFormValues` harus dipanggil ulang ketika `editing` berubah. Tambahkan `useEffect` di tiap dialog:

```tsx
useEffect(() => {
  setValues(initialFormValues(editing, "ssh"))
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [editing?.id, open])
```

- [ ] **Step 2: Implement the remaining 6 dialogs**

Buat file `rdp.tsx`, `db.tsx`, `compute.tsx`, `containers.tsx`, `storage.tsx`, `tunnel.tsx` dengan pola identik, hanya berbeda pada:
- konstanta tipe (`"rdp"`, `"db"`, …)
- `GATEWAY_TYPE_FIELDS.<tipe>`
- `GATEWAY_TYPE_HINTS.<tipe>`
- `credentialSecretLabel`:
  - rdp → "Password"
  - db → "Password Database"
  - compute → "Token Jupyter"
  - containers → "Token Registry"
  - storage → "Token / Access Key"
  - tunnel → "Token Tunnel"
- `initialFormValues(editing, "<tipe>")`

- [ ] **Step 3: Extract the shared "secret created" panel**

Karena 7 dialog butuh panel "secret dibuat" yang sama, buat komponen bersama di `frontend/src/pages/gateways/dialogs/shared.tsx` (tambahkan di file itu):

```tsx
export function GeneratedSecretPanel({
  secret,
  onClose,
}: {
  secret: string
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // biarkan user salin manual
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
        <code className="flex-1 break-all font-mono text-xs">{secret}</code>
        <Button variant="outline" size="sm" onClick={handleCopy}>
          {copied ? "Tersalin" : "Copy"}
        </Button>
      </div>
      <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
        Simpan secret ini sekarang. Setelah dialog ditutup, secret hanya bisa
        diambil kembali lewat tombol "Kredensial".
      </p>
      <DialogFooter>
        <Button onClick={onClose}>Saya sudah menyimpan</Button>
      </DialogFooter>
    </div>
  )
}
```

Tambahkan import `useState` dan `TriangleAlert` di `shared.tsx`. Tiap dialog: kalau `generated` terisi → render `<GeneratedSecretPanel secret={generated} onClose={() => onOpenChange(false)} />` di dalam `DialogContent`, bukan form.

- [ ] **Step 4: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/gateways/dialogs/
git commit -m "feat(gateway): dialog terpisah per tipe gateway"
```

---

### Task 4: `GatewayTypePage.tsx` — komponen daftar yang dipakai bersama

**Files:**
- Create: `frontend/src/pages/gateways/GatewayTypePage.tsx`

**Interfaces:**
- Consumes: Task 1 (`GATEWAY_TYPE_HINTS`), Task 3 (dialog per tipe), `GatewayCard`, `GatewayShareDialog`, `GatewayCredentialDialog`, `ConfirmDialog`.
- Produces:
  - `export interface GatewayTypePageProps { scope: "mine" | "shared"; gatewayType?: GatewayType; renderDialog: (props: { open: boolean; onOpenChange: (open: boolean) => void; editing: Gateway | null }) => ReactNode; emptyHint?: string }`
  - `export function GatewayTypePage(props: GatewayTypePageProps): JSX.Element`

  Berisi: header, filter search, grid kartu, dialog create/edit (dirender lewat `renderDialog`), dialog share, dialog kredensial, konfirmasi hapus. **TANPA** chip navigasi cepat antar tipe (navigasi = sidebar).

- [ ] **Step 1: Implement**

Buat `frontend/src/pages/gateways/GatewayTypePage.tsx` dengan memindahkan logika yang sekarang ada di `GatewayListPage.tsx` (query, filter, kartu, dialog), lalu:

```tsx
/**
 * @pages/gateways/GatewayTypePage
 *
 * Komponen daftar gateway yang dipakai bersama oleh 7 halaman per tipe dan
 * halaman "Dibagikan dengan Saya".
 *
 * Navigasi antar tipe TIDAK ada di sini — sidebar yang jadi navigasi.
 * Dialog create/edit disuntikkan lewat `renderDialog` supaya tiap tipe
 * bisa memakai dialognya sendiri.
 */

import { useMemo, useState, type ReactNode } from "react"
import { AxiosError } from "axios"
import { Plus, Search, Terminal, TriangleAlert } from "lucide-react"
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
  type Gateway,
  type GatewayType,
} from "@/api/endpoints/gateway.service"
import { GatewayCard } from "./GatewayCard"
import { GatewayShareDialog } from "./GatewayShareDialog"
import { GatewayCredentialDialog } from "./GatewayCredentialDialog"
import { ConfirmDialog } from "@/pages/admin/components/ConfirmDialog"

export interface GatewayTypePageProps {
  scope: "mine" | "shared"
  gatewayType?: GatewayType
  renderDialog: (props: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: Gateway | null
  }) => ReactNode
  /** Judul halaman. Default: label tipe, atau "Dibagikan dengan Saya". */
  title?: string
  description?: string
}

export function GatewayTypePage({
  scope,
  gatewayType,
  renderDialog,
  title,
  description,
}: GatewayTypePageProps) {
  const appName = useAppName()
  const listQ = useGateways({ scope, type: gatewayType })
  const deleteMut = useDeleteGateway()
  const sessionMut = useCreateGatewaySession()

  const [search, setSearch] = useState("")
  const [formOpen, setFormOpen] = useState(false)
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

  const pageTitle =
    title ??
    (scope === "shared"
      ? "Dibagikan dengan Saya"
      : gatewayType
        ? GATEWAY_TYPE_LABELS[gatewayType]
        : "Remote Gateway")

  function openForm(gw: Gateway | null) {
    setEditing(gw)
    setFormOpen(true)
  }

  // ... handleOpenSession, handleDelete (pindahkan dari GatewayListPage)

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          ...(scope === "shared"
            ? [{ label: "Remote Gateway", href: "/gateways/ssh" }]
            : []),
          { label: pageTitle },
        ]}
        title={pageTitle}
        description={description}
        actions={
          scope === "mine" ? (
            <Button onClick={() => openForm(null)} className="gap-1.5">
              <Plus className="size-3.5" />
              Tambah Gateway
            </Button>
          ) : undefined
        }
      />

      {/* Filter */}
      <div className="flex items-center gap-2">
        {/* ... input search + counter, pindahkan dari GatewayListPage */}
      </div>

      {/* ... notice, error, loading, empty, grid GatewayCard */}

      {renderDialog({
        open: formOpen,
        onOpenChange: (open) => {
          setFormOpen(open)
          if (!open) setEditing(null)
        },
        editing,
      })}

      {/* ... GatewayShareDialog, GatewayCredentialDialog, ConfirmDialog */}
    </div>
  )
}
```

Salin persis blok `handleOpenSession`, `handleDelete`, `errorDetail`, filter, notice, error, loading, empty, dan grid dari `GatewayListPage.tsx` yang ada sekarang — jangan tulis ulang dari nol, pindahkan.

- [ ] **Step 2: Type-check the frontend**

Run: `cd frontend && npx tsc -b`
Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/gateways/GatewayTypePage.tsx
git commit -m "feat(gateway): komponen daftar bersama tanpa navigasi chip antar tipe"
```

---

### Task 5: 8 halaman + routing eksplisit

**Files:**
- Create: `frontend/src/pages/gateways/types/SshGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/types/RdpGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/types/DbGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/types/ComputeGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/types/ContainersGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/types/StorageGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/types/TunnelGatewayPage.tsx`
- Create: `frontend/src/pages/gateways/SharedGatewayPage.tsx`
- Modify: `frontend/src/App.tsx`
- Delete: `frontend/src/pages/gateways/GatewayListPage.tsx`
- Delete: `frontend/src/pages/gateways/GatewayFormDialog.tsx`

**Interfaces:**
- Consumes: Task 3 (dialog per tipe), Task 4 (`GatewayTypePage`).
- Produces: 8 komponen default-export + 9 route eksplisit di `App.tsx`.

- [ ] **Step 1: Implement the 7 type pages**

Setiap file, misalnya `frontend/src/pages/gateways/types/SshGatewayPage.tsx`:

```tsx
/**
 * @pages/gateways/types/SshGatewayPage
 *
 * Halaman gateway tipe SSH. Halaman tiap tipe sengaja dipisah supaya
 * field di dialog dan filter sesuai kategori — bukan satu form generik.
 */

import { GatewayTypePage } from "../GatewayTypePage"
import { SshGatewayDialog } from "../dialogs/SshGatewayDialog"
import { GATEWAY_TYPE_HINTS } from "../gateway-type-fields"

export default function SshGatewayPage() {
  return (
    <GatewayTypePage
      scope="mine"
      gatewayType="ssh"
      description={GATEWAY_TYPE_HINTS.ssh}
      renderDialog={(props) => <SshGatewayDialog {...props} />}
    />
  )
}
```

7 file lain identik dengan tipe masing-masing (RDP → `RdpGatewayDialog` + `gatewayType="rdp"`, dst).

- [ ] **Step 2: Implement the shared page**

`frontend/src/pages/gateways/SharedGatewayPage.tsx`:

```tsx
/**
 * @pages/gateways/SharedGatewayPage
 *
 * Halaman "Dibagikan dengan Saya" — gateway milik fellow member yang
 * dibagikan ke user ini. Tidak ada tombol tambah; kredensial tidak
 * bisa dilihat karena bukan owner.
 */

import { GatewayTypePage } from "../GatewayTypePage"

export default function SharedGatewayPage() {
  return (
    <GatewayTypePage
      scope="shared"
      description="Gateway milik fellow member yang dibagikan ke Anda. Anda bisa memakainya, tapi tidak melihat kredensial dan tidak bisa mengubahnya."
      renderDialog={() => null}
    />
  )
}
```

- [ ] **Step 3: Wire up explicit routes**

Di `frontend/src/App.tsx`, ganti import `GatewayListPage` dengan 8 import lazy-friendly (biarkan eager agar sederhana):

```tsx
import SshGatewayPage from "@/pages/gateways/types/SshGatewayPage"
import RdpGatewayPage from "@/pages/gateways/types/RdpGatewayPage"
import DbGatewayPage from "@/pages/gateways/types/DbGatewayPage"
import ComputeGatewayPage from "@/pages/gateways/types/ComputeGatewayPage"
import ContainersGatewayPage from "@/pages/gateways/types/ContainersGatewayPage"
import StorageGatewayPage from "@/pages/gateways/types/StorageGatewayPage"
import TunnelGatewayPage from "@/pages/gateways/types/TunnelGatewayPage"
import SharedGatewayPage from "@/pages/gateways/SharedGatewayPage"
```

Ganti blok route gateway:

```tsx
{/* Remote Gateway — satu route per tipe + "Dibagikan dengan Saya" */}
<Route path="/gateways" element={<Navigate to="/gateways/ssh" replace />} />
<Route path="/gateways/shared" element={<SharedGatewayPage />} />
<Route path="/gateways/ssh" element={<SshGatewayPage />} />
<Route path="/gateways/rdp" element={<RdpGatewayPage />} />
<Route path="/gateways/db" element={<DbGatewayPage />} />
<Route path="/gateways/compute" element={<ComputeGatewayPage />} />
<Route path="/gateways/containers" element={<ContainersGatewayPage />} />
<Route path="/gateways/storage" element={<StorageGatewayPage />} />
<Route path="/gateways/tunnel" element={<TunnelGatewayPage />} />
```

Route `/gateways/shared` WAJIB dideklarasikan SEBELUM route lain yang bisa menangkannya, dan TIDAK ada lagi route `/gateways/:type` — sehingga tipe yang tidak dikenal jatuh ke 404.

- [ ] **Step 4: Delete the old files**

```bash
git rm frontend/src/pages/gateways/GatewayListPage.tsx frontend/src/pages/gateways/GatewayFormDialog.tsx
```

- [ ] **Step 5: Type-check and build**

Run: `cd frontend && npx tsc -b && npm run build`
Expected: keduanya sukses.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/App.tsx frontend/src/pages/gateways/types/ frontend/src/pages/gateways/SharedGatewayPage.tsx && git commit -m "feat(gateway): halaman terpisah per tipe dan routing eksplisit"
```

---

### Task 6: `connection-hint.ts` memakai `meta`

**Files:**
- Modify: `frontend/src/pages/gateways/connection-hint.ts`
- Modify: `frontend/src/pages/gateways/GatewayCard.tsx` — tampilkan ringkasan field khas tipe

**Interfaces:**
- Consumes: Task 1 (`metaValue`).
- Produces: `buildConnectionHint(gw: Gateway): string` — perintah koneksi yang memakai `meta` per tipe.

- [ ] **Step 1: Implement**

Ganti isi `buildConnectionHint`:

```ts
export function buildConnectionHint(gw: Gateway): string {
  const host = gw.host
  const port = gw.port ? `:${gw.port}` : ""
  const user = gw.login_username ? `${gw.login_username}@` : ""
  switch (gw.gateway_type) {
    case "ssh": {
      const fp = metaValue(gw, "fingerprint")
      return `ssh ${user}${host}${gw.port ? ` -p ${gw.port}` : ""}${fp ? `  # ${fp}` : ""}`
    }
    case "rdp": {
      const domain = metaValue(gw, "domain")
      return `xfreerdp /v:${host}${port}${domain ? ` /d:${domain}` : ""} /u:${gw.login_username ?? "user"}`
    }
    case "db": {
      if (gw.connection_uri) return gw.connection_uri
      const engine = metaValue(gw, "engine") || "postgres"
      const database = metaValue(gw, "database")
      return `${engine}://${user}${host}${port}${database ? `/${database}` : ""}`
    }
    case "compute": {
      if (gw.connection_uri) return gw.connection_uri
      const editor = metaValue(gw, "editor") || "jupyter"
      const path = metaValue(gw, "path")
      return `${editor}://${host}${port}${path ? `  # ${path}` : ""}`
    }
    case "containers": {
      const namespace = metaValue(gw, "namespace")
      return `kubectl logs -n ${namespace || "default"} -f ${host}`
    }
    case "storage": {
      if (gw.connection_uri) return gw.connection_uri
      const bucket = metaValue(gw, "bucket")
      const region = metaValue(gw, "region")
      return `s3://${bucket || "bucket"}${region ? ` --region ${region}` : ""}`
    }
    case "tunnel": {
      const target = metaValue(gw, "target")
      return `sinf-tunnel http ${gw.port ?? 8000} --host ${host}${target ? ` --target ${target}` : ""}`
    }
    default:
      return `${user}${host}${port}`
  }
}
```

- [ ] **Step 2: Tampilkan ringkasan field khas di kartu**

Di `frontend/src/pages/gateways/GatewayCard.tsx`, tambahkan blok ringkasan meta di dalam `<CardContent>` (setelah deskripsi):

```tsx
{gw.meta && Object.keys(gw.meta).length > 0 && (
  <div className="flex flex-wrap gap-1.5">
    {Object.entries(gw.meta).map(([key, value]) => (
      <Badge key={key} variant="outline" className="text-[10px] font-mono">
        {key}: {String(value)}
      </Badge>
    ))}
  </div>
)}
```

- [ ] **Step 3: Type-check and build**

Run: `cd frontend && npx tsc -b && npm run build`
Expected: sukses.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/gateways/connection-hint.ts frontend/src/pages/gateways/GatewayCard.tsx
git commit -m "feat(gateway): ringkasan koneksi dan kartu memakai field khas di meta"
```

---

## Deploy

Frontend adalah build statis — rebuild image frontend:

```bash
docker compose build frontend && docker compose up -d frontend
```

## Verifikasi Manual

1. Sidebar → "SSH Gateway" → halaman hanya menampilkan gateway bertipe SSH; chip navigasi antar tipe SUDAH TIDAK ADA.
2. Klik "Tambah Gateway" → dialog hanya menampilkan field SSH (nama, host, port, deskripsi, fingerprint, username, jenis kredensial password/private key, secret, URI). Tidak ada field "Engine Database" atau "Bucket".
3. Buka "Remote DB (SQL)" → dialog menampilkan Engine / Nama Database / Mode SSL.
4. Buka "Object Storage" → dialog menampilkan Bucket / Region / Access Key ID.
5. Buat gateway DB dengan Engine = PostgreSQL, Database = `app_praktikum` → kartu menampilkan badge `engine: postgresql` dan `database: app_praktikum`; command hint memuat `postgresql://.../app_praktikum`.
6. Edit gateway DB itu → field Engine dan Database TER-PRE-FILL (tidak kosong), dan `meta` lama tidak hilang setelah disimpan.
7. Simpan edit tanpa mengubah field meta → cek kartu masih menampilkan badge yang sama.
8. `/gateways/xyz` (tipe tidak dikenal) → halaman 404, bukan error blank.
9. `/gateways/shared` → daftar gateway orang lain; tidak ada tombol "Tambah Gateway"; kartu tidak punya aksi "Kredensial"/"Bagikan"/"Hapus".
10. `/gateways` → redirect ke `/gateways/ssh`.
11. `npm run build` sukses, `npx tsc -b` exit 0.
