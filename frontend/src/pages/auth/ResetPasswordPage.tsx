import { useEffect, useState } from "react"
import { z } from "zod"
import { zodResolver } from "@hookform/resolvers/zod"
import { AxiosError } from "axios"
import { Link, useNavigate } from "react-router-dom"
import { useForm } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/Spinner"
import { OtpInput } from "@/components/auth/OtpInput"
import { useAuthLayoutMeta } from "@/components/layouts/AuthLayoutContext"
import {
  useForgotPassword,
  useLogin,
  useResetPassword,
  useResendOtp,
  useVerifyLink,
} from "@/api/hooks"

/**
 * Reset Password — semua langkah ada di satu halaman:
 *   1. Input email → minta OTP.
 *   2. Input OTP + password baru (atau klik magic link).
 *   3. Auto-login dengan password baru.
 *
 * Backend SINF:
 *   POST /api/auth/password/forgot → { message }
 *   POST /api/auth/password/reset  → { message }   (OTP + new_password)
 */
type Step = "request" | "reset" | "done"

export default function ResetPasswordPage() {
  useAuthLayoutMeta("Reset Password", "Masukkan email Anda untuk mengatur ulang sandi.")

  const navigate = useNavigate()
  const forgotMut = useForgotPassword()
  const resetMut = useResetPassword()
  const loginMut = useLogin()
  const verifyLinkMut = useVerifyLink()
  const resendMut = useResendOtp()

  const [step, setStep] = useState<Step>("request")
  const [email, setEmail] = useState("")
  const [otp, setOtp] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [serverError, setServerError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)

  // Schema inline — tidak butuh react-hook-form di step 2/3 (satu input
  // per field). Pakai validator manual saja.
  const requestSchema = z.object({
    email: z.string().email("Format email tidak valid"),
  })
  type RequestValues = z.infer<typeof requestSchema>

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RequestValues>({
    resolver: zodResolver(requestSchema),
    defaultValues: { email: "" },
  })

  const handleRequest = async (data: RequestValues) => {
    setServerError(null)
    try {
      const res = await forgotMut.mutateAsync({ email: data.email })
      setEmail(data.email)
      setInfoMessage(
        (res.message ?? "OTP sudah dikirim.") + " Cek inbox/spam Anda.",
      )
      setStep("reset")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Gagal mengirim OTP.")
      } else {
        setServerError("Gagal mengirim OTP.")
      }
    }
  }

  const submitReset = async () => {
    setServerError(null)
    if (otp.length !== 6) {
      setServerError("Masukkan 6 digit kode OTP.")
      return
    }
    if (newPassword.length < 8) {
      setServerError("Password baru minimal 8 karakter.")
      return
    }
    if (newPassword !== confirmPassword) {
      setServerError("Konfirmasi password tidak cocok.")
      return
    }
    try {
      await resetMut.mutateAsync({
        email,
        otp_code: otp,
        new_password: newPassword,
      })
      setInfoMessage("Password berhasil diperbarui.")
      setStep("done")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Reset password gagal.")
      } else {
        setServerError("Reset password gagal.")
      }
    }
  }

  const handleMagicLink = async (token: string) => {
    setServerError(null)
    try {
      await verifyLinkMut.mutateAsync({ email, token })
      // Magic link hanya memverifikasi OTP; user tetap harus isi
      // password baru di step yang sama.
      setInfoMessage(
        "Link berhasil diverifikasi. Silakan isi password baru di bawah.",
      )
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Link verifikasi tidak valid.")
      } else {
        setServerError("Verifikasi link gagal.")
      }
    }
  }

  // Auto-handle magic link pada saat masuk step reset.
  useEffect(() => {
    if (step !== "reset") return
    const params = new URLSearchParams(window.location.search)
    const token = params.get("token")
    const emailFromLink = params.get("email")
    if (token) {
      const useEmail = emailFromLink ?? email
      if (useEmail) setEmail(useEmail)
      handleMagicLink(token)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const handleResend = async () => {
    setServerError(null)
    setInfoMessage(null)
    try {
      const res = await resendMut.mutateAsync({ email, purpose: "reset" })
      setInfoMessage(res.message ?? "OTP baru telah dikirim.")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Gagal mengirim ulang OTP.")
      } else {
        setServerError("Gagal mengirim ulang OTP.")
      }
    }
  }

  // ===== Renders =====

  if (step === "done") {
    return (
      <DoneStep
        email={email}
        password={newPassword}
        loginMut={loginMut}
        onGotoLogin={() => navigate("/login", { replace: true })}
      />
    )
  }

  if (step === "reset") {
    return (
      <div className="space-y-5">
        <div className="text-center text-xs text-muted-foreground">
          Kami mengirim kode OTP ke <span className="font-semibold">{email}</span>.
          Masukkan 6 digit kode atau klik link di email.
        </div>

        {infoMessage && (
          <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-700 dark:border-sky-900/40 dark:bg-sky-950/30 dark:text-sky-300">
            {infoMessage}
          </div>
        )}

        <div className="space-y-2">
          <Label>Kode OTP</Label>
          <OtpInput
            value={otp}
            onChange={setOtp}
            disabled={resetMut.isPending}
            helperText="Kode 6 digit dari email Anda."
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="new_password">Password Baru</Label>
          <Input
            id="new_password"
            type="password"
            placeholder="min. 8 karakter"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm_password">Konfirmasi Password Baru</Label>
          <Input
            id="confirm_password"
            type="password"
            placeholder="ulangi password baru"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        {serverError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {serverError}
          </div>
        )}

        <Button
          type="button"
          className="w-full"
          onClick={submitReset}
          disabled={resetMut.isPending}
        >
          {resetMut.isPending ? (
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" showDots={false} />
              Menyimpan...
            </span>
          ) : (
            "Reset Password"
          )}
        </Button>

        <div className="flex items-center justify-between text-xs">
          <button
            type="button"
            className="text-blue-600 hover:underline disabled:opacity-50"
            onClick={handleResend}
            disabled={resendMut.isPending}
          >
            Kirim ulang OTP
          </button>
          <button
            type="button"
            className="text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
            onClick={() => setStep("request")}
          >
            Ganti email
          </button>
        </div>
      </div>
    )
  }

  // step === "request"
  const isLoading = forgotMut.isPending
  return (
    <>
      <form onSubmit={handleSubmit(handleRequest)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email Terdaftar</Label>
          <Input id="email" type="email" placeholder="09010623014@uinsa.ac.id" {...register("email")} />
          {errors.email && <p className="text-xs text-red-500">{errors.email.message}</p>}
        </div>
        {serverError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {serverError}
          </div>
        )}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? (
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" showDots={false} />
              Mengirim OTP...
            </span>
          ) : (
            "Kirim OTP Reset"
          )}
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-muted-foreground">
        Ingat password? <Link to="/login" className="text-blue-600 hover:underline">Kembali ke Login</Link>
      </p>
    </>
  )
}

function DoneStep({
  email,
  password,
  loginMut,
  onGotoLogin,
}: {
  email: string
  password: string
  loginMut: ReturnType<typeof useLogin>
  onGotoLogin: () => void
}) {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  const tryAutoLogin = async () => {
    setError(null)
    try {
      await loginMut.mutateAsync({ identifier: email, password })
      navigate("/dashboard", { replace: true })
    } catch {
      setError("Auto-login gagal. Silakan login manual.")
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
        Password berhasil diperbarui.
      </div>
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onGotoLogin}
          disabled={loginMut.isPending}
        >
          Login Manual
        </Button>
        <Button type="button" onClick={tryAutoLogin} disabled={loginMut.isPending}>
          {loginMut.isPending ? (
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" showDots={false} />
              Login...
            </span>
          ) : (
            "Login Otomatis"
          )}
        </Button>
      </div>
    </div>
  )
}
