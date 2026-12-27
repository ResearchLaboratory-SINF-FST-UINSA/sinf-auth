/**
 * @pages/forms/components/Stage1Form
 *
 * Form Tahap 1 — Inisiasi Proyek (PRD bagian 7).
 *
 * Semua field dikelompokkan sesuai sub-bagian PRD:
 *   7.1 Identitas dan asal
 *   7.2 Informasi dasar
 *   7.3 Repository
 *   7.4 Database dan storage
 */

import { useEffect, useMemo, useState } from "react"
import { Loader2, Save, Send } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { SearchCombobox } from "@/components/ui/search-combobox"
import { MultiSelect } from "@/components/ui/multi-select"
import { Separator } from "@/components/ui/separator"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type {
  DeploymentProject,
  Stage1Payload,
} from "@/api/endpoints/deployment.service"
import { useCourseCodes, useUserSearch } from "@/api/hooks"
import {
  CATEGORIES_REQUIRING_CODE,
  CATEGORY_OPTIONS,
  DB_OPTIONS,
  REPO_SOURCE_OPTIONS,
  SCHEME_OPTIONS,
  STORAGE_OPTIONS,
  TARGET_USER_OPTIONS,
  USER_ESTIMATE_OPTIONS,
  epochToLocalInput,
  localInputToEpoch,
} from "@/lib/deployments"

interface Stage1FormProps {
  /** null = membuat record baru. */
  project?: DeploymentProject | null
  submitting: boolean
  onSave: (payload: Stage1Payload) => void
  /** Simpan lalu langsung ajukan persetujuan. */
  onSubmit?: (payload: Stage1Payload) => void
}

function ListEditor({
  label,
  hint,
  placeholder,
  items,
  onChange,
}: {
  label: string
  hint?: string
  placeholder: string
  items: string[]
  onChange: (next: string[]) => void
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {items.map((item, index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            value={item}
            placeholder={placeholder}
            onChange={(e) => {
              const next = [...items]
              next[index] = e.target.value
              onChange(next)
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(items.filter((_, i) => i !== index))}
          >
            Hapus
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...items, ""])}
      >
        Tambah
      </Button>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Stage1Form({
  project,
  submitting,
  onSave,
  onSubmit,
}: Stage1FormProps) {
  const { data: courseCodes } = useCourseCodes()
  const isEdit = Boolean(project)

  const [supervisorQuery, setSupervisorQuery] = useState("")
  const [memberQuery, setMemberQuery] = useState("")
  const [debouncedSupervisor, setDebouncedSupervisor] = useState("")
  const [debouncedMember, setDebouncedMember] = useState("")

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSupervisor(supervisorQuery), 250)
    return () => clearTimeout(timer)
  }, [supervisorQuery])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMember(memberQuery), 250)
    return () => clearTimeout(timer)
  }, [memberQuery])

  const { data: supervisorResults, isFetching: supervisorLoading } = useUserSearch(
    debouncedSupervisor,
    "dosen",
  )
  const { data: memberResults, isFetching: memberLoading } = useUserSearch(
    debouncedMember,
  )

  const supervisorOptions = useMemo(
    () =>
      (supervisorResults ?? []).map((u) => ({
        value: u.username,
        label: `${u.full_name} (${u.username})`,
        description: u.roles.join(", "),
      })),
    [supervisorResults],
  )

  const memberOptions = useMemo(
    () =>
      (memberResults ?? []).map((u) => ({
        value: u.username,
        label: `${u.full_name} (${u.username})`,
        description: u.roles.join(", "),
      })),
    [memberResults],
  )

  const [category, setCategory] = useState<string>(project?.category ?? "tugas")
  const [scheme, setScheme] = useState<string>(project?.scheme ?? "individual")
  const [courseCode, setCourseCode] = useState<string>(project?.course_code ?? "")
  const [supervisors, setSupervisors] = useState<string[]>(
    project?.supervisors?.map((s) => s.username ?? "").filter(Boolean) ??
      (project?.supervisor_name ? [] : []),
  )
  const [members, setMembers] = useState<string[]>(
    project?.members
      .filter((m) => !m.is_leader && !m.removed_at)
      .map((m) => m.username ?? "")
      .filter(Boolean) ?? [],
  )
  const [year, setYear] = useState<number>(
    project?.project_year ?? new Date().getFullYear(),
  )

  const [appName, setAppName] = useState(project?.app_name ?? "")
  const [purpose, setPurpose] = useState(project?.purpose ?? "")
  const [targetUsers, setTargetUsers] = useState<string[]>(
    project?.target_users ?? [],
  )
  const [userEstimate, setUserEstimate] = useState<string>(
    project?.user_estimate ?? "lt_50",
  )
  const estimateIndex = Math.max(
    0,
    USER_ESTIMATE_OPTIONS.findIndex((o) => o.value === userEstimate),
  )
  const [benefits, setBenefits] = useState<string[]>(project?.benefits ?? [])
  const [features, setFeatures] = useState<string[]>(project?.features ?? [])

  const [startDate, setStartDate] = useState(
    epochToLocalInput(project?.start_date),
  )
  const [endDate, setEndDate] = useState(epochToLocalInput(project?.end_date))
  const [deadline, setDeadline] = useState(epochToLocalInput(project?.deadline))

  const [repoSource, setRepoSource] = useState<string>(
    project?.repo_source ?? "new",
  )
  const [githubUsername, setGithubUsername] = useState<string>(
    project?.github_username ?? "",
  )
  const [repoUrl, setRepoUrl] = useState<string>(project?.repo_url ?? "")
  const [repoBranch, setRepoBranch] = useState<string>(
    project?.repo_branch ?? "main",
  )

  const [dbTypes, setDbTypes] = useState<string[]>(project?.db_types ?? [])
  const [storageTypes, setStorageTypes] = useState<string[]>(
    project?.storage_types ?? [],
  )

  const needsCourse = CATEGORIES_REQUIRING_CODE.includes(category)
  const isKelompok = scheme === "kelompok"

  // Dosen pembimbing wajib untuk Tugas Mata Kuliah; untuk Penelitian,
  // Praktikum, dan Mandiri sifatnya opsional (PRD bagian 7.1).
  const needsSupervisor = category === "tugas"

  const canSubmit = useMemo(() => {
    if (!appName.trim()) return false
    if (needsCourse && !courseCode) return false
    if (needsSupervisor && supervisors.length === 0) return false
    if (!startDate || !endDate) return false
    if (isKelompok && members.filter((m) => m.trim()).length < 1) return false
    return true
  }, [
    appName,
    needsCourse,
    courseCode,
    needsSupervisor,
    supervisors,
    startDate,
    endDate,
    isKelompok,
    members,
  ])

  useEffect(() => {
    if (!needsCourse) setCourseCode("")
  }, [needsCourse])

  const buildPayload = (): Stage1Payload => ({
    category: category as Stage1Payload["category"],
    scheme: scheme as Stage1Payload["scheme"],
    course_code: needsCourse ? courseCode || null : null,
    member_usernames: isKelompok
      ? members.map((m) => m.trim()).filter(Boolean)
      : [],
    supervisor_username: supervisors[0] ?? null,
    supervisor_usernames: supervisors,
    project_year: year,
    app_name: appName.trim(),
    purpose,
    target_users: targetUsers,
    user_estimate: userEstimate as Stage1Payload["user_estimate"],
    benefits: benefits.map((b) => b.trim()).filter(Boolean),
    features: features.map((f) => f.trim()).filter(Boolean),
    start_date: localInputToEpoch(startDate),
    end_date: localInputToEpoch(endDate),
    deadline: localInputToEpoch(deadline) || localInputToEpoch(endDate),
    repo_source: repoSource,
    github_username: repoSource === "new" ? githubUsername.trim() || null : null,
    repo_url: repoSource === "fork" ? repoUrl.trim() || null : null,
    repo_branch: repoBranch.trim() || "main",
    db_types: dbTypes,
    storage_types: storageTypes,
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Identitas dan asal</CardTitle>
          <CardDescription>
            Kategori, skema, kode MK, dan anggota kelompok.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="s1-category">Kategori *</Label>
              <select
                id="s1-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="s1-scheme">Skema *</Label>
              <select
                id="s1-scheme"
                value={scheme}
                onChange={(e) => setScheme(e.target.value)}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {SCHEME_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            {needsCourse && (
              <div className="space-y-2">
                <Label htmlFor="s1-course">Kode MK *</Label>
                <SearchCombobox
                  id="s1-course"
                  value={courseCode || null}
                  onChange={(v) => setCourseCode(v ?? "")}
                  options={(courseCodes ?? []).map((c) => ({
                    value: c.code,
                    label: `${c.code} — ${c.name}`,
                    description: c.short_code ?? undefined,
                  }))}
                  placeholder="Cari kode atau nama mata kuliah…"
                  searchPlaceholder="Ketik kode MK, contoh: SI-1234"
                  emptyText="Mata kuliah tidak ditemukan."
                />
                <p className="text-[11px] text-muted-foreground">
                  Ketik untuk mencari dari master kode mata kuliah.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="s1-year">Tahun proyek *</Label>
              <Input
                id="s1-year"
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="space-y-2">
              <Label>
                Dosen pembimbing{needsSupervisor ? " *" : " (opsional)"}
              </Label>
              <MultiSelect
                value={supervisors}
                onChange={setSupervisors}
                options={supervisorOptions}
                onSearch={setSupervisorQuery}
                loading={supervisorLoading}
                allowCustom
                placeholder="Cari nama atau username dosen…"
                emptyText="Dosen tidak ditemukan — ketik username bila belum terdaftar."
              />
              <p className="text-[11px] text-muted-foreground">
                {needsSupervisor
                  ? "Wajib diisi untuk Tugas Mata Kuliah."
                  : "Opsional untuk kategori ini."}{" "}
                Boleh lebih dari satu; username bisa diketik manual bila dosen
                belum punya akun.
              </p>
            </div>

          {isKelompok && (
            <div className="space-y-2">
              <Label>Anggota kelompok *</Label>
              <MultiSelect
                value={members.filter((m) => m.trim())}
                onChange={setMembers}
                options={memberOptions}
                onSearch={setMemberQuery}
                loading={memberLoading}
                allowCustom
                placeholder="Cari anggota lalu klik untuk menambahkan…"
                emptyText="User tidak ditemukan — ketik username bila belum punya akun."
              />
              <p className="text-[11px] text-muted-foreground">
                Pemohon otomatis menjadi ketua kelompok. Maksimal 20 orang
                termasuk ketua.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Informasi dasar</CardTitle>
          <CardDescription>
            Nama, tujuan, target pengguna, dan masa aktif aplikasi.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="s1-name">Nama aplikasi *</Label>
            <Input
              id="s1-name"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              placeholder="Maksimal 100 karakter"
              maxLength={100}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="s1-purpose">Tujuan utama *</Label>
            <Textarea
              id="s1-purpose"
              rows={3}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="2–3 kalimat tentang tujuan utama aplikasi."
            />
          </div>

          <div className="space-y-2">
            <Label>Target pengguna *</Label>
            <MultiSelect
              value={targetUsers}
              onChange={setTargetUsers}
              options={TARGET_USER_OPTIONS.map((t) => ({ value: t, label: t }))}
              allowCustom
              placeholder="Cari dan pilih target pengguna…"
              emptyText="Role tidak ditemukan — ketik untuk menambah role lain."
            />
            <p className="text-[11px] text-muted-foreground">
              Pilih satu atau beberapa target. Boleh menambah role di luar
              daftar bawaan bila memang dibutuhkan.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Estimasi pengguna aktif *</Label>
            <div
              role="radiogroup"
              aria-label="Estimasi pengguna aktif"
              className="grid gap-2 sm:grid-cols-3"
            >
              {USER_ESTIMATE_OPTIONS.map((option) => {
                const active = userEstimate === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setUserEstimate(option.value)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                      active
                        ? "border-primary bg-primary/5"
                        : "border-input hover:bg-accent"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        active ? "border-primary" : "border-input"
                      }`}
                    >
                      {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                    </span>
                    {option.label}
                  </button>
                )
              })}
            </div>
            <input
              type="range"
              min={0}
              max={USER_ESTIMATE_OPTIONS.length - 1}
              step={1}
              value={estimateIndex}
              onChange={(e) =>
                setUserEstimate(USER_ESTIMATE_OPTIONS[Number(e.target.value)].value)
              }
              aria-label="Geser estimasi pengguna aktif"
              className="w-full accent-primary"
            />
            <p className="text-[11px] text-muted-foreground">
              Rentang yang dipilih: {USER_ESTIMATE_OPTIONS[estimateIndex].label}
              pengguna aktif.
            </p>
          </div>

          <ListEditor
            label="Manfaat *"
            placeholder="Satu manfaat per baris"
            items={benefits}
            onChange={setBenefits}
          />

          <ListEditor
            label="Fitur utama *"
            hint="3–5 fitur utama aplikasi."
            placeholder="Satu fitur per baris"
            items={features}
            onChange={setFeatures}
          />

          <Separator />

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="s1-start">Tanggal mulai deploy *</Label>
              <Input
                id="s1-start"
                type="datetime-local"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s1-end">Tanggal selesai deploy *</Label>
              <Input
                id="s1-end"
                type="datetime-local"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s1-deadline">Deadline aplikasi diharapkan aktif *</Label>
              <Input
                id="s1-deadline"
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Tanggal selesai maksimal 12 bulan dari tanggal mulai. Tanggal
            disimpan UTC, ditampilkan WIB.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Repository</CardTitle>
          <CardDescription>
            Sumber repo dan branch deployment.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="s1-repo-source">Sumber repo *</Label>
            <select
              id="s1-repo-source"
              value={repoSource}
              onChange={(e) => setRepoSource(e.target.value)}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {REPO_SOURCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          {repoSource === "new" ? (
            <div className="space-y-2">
              <Label htmlFor="s1-gh-user">Username GitHub pemohon *</Label>
              <Input
                id="s1-gh-user"
                value={githubUsername}
                onChange={(e) => setGithubUsername(e.target.value)}
                placeholder="Untuk undangan collaborator"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="s1-repo-url">Link repo *</Label>
              <Input
                id="s1-repo-url"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/username/repo"
              />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="s1-branch">Branch deployment *</Label>
            <Input
              id="s1-branch"
              value={repoBranch}
              onChange={(e) => setRepoBranch(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Database dan storage</CardTitle>
          <CardDescription>
            Dipilih sistem yang akan disiapkan sistem untuk proyek ini.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Database</Label>
            <div className="flex flex-wrap gap-1.5">
              {DB_OPTIONS.map((o) => {
                const active = dbTypes.includes(o.value)
                return (
                  <Button
                    key={o.value}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    className="h-7"
                    onClick={() =>
                      setDbTypes(
                        active
                          ? dbTypes.filter((d) => d !== o.value)
                          : [...dbTypes, o.value],
                      )
                    }
                  >
                    {o.label}
                  </Button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Storage</Label>
            <div className="flex flex-wrap gap-1.5">
              {STORAGE_OPTIONS.map((o) => {
                const active = storageTypes.includes(o.value)
                return (
                  <Button
                    key={o.value}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    className="h-7"
                    onClick={() =>
                      setStorageTypes(
                        active
                          ? storageTypes.filter((s) => s !== o.value)
                          : [...storageTypes, o.value],
                      )
                    }
                  >
                    {o.label}
                  </Button>
                )
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Nama database dan bucket dibuat otomatis dengan prefix
              <code> db-</code> dan <code>bucket-</code> dari nama repo.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={submitting || !canSubmit}
          onClick={() => onSave(buildPayload())}
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {isEdit ? "Simpan perubahan" : "Simpan draft"}
        </Button>
        {onSubmit && (
          <Button
            type="button"
            disabled={submitting || !canSubmit}
            onClick={() => onSubmit(buildPayload())}
          >
            <Send className="h-4 w-4" />
            Ajukan persetujuan
          </Button>
        )}
      </div>
    </div>
  )
}
