/**
 * @pages/admin/AdminLayout
 *
 * Layout bersama untuk halaman manajemen admin. Berisi:
 *   - PageHeader dengan breadcrumb ke "Admin"
 *   - Tabs untuk navigasi sub-halaman: Roles & External Apps
 *
 * Dilindungi AdminGuard (cek SINF_Role_SysAdmin di JWT). Backend Keycloak
 * tetap authoritative.
 */

import { NavLink, Outlet, useLocation } from "react-router-dom"
import {
  ShieldCheck,
  AppWindow,
  CircleAlert,
  Users,
  Sliders,
  LayoutGrid,
  Network,
  Power,
} from "lucide-react"
import { PageHeader } from "@/components/PageHeader"
import { Card, CardContent, CardDescription } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { AdminGuard } from "@/components/admin/AdminGuard"
import { useAppName } from "@/components/providers/SettingsProvider"

const ADMIN_TABS = [
  { to: "/admin", label: "Ringkasan", icon: LayoutGrid, end: true },
  { to: "/admin/roles", label: "Peran", icon: ShieldCheck },
  { to: "/admin/apps", label: "Aplikasi", icon: AppWindow },
  { to: "/admin/gateways", label: "Gateway", icon: Network },
  { to: "/admin/wol", label: "WOL", icon: Power },
  { to: "/admin/settings", label: "Konfigurasi", icon: Sliders },
] as const

export default function AdminLayout() {
  const location = useLocation()
  const appName = useAppName()
  const isOverview = location.pathname === "/admin"

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Admin" },
        ]}
        title="Manajemen Admin"
        description={
          `Kelola peran (role) dan aplikasi eksternal yang terdaftar di ${appName}. Perubahan di sini akan memengaruhi seluruh pengguna.`
        }
      />

      <AdminGuard>
        {/* Tabs */}
        <div className="border-b border-border/60">
          <nav className="flex gap-1 overflow-x-auto" aria-label="Admin tabs">
            {ADMIN_TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                // Pakai `end` (kalau ada di spec tab) supaya ringkasan
                // tidak dianggap aktif ketika kita di /admin/roles dll.
                end={"end" in tab ? tab.end : false}
                className={({ isActive }) =>
                  cn(
                    "inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap",
                    isActive
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
                  )
                }
              >
                <tab.icon className="h-4 w-4" />
                {tab.label}
              </NavLink>
            ))}
          </nav>
        </div>

        {isOverview ? (
          <OverviewCards />
        ) : (
          <Outlet />
        )}
      </AdminGuard>
    </div>
  )
}

function OverviewCards() {
  const appName = useAppName()
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardContent className="flex items-start gap-3 pt-6">
          <ShieldCheck className="h-6 w-6 text-primary shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Peran (Roles)</p>
            <CardDescription>
              Daftar peran yang tersedia untuk pengguna. Setiap peran
              menentukan izin (permission) yang diberikan oleh Keycloak saat
              pengguna meminta akses ke endpoint.
            </CardDescription>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex items-start gap-3 pt-6">
          <AppWindow className="h-6 w-6 text-primary shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Aplikasi (External Apps)</p>
            <CardDescription>
              Aplikasi eksternal yang ditampilkan di portal {appName}. Atur
              peran mana saja yang boleh mengakses tiap aplikasi.
            </CardDescription>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex items-start gap-3 pt-6">
          <Users className="h-6 w-6 text-primary shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Pengguna</p>
            <CardDescription>
              Daftar pengguna dengan profil mahasiswa/pegawai. SysAdmin
              melihat semua; KetuaProdi/KetuaLaboratorium melihat sesuai
              scope masing-masing.
            </CardDescription>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex items-start gap-3 pt-6">
          <Sliders className="h-6 w-6 text-primary shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Konfigurasi (Settings)</p>
            <CardDescription>
              Atur nilai konfigurasi runtime (nama situs, SMTP, feature
              flag) langsung dari UI. Perubahan disimpan ke database dan
              langsung berlaku untuk request berikutnya.
            </CardDescription>
          </div>
        </CardContent>
      </Card>
      <Card className="md:col-span-2 border-amber-200/60 dark:border-amber-900/40">
        <CardContent className="flex items-start gap-3 pt-6">
          <CircleAlert className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs text-muted-foreground space-y-1">
            <p>
              Halaman ini terlindungi Keycloak. Hanya pengguna dengan peran
              <code className="mx-1 px-1 py-0.5 rounded bg-muted-foreground/10">
                SINF_Role_SysAdmin
              </code>
              yang dapat melihat dan mengubah data di sini.
            </p>
            <p>
              Perubahan disimpan ke database melalui endpoint FastAPI di
              <code className="mx-1 px-1 py-0.5 rounded bg-muted-foreground/10">
                /api/admin/...
              </code>
              yang diamankan oleh Keycloak Authorization Services.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}