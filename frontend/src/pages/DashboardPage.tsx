import { Link, useNavigate } from "react-router-dom"
import {
  Clock,
  ShieldCheck,
  AppWindow,
  FilePlus2,
  Inbox,
  ArrowRight,
  CircleAlert,
  Globe,
  Monitor,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { PageHeader } from "@/components/PageHeader"
import {
  useMe,
  useMyRoleRequests,
  usePortalApps,
  useLoginHistory,
} from "@/api/hooks"
import type { LoginHistoryRow } from "@/api/endpoints/api.service"
import { useAuthStore } from "@/stores/useAuthStore"
import { formatGroupName, getGroupsFromCookie } from "@/lib/groups"
import { readAuthRoles } from "@/lib/permissions"
import { useAppName } from "@/components/providers/SettingsProvider"
import { useEffect, useState } from "react"
import {
  filterAppsByUserAccess,
  iconContainerClass,
  iconImgClass,
  iconPlaceholderClass,
  sortAppsByDisplayOrder,
} from "@/lib/apps"

function initialsOf(name: string): string {
  return (
    name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

function formatDateTime(unixSeconds?: number): string {
  if (!unixSeconds) return "—"
  return new Date(unixSeconds * 1000).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  })
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const { user: sessionUser } = useAuthStore()
  const meQ = useMe()
  const appsQ = usePortalApps()
  const appName = useAppName()
  // Riwayat klaim peran MILIK caller (bukan semua). Untuk approver,
  // antrian approval tersedia di /approvals.
  const myRequestsQ = useMyRoleRequests()
  const historyQ = useLoginHistory(5)

  const user = meQ.data?.user ?? sessionUser
  const userRoles = readAuthRoles().all
  const apps = sortAppsByDisplayOrder(
    filterAppsByUserAccess(appsQ.data ?? [], userRoles),
  ).slice(0, 6)
  const myRequests = (myRequestsQ.data ?? []) as Array<{
    request_id?: string
    role_id?: string
    role_name?: string
    role_code?: string
    status?: string
  }>
  const history = (historyQ.data ?? []) as LoginHistoryRow[]
  // Entry pertama (login paling baru) jadi highlight di header card.
  const lastLoginAt = history[0]?.login_at

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Dashboard" },
        ]}
        title="Dashboard"
        description="Ringkasan singkat akun, aplikasi, dan status peran Anda."
      />

      {/* Section: Identitas & Last Login */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-1">
          <CardHeader className="flex flex-row items-center gap-4 space-y-0">
            <Avatar className="h-14 w-14">
              <AvatarFallback className="bg-primary text-primary-foreground text-base">
                {initialsOf(user?.full_name ?? "")}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <CardTitle className="truncate text-base">
                {user?.full_name ?? "Pengguna"}
              </CardTitle>
              <CardDescription className="truncate">@{user?.username ?? "-"}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Email:</span> {user?.email ?? "-"}
            </p>
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Status akun:</span>{" "}
              <Badge variant="outline" className="ml-1 align-middle">{user?.status ?? "-"}</Badge>
            </p>
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Email terverifikasi:</span>{" "}
              {user?.is_email_verified ? "Ya" : "Belum"}
            </p>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4" /> Aktivitas Login
            </CardTitle>
            <CardDescription>5 aktivitas login terakhir Anda di {appName}.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {historyQ.isLoading ? (
              <p className="text-muted-foreground">Memuat aktivitas login...</p>
            ) : history.length === 0 ? (
              <div className="rounded-md border border-dashed p-4 text-center">
                <p className="text-sm text-muted-foreground">
                  Belum ada catatan login. Catatan akan muncul di sini setelah
                  login pertama Anda berikutnya.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Login Terakhir</p>
                    <p className="text-base font-medium">{formatDateTime(lastLoginAt)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Total Tercatat</p>
                    <p className="text-base font-medium">{history.length} entri</p>
                  </div>
                </div>
                <Separator className="my-4" />
                <ul className="space-y-2">
                  {history.map((entry, i) => (
                    <LoginHistoryRowItem
                      key={`${entry.login_at}-${i}`}
                      entry={entry}
                      highlight={i === 0}
                    />
                  ))}
                </ul>
              </>
            )}
            <Separator className="my-4" />
            <p className="text-xs text-muted-foreground">
              Untuk menjaga akun tetap aman, lakukan logout dari menu sidebar
              bila menggunakan perangkat publik.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Section: Aplikasi yang bisa diakses */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AppWindow className="h-4 w-4" /> Aplikasi yang Bisa Diakses
              </CardTitle>
              <CardDescription>
                Daftar aplikasi sesuai peran yang Anda miliki.
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/apps" className="gap-1.5">
                Lihat Semua <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {appsQ.isLoading ? (
            <p className="text-sm text-muted-foreground">Memuat daftar aplikasi...</p>
          ) : apps.length === 0 ? (
            <div className="rounded-md border border-dashed p-6 text-center">
              <CircleAlert className="h-6 w-6 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                Belum ada aplikasi yang bisa diakses dengan peran Anda saat ini.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => navigate("/role")}
              >
                Ajukan Peran Baru
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {apps.map((app) => (
                <a
                  key={app.id}
                  href={app.app_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col items-center justify-center gap-2 rounded-lg border p-3 hover:border-primary hover:shadow-sm transition-all"
                  title={app.name}
                >
                  {app.icon_url ? (
                    <div className={`${iconContainerClass} h-10 w-10`}>
                      <img
                        src={app.icon_url}
                        alt={app.name}
                        className={iconImgClass}
                      />
                    </div>
                  ) : (
                    <div
                      className={`${iconContainerClass} h-10 w-10 bg-primary/10 dark:bg-primary/5`}
                    >
                      <AppWindow
                        className={`h-5 w-5 text-primary ${iconPlaceholderClass}`}
                      />
                    </div>
                  )}
                  <span className="text-xs font-medium text-center line-clamp-2 group-hover:text-primary">
                    {app.name}
                  </span>
                </a>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section: Status Peran */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <UserRolesCard userType={user?.user_type} />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Inbox className="h-4 w-4" /> Pengajuan Peran
            </CardTitle>
            <CardDescription>Klaim peran yang Anda ajukan.</CardDescription>
          </CardHeader>
          <CardContent>
            {myRequestsQ.isLoading ? (
              <p className="text-sm text-muted-foreground">Memuat...</p>
            ) : myRequests.length === 0 ? (
              <div className="rounded-md border border-dashed p-4 text-center">
                <p className="text-sm text-muted-foreground">
                  Tidak ada pengajuan peran.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 gap-1.5"
                  onClick={() => navigate("/role")}
                >
                  <FilePlus2 className="h-3.5 w-3.5" /> Ajukan Peran
                </Button>
              </div>
            ) : (
              <ul className="space-y-2">
                {myRequests.map((p, i) => (
                  <li
                    key={p.request_id ?? i}
                    className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                  >
                    <span className="truncate">
                      {p.role_name ?? p.role_code ?? p.role_id ?? "Peran"}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {p.status ?? "pending"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">
                Riwayat lengkap tersedia di halaman Role.
              </p>
              <Button variant="link" size="sm" asChild>
                <Link to="/role" className="gap-1.5">
                  Detail <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function LoginHistoryRowItem({
  entry,
  highlight,
}: {
  entry: LoginHistoryRow
  highlight: boolean
}) {
  const when = formatDateTime(entry.login_at)
  // Truncate device string supaya tidak memenuhi card.
  const device = entry.device
    ? entry.device.length > 60
      ? entry.device.slice(0, 57) + "..."
      : entry.device
    : "—"
  const ip = entry.ip_address ?? "—"
  return (
    <li
      className={
        "flex items-start justify-between gap-3 rounded-md px-2.5 py-1.5 text-xs " +
        (highlight ? "bg-primary/5 border border-primary/20" : "")
      }
    >
      <div className="flex items-start gap-2 min-w-0">
        <Monitor className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="font-medium truncate">{when}</p>
          <p className="text-[11px] text-muted-foreground truncate" title={device}>
            {device}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1 text-[11px] text-muted-foreground shrink-0">
        <Globe className="h-3 w-3" />
        <span className="font-mono">{ip}</span>
      </div>
    </li>
  )
}

function UserRolesCard({ userType }: { userType?: string }) {
  const [groups, setGroups] = useState<string[]>([])
  useEffect(() => {
    setGroups(getGroupsFromCookie())
  }, [])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" /> Peran yang Dimiliki
        </CardTitle>
        <CardDescription>
          Role aktif pada akun Anda (disinkronkan dari Keycloak).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {groups.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {groups.map((g) => (
              <Badge
                key={g}
                variant="outline"
                className="border-primary/30 bg-primary/5 text-primary text-[11px] font-medium"
              >
                {formatGroupName(g)}
              </Badge>
            ))}
          </div>
        ) : (
          <div className="rounded-md border border-dashed p-3 text-center">
            <p className="text-xs text-muted-foreground">
              Tidak ada role aktif terdeteksi di sesi ini.
            </p>
          </div>
        )}
        {userType && (
          <p className="text-[11px] text-muted-foreground">
            Tipe akun: <span className="font-medium">{userType}</span>
          </p>
        )}
      </CardContent>
    </Card>
  )
}
