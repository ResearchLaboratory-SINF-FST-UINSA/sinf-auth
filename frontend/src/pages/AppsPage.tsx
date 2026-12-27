import { PageHeader } from "@/components/PageHeader"
import AppsExplorer from "@/components/portal/AppsExplorer"
import { useAppName } from "@/components/providers/SettingsProvider"

export default function AppsPage() {
  const appName = useAppName()

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Dashboard", href: "/dashboard" },
          { label: "Semua Aplikasi" },
        ]}
        title="Semua Aplikasi"
        description="Daftar lengkap aplikasi yang dapat Anda akses dengan peran aktif."
      />

      <AppsExplorer />
    </div>
  )
}
