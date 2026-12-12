/**
 * @components/admin/AdminGuard
 *
 * Guard FE-side untuk halaman /admin/*. Mengandalkan klaim JWT (groups /
 * realm_access.roles) untuk memutuskan visibilitas menu & akses halaman.
 *
 * Backend (Keycloak Authorization Services) adalah authoritative — bila FE
 * di-bypass, request tetap ditolak oleh require_permission("admin-panel")
 * di router.
 */

import type { ReactNode } from "react"
import { ShieldAlert } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Link } from "react-router-dom"
import { isSysAdmin, readAuthRoles } from "@/lib/permissions"

export function AdminGuard({ children }: { children: ReactNode }) {
  const { all: roles } = readAuthRoles()

  if (!isSysAdmin(roles)) {
    return (
      <Card className="border-red-200/60 dark:border-red-900/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-red-600">
            <ShieldAlert className="h-4 w-4" /> Akses Ditolak
          </CardTitle>
          <CardDescription>
            Halaman manajemen peran dan aplikasi hanya tersedia untuk pengguna
            dengan peran <code>SINF_Role_SysAdmin</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Akun Anda saat ini tidak memiliki hak administratif. Hubungi admin
            sistem jika Anda merasa ini keliru.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/dashboard">Kembali ke Dashboard</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  return <>{children}</>
}
