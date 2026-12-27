/**
 * @lib/deployments
 *
 * Konstanta & helper tampilan untuk modul Service Form — App Deployment.
 *
 * Waktu di backend disimpan sebagai epoch detik UTC. Semua form di FE
 * memakai `<input type="datetime-local">` yang nilainya waktu lokal
 * (WIB) — jadi konversi ke/from epoch dilakukan di sini.
 */

import type { ProjectStatus } from "@/api/endpoints/deployment.service"

// ======================================================================
// Offset waktu
// ======================================================================

/** WIB = UTC+7 (tanpa DST). */
const WIB_OFFSET_MINUTES = 7 * 60
const WIB_OFFSET_MS = WIB_OFFSET_MINUTES * 60 * 1000

/** Epoch detik UTC → nilai `datetime-local` (WIB). */
export function epochToLocalInput(epoch?: number | null): string {
  if (!epoch) return ""
  const shifted = new Date(epoch * 1000 + WIB_OFFSET_MS)
  return shifted.toISOString().slice(0, 16)
}

/** Nilai `datetime-local` (WIB) → epoch detik UTC. */
export function localInputToEpoch(value: string): number {
  if (!value) return 0
  const parsed = new Date(`${value}:00Z`).getTime()
  if (Number.isNaN(parsed)) return 0
  return Math.floor((parsed - WIB_OFFSET_MS) / 1000)
}

/** Epoch detik → string WIB `YYYY-MM-DD HH:MM`. */
export function formatWib(epoch?: number | null): string {
  if (!epoch) return "-"
  return new Date(epoch * 1000 + WIB_OFFSET_MS)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ")
}

// ======================================================================
// Status
// ======================================================================

export interface ProjectStatusMeta {
  label: string
  /** Kelas Tailwind untuk badge. */
  badge: string
}

export const PROJECT_STATUS_META: Record<ProjectStatus, ProjectStatusMeta> = {
  draft: { label: "Draft", badge: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300" },
  pending_approval: {
    label: "Menunggu Persetujuan",
    badge: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  provisioning: {
    label: "Menyiapkan Resource",
    badge: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  rejected: { label: "Ditolak", badge: "bg-red-500/10 text-red-700 dark:text-red-300" },
  repo_ready: {
    label: "Repo Ready",
    badge: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  ready_to_deploy: {
    label: "Ready to Deploy",
    badge: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
  deploying: {
    label: "Deploying",
    badge: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  deployed: {
    label: "Deployed",
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  suspended: {
    label: "Suspended",
    badge: "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  },
  archived: {
    label: "Archived",
    badge: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
  },
}

export function projectStatusMeta(status: ProjectStatus): ProjectStatusMeta {
  return (
    PROJECT_STATUS_META[status] ?? {
      label: status,
      badge: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
    }
  )
}

// ======================================================================
// Health
// ======================================================================

export interface HealthMeta {
  label: string
  badge: string
  dot: string
}

export const HEALTH_META: Record<string, HealthMeta> = {
  up: {
    label: "Online",
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  degraded: {
    label: "Gangguan",
    badge: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  down: {
    label: "Mati",
    badge: "bg-red-500/10 text-red-700 dark:text-red-300",
    dot: "bg-red-500",
  },
  unknown: {
    label: "Belum dicek",
    badge: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
    dot: "bg-zinc-400",
  },
}

export function healthMeta(status?: string | null): HealthMeta {
  return (
    HEALTH_META[status ?? "unknown"] ?? {
      label: status ?? "Belum dicek",
      badge: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
      dot: "bg-zinc-400",
    }
  )
}

// ======================================================================
// Opsi form (label Indonesia)
// ======================================================================

export const CATEGORY_OPTIONS = [
  { value: "tugas", label: "Tugas Mata Kuliah" },
  { value: "penelitian", label: "Penelitian" },
  { value: "praktikum", label: "Praktikum" },
  { value: "mandiri", label: "Proyek Mandiri" },
] as const

export const SCHEME_OPTIONS = [
  { value: "individual", label: "Individu" },
  { value: "kelompok", label: "Kelompok" },
] as const

export const USER_ESTIMATE_OPTIONS = [
  { value: "lt_50", label: "Kurang dari 50" },
  { value: "50_200", label: "50 – 200" },
  { value: "gt_200", label: "Lebih dari 200" },
] as const

export const ARCHITECTURE_OPTIONS = [
  { value: "single", label: "Single app" },
  { value: "frontend_backend", label: "Frontend + backend" },
  { value: "with_worker", label: "Tambah worker atau cron" },
] as const

export const BUILD_METHOD_OPTIONS = [
  { value: "dockerfile", label: "Dockerfile" },
  { value: "docker-compose", label: "docker-compose.yml" },
  { value: "nixpacks", label: "Nixpacks" },
  { value: "static", label: "Static" },
] as const

export const SERVICE_OPTIONS = [
  { value: "frontend", label: "Frontend" },
  { value: "backend", label: "Backend" },
  { value: "worker", label: "Worker / Cron" },
] as const

export const DB_OPTIONS = [
  { value: "postgresql", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "mariadb", label: "MariaDB" },
] as const

export const STORAGE_OPTIONS = [
  { value: "silo", label: "Silo" },
  { value: "minio", label: "MinIO" },
] as const

export const TARGET_USER_OPTIONS = [
  "Mahasiswa",
  "Dosen",
  "Asisten Dosen",
  "Asisten Laboratorium",
  "Laboran",
  "Staff Laboratorium",
  "Ketua Laboratorium",
  "Sekretaris Prodi",
  "Ketua Prodi",
  "Auditor",
  "Asesor",
  "Admin",
  "Alumni",
  "Peserta Eksternal",
  "Laboran Eksternal",
  "Tamu Umum",
] as const

export const REPO_SOURCE_OPTIONS = [
  { value: "new", label: "Buat repo baru di labsifst" },
  { value: "fork", label: "Fork repo pribadi" },
] as const

/** Kategori yang wajib memakai kode MK (PRD bagian 4). */
export const CATEGORIES_REQUIRING_CODE = ["tugas", "penelitian", "praktikum"]
