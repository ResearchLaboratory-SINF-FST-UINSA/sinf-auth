import { useEffect, useState } from "react"
import { AxiosError } from "axios"
import { KeyRound, Save, ShieldCheck } from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { PageHeader } from "@/components/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { useAuthStore } from "@/stores/useAuthStore"
import { useMe, useForgotPassword } from "@/api/hooks"
import { formatGroupName, getGroupsFromCookie } from "@/lib/groups"
import { useAppName } from "@/components/providers/SettingsProvider"

function initialsOf(name: string) {
  return (
    name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

function formatEpoch(epoch?: number) {
  if (!epoch || epoch <= 0) return "—"
  return new Date(epoch * 1000).toLocaleString("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
  })
}

export default function ProfilePage() {
  const { user: sessionUser, updateUser } = useAuthStore()
  const meQ = useMe()
  const forgotMut = useForgotPassword()
  const appName = useAppName()

  const user = meQ.data?.user ?? sessionUser
  const [userGroups, setUserGroups] = useState<string[]>([])
  useEffect(() => {
    setUserGroups(getGroupsFromCookie())
  }, [])

  // Sinkronkan /me ke store agar sidebar ikut update.
  useEffect(() => {
    if (
      meQ.data?.user &&
      sessionUser &&
      meQ.data.user.id === sessionUser.id &&
      meQ.data.user.updated_at !== sessionUser.updated_at
    ) {
      updateUser(meQ.data.user)
    }
  }, [meQ.data?.user, sessionUser, updateUser])

  // ===== Edit nama/email =====
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [profileMessage, setProfileMessage] = useState<{
    type: "ok" | "err"
    text: string
  } | null>(null)

  useEffect(() => {
    if (user) {
      setFullName(user.full_name ?? "")
      setEmail(user.email ?? "")
    }
  }, [user?.id])

  function onSaveProfile(e: React.FormEvent) {
    e.preventDefault()
    setProfileMessage(null)
    // Backend SINF belum menyediakan endpoint PATCH /users/me.
    // Informasikan user dengan jujur, dan arahkan ke alur ganti email
    // via kontak admin / Keycloak.
    setProfileMessage({
      type: "err",
      text: "Backend belum menyediakan endpoint update profil (nama/email). " +
        "Untuk saat ini, perubahan profil hanya bisa lewat admin Keycloak.",
    })
  }

  // ===== Ganti password via OTP (alur yang sudah ada) =====
  const [pwMessage, setPwMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null)

  async function onRequestPasswordReset(e: React.FormEvent) {
    e.preventDefault()
    setPwMessage(null)
    if (!user?.email) return
    try {
      await forgotMut.mutateAsync({ email: user.email })
      setPwMessage({
        type: "ok",
        text: "Kode OTP sudah dikirim ke email Anda. Buka halaman Login lalu pilih 'Lupa Password' untuk memasukkan OTP dan sandi baru.",
      })
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setPwMessage({
          type: "err",
          text: body?.detail ?? body?.message ?? "Gagal mengirim OTP.",
        })
      } else {
        setPwMessage({ type: "err", text: "Gagal mengirim OTP." })
      }
    }
  }

  if (!user) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: appName, href: "/dashboard" }, { label: "Profil" }]}
          title="Profil Pengguna"
        />
        <p className="text-sm text-muted-foreground">Memuat data pengguna…</p>
      </div>
    )
  }

  const initials = initialsOf(user.full_name || user.username)

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: appName, href: "/dashboard" },
          { label: "Profil" },
        ]}
        title="Profil Pengguna"
        description={`Data identitas akun yang sedang login di ${appName}`.trim()}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Identitas (read-only summary) */}
        <Card className="lg:col-span-1">
          <CardHeader className="flex flex-col items-center text-center gap-3 pb-2">
            <Avatar className="h-24 w-24">
              <AvatarFallback className="text-2xl bg-primary text-primary-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div>
              <CardTitle className="text-lg">{user.full_name}</CardTitle>
              <CardDescription>@{user.username}</CardDescription>
            </div>
            <Badge variant="secondary">{user.user_type}</Badge>

            {/* Groups / Roles dari Keycloak Token */}
              <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                {userGroups.length > 0 ? (
                  userGroups.map((group) => (
                    <Badge
                      key={group}
                      variant="outline"
                      className="border-primary/30 bg-primary/5 text-primary text-[11px] font-medium"
                    >
                      {formatGroupName(group)}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground italic">
                    Tidak ada grup/role aktif
                  </span>
                )}
              </div>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            <div>
              <span className="font-medium text-foreground">User ID:</span>{" "}
              <span className="font-mono text-xs break-all">{user.id}</span>
            </div>
            <div>
              <span className="font-medium text-foreground">Email:</span> {user.email}
            </div>
            <div>
              <span className="font-medium text-foreground">Dibuat:</span>{" "}
              {formatEpoch(user.created_at)}
            </div>
            <div>
              <span className="font-medium text-foreground">Diperbarui:</span>{" "}
              {formatEpoch(user.updated_at)}
            </div>
          </CardContent>
        </Card>

        {/* Edit nama & email + Ganti password */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Save className="h-4 w-4" /> Edit Profil
              </CardTitle>
              <CardDescription>
                Username tidak dapat diubah karena merupakan identifier Keycloak.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onSaveProfile} className="space-y-4 max-w-md">
                <div className="space-y-2">
                  <Label htmlFor="p-fullname">Nama Lengkap</Label>
                  <Input
                    id="p-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="p-email">Email</Label>
                  <Input
                    id="p-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="p-username">Username</Label>
                  <Input
                    id="p-username"
                    type="text"
                    value={user.username}
                    readOnly
                    className="bg-muted/40 cursor-not-allowed"
                  />
                </div>
                {profileMessage && (
                  <div
                    className={`rounded-md border px-3 py-2 text-xs ${
                      profileMessage.type === "ok"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300"
                        : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300"
                    }`}
                  >
                    {profileMessage.text}
                  </div>
                )}
                <Button type="submit" disabled>
                  Simpan Perubahan
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" /> Keamanan Akun
              </CardTitle>
              <CardDescription>
                Ganti password dilakukan via OTP yang dikirim ke email Anda.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onRequestPasswordReset} className="space-y-4 max-w-md">
                <div className="space-y-2">
                  <Label>Email Tujuan OTP</Label>
                  <Input
                    type="email"
                    value={user.email}
                    readOnly
                    className="bg-muted/40 cursor-not-allowed"
                  />
                </div>
                {pwMessage && (
                  <div
                    className={`rounded-md border px-3 py-2 text-xs ${
                      pwMessage.type === "ok"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300"
                        : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300"
                    }`}
                  >
                    {pwMessage.text}
                  </div>
                )}
                <Separator />
                <Button type="submit" disabled={forgotMut.isPending} className="gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" />
                  {forgotMut.isPending ? "Mengirim OTP..." : "Kirim OTP Ganti Password"}
                </Button>
                <p className="text-[11px] text-muted-foreground">
                  Setelah menerima OTP, buka halaman{" "}
                  <a href="/reset-password" className="text-blue-600 hover:underline">
                    Reset Password
                  </a>{" "}
                  untuk memasukkan OTP + sandi baru.
                </p>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
