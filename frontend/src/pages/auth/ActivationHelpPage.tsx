import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { zodResolver } from "@hookform/resolvers/zod"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { AxiosError } from "axios"
import { ArrowLeft, MailQuestion, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAppName } from "@/components/providers/SettingsProvider"
import { Spinner } from "@/components/Spinner"
import { OtpInput } from "@/components/auth/OtpInput"
import { useVerifyOtp, useResendOtp } from "@/api/hooks"
import { useAuthLayoutMeta } from "@/components/layouts/AuthLayoutContext"

/**
 * Halaman bantuan untuk aktivasi akun:
 *  - User yang sudah mendaftar tapi belum terima / kehilangan OTP bisa
 *    membuka halaman ini langsung (mis. lewat link email "Tidak menerima
 *    kode?") dan memasukkan email + kode baru.
 *  - Tersedia juga tombol "Kirim ulang kode" yang memanggil
 *    POST /api/auth/resend-otp.
 *  - Magic link (?token=...&email=...) juga dideteksi — langsung submit
 *    ke verify-otp tanpa harus ketik kode manual.
 *
 * Halaman ini publik, dibungkus AuthLayoutRoute di App.tsx.
 */

const helpSchema = z.object({
  email: z.string().email("Format email tidak valid"),
})

type HelpFormValues = z.infer<typeof helpSchema>

export default function ActivationHelpPage() {
  const appName = useAppName()
  useAuthLayoutMeta(
    "Bantuan Aktivasi",
    "Tidak menerima kode OTP? Masukkan email Anda untuk mengirim ulang atau ketik kode verifikasi. Cek juga FOLDER SPAM!",
  )

  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const verifyMut = useVerifyOtp()
  const resendMut = useResendOtp()

  const [otp, setOtp] = useState("")
  const [serverError, setServerError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0) // detik sebelum resend bisa ditekan lagi

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<HelpFormValues>({
    resolver: zodResolver(helpSchema),
    defaultValues: { email: searchParams.get("email") ?? "" },
  })

  // Prefill email dari query string atau dari magic-link.
  useEffect(() => {
    const fromQuery = searchParams.get("email")
    if (fromQuery) setValue("email", fromQuery)
  }, [searchParams, setValue])

  // Magic link (?token=...&email=...) — auto-submit ke verify-otp
  // dengan otp_code = token. Konsisten dengan RegisterPage.
  useEffect(() => {
    const token = searchParams.get("token")
    const emailFromLink = searchParams.get("email")
    if (token && emailFromLink) {
      setValue("email", emailFromLink)
      // Tunda sedikit agar setValue selesai sebelum panggil.
      handleVerify({ email: emailFromLink, otpCode: token })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cooldown resend supaya user tidak spam tombol.
  useEffect(() => {
    if (resendCooldown <= 0) return
    const t = setInterval(() => {
      setResendCooldown((s) => (s > 0 ? s - 1 : 0))
    }, 1000)
    return () => clearInterval(t)
  }, [resendCooldown])

  const handleVerify = async (vars: { email: string; otpCode: string }) => {
    setServerError(null)
    try {
      const res = await verifyMut.mutateAsync({ email: vars.email, otp_code: vars.otpCode })
      setInfoMessage(
        (res.message ?? "Verifikasi berhasil.") +
          (res.assigned_role ? ` Peran: ${res.assigned_role}.` : ""),
      )
      // Setelah berhasil, redirect ke login dalam 1.5 detik.
      setTimeout(() => navigate("/login", { replace: true }), 1500)
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Kode OTP salah atau kedaluwarsa.")
      } else {
        setServerError("Verifikasi gagal.")
      }
    }
  }

  const onSubmitVerify = async (data: HelpFormValues) => {
    if (otp.length !== 6) {
      setServerError("Masukkan 6 digit kode OTP.")
      return
    }
    await handleVerify({ email: data.email, otpCode: otp })
  }

  const handleResend = async (data: HelpFormValues) => {
    setServerError(null)
    setInfoMessage(null)
    try {
      const res = await resendMut.mutateAsync({ email: data.email, purpose: "register" })
      setInfoMessage(res.message ?? "Kode baru telah dikirim ke email Anda. Cek juga folder spam email")
      setResendCooldown(60) // 60 detik cooldown supaya user tidak spam
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Gagal mengirim ulang kode.")
      } else {
        setServerError("Gagal mengirim ulang kode.")
      }
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <MailQuestion className="h-4 w-4" />
        <span>Pusat bantuan aktivasi akun {appName}</span>
      </div>

      {infoMessage && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          {infoMessage}
        </div>
      )}

      {serverError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmitVerify)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email Pendaftaran</Label>
          <Input
            id="email"
            type="email"
            placeholder="09010623014@uinsa.ac.id"
            autoComplete="email"
            {...register("email")}
          />
          {errors.email && <p className="text-xs text-red-500">{errors.email.message}</p>}
          <p className="text-[11px] text-muted-foreground">
            Pastikan email sama dengan yang Anda gunakan saat pendaftaran.
          </p>
        </div>

        <div className="space-y-2">
          <Label>Kode Verifikasi</Label>
          <OtpInput
            value={otp}
            onChange={setOtp}
            disabled={verifyMut.isPending}
            helperText="6 digit kode dari email Anda."
          />
        </div>

        <Button type="submit" className="w-full" disabled={verifyMut.isPending}>
          {verifyMut.isPending ? (
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" showDots={false} />
              Memverifikasi...
            </span>
          ) : (
            "Aktifkan Akun"
          )}
        </Button>
      </form>

      <div className="relative">
        <div className="absolute inset-0 flex items-center" aria-hidden>
          <div className="w-full border-t border-border/60" />
        </div>
        <div className="relative flex justify-center text-[11px] uppercase tracking-wide">
          <span className="bg-card px-2 text-muted-foreground">atau</span>
        </div>
      </div>

      <div className="rounded-md border bg-muted/30 px-4 py-3 text-xs space-y-2">
        <p className="font-medium">Belum menerima kode?</p>
        <p className="text-muted-foreground">
          Tekan tombol di bawah untuk mengirim ulang kode aktivasi ke email Anda.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1"
          disabled={resendMut.isPending || resendCooldown > 0}
          onClick={handleSubmit(handleResend)}
        >
          {resendMut.isPending ? (
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" showDots={false} />
              Mengirim...
            </span>
          ) : resendCooldown > 0 ? (
            `Kirim ulang (${resendCooldown}s)`
          ) : (
            <>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Kirim ulang kode
            </>
          )}
        </Button>
      </div>

      <div className="flex items-center justify-between text-xs pt-2 border-t border-border/60">
        <Link to="/login" className="inline-flex items-center gap-1 text-blue-600 hover:underline">
          <ArrowLeft className="h-3 w-3" /> Kembali ke Login
        </Link>
        <Link to="/register" className="text-muted-foreground hover:text-foreground">
          Daftar akun baru
        </Link>
      </div>
    </div>
  )
}
