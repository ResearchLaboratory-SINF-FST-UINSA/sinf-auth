import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { zodResolver } from "@hookform/resolvers/zod"
import { Link, useNavigate } from "react-router-dom"
import { AxiosError } from "axios"
import { Check, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/Spinner"
import { OtpInput } from "@/components/auth/OtpInput"
import { PasswordInput } from "@/components/auth/PasswordInput"
import SSOButton from "@/components/auth/SSOButton"
import { useAppName } from "@/components/providers/SettingsProvider"
import {
  useRegister,
  useVerifyOtp,
  useVerifyLink,
  useResendOtp,
  useCheckEmail,
  useCheckUsername,
} from "@/api/hooks"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { useAuthLayoutMeta } from "@/components/layouts/AuthLayoutContext"

const registerSchema = z.object({
  full_name: z.string().min(2, "Nama minimal 2 karakter"),
  username: z.string().min(3, "Username minimal 3 karakter").max(50),
  email: z.string().email("Format email tidak valid"),
  password: z.string().min(8, "Password minimal 8 karakter"),
})

type RegisterFormValues = z.infer<typeof registerSchema>

type Step = "form" | "otp" | "success"

type CheckState = {
  isFetching: boolean
  data?: {
    available: boolean
    reason: "free" | "taken" | "invalid"
    message: string
  }
}

/** Kembalikan kelas border tambahan berdasarkan hasil cek ketersediaan. */
function getFieldBorderClass(schemaError: string | undefined, check: CheckState): string {
  if (schemaError) return "border-red-500 focus-visible:ring-red-500/30"
  if (!check.data || check.data.reason === "invalid") return ""
  if (check.data.available) return "border-emerald-500 focus-visible:ring-emerald-500/30"
  return "border-red-500 focus-visible:ring-red-500/30"
}

/** Icon kecil yang ditampilkan di sisi kanan input. */
function FieldStatusIcon({
  schemaError,
  check,
}: {
  schemaError?: string
  check: CheckState
}) {
  if (schemaError) return null
  if (check.isFetching) {
    return <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
  }
  if (!check.data || check.data.reason === "invalid") return null
  return check.data.available ? (
    <Check className="h-3.5 w-3.5 text-emerald-500" />
  ) : (
    <X className="h-3.5 w-3.5 text-red-500" />
  )
}

export default function RegisterPage() {
  const appName = useAppName()
  useAuthLayoutMeta("Buat Akun", `Daftar untuk mengakses aplikasi ${appName}`)

  const navigate = useNavigate()
  const registerMut = useRegister()
  const verifyMut = useVerifyOtp()
  const verifyLinkMut = useVerifyLink()
  const resendMut = useResendOtp()

  const [step, setStep] = useState<Step>("form")
  const [registeredEmail, setRegisteredEmail] = useState<string>("")
  const [otp, setOtp] = useState("")
  const [serverError, setServerError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: "", username: "", email: "", password: "" },
  })

  const watchedUsername = watch("username") ?? ""
  const watchedEmail = watch("email") ?? ""

  const debouncedUsername = useDebouncedValue(watchedUsername, 1000)
  const debouncedEmail = useDebouncedValue(watchedEmail, 1000)

  const usernameCheck = useCheckUsername(
    debouncedUsername,
    debouncedUsername.length >= 3 && debouncedUsername === watchedUsername,
  )
  const emailCheck = useCheckEmail(
    debouncedEmail,
    debouncedEmail.length >= 5 && debouncedEmail === watchedEmail,
  )

  const handleRegister = async (data: RegisterFormValues) => {
    setServerError(null)
    if (usernameCheck.data?.available === false) {
      setServerError(usernameCheck.data.message ?? "Username sudah dipakai.")
      return
    }
    if (emailCheck.data?.available === false) {
      setServerError(emailCheck.data.message ?? "Email sudah terdaftar.")
      return
    }
    try {
      const res = await registerMut.mutateAsync({
        username: data.username,
        email: data.email,
        password: data.password,
        full_name: data.full_name,
      })
      setRegisteredEmail(data.email)
      setInfoMessage(
        (res.message ?? "Registrasi berhasil.") +
          " Kode OTP / magic link sudah dikirim ke email Anda. Cek juga FOLDER SPAM!",
      )
      setStep("otp")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Registrasi gagal, coba lagi.")
      } else {
        setServerError("Registrasi gagal, coba lagi.")
      }
    }
  }

  const handleVerifyOtp = async () => {
    if (otp.length !== 6) {
      setServerError("Masukkan 6 digit kode OTP.")
      return
    }
    setServerError(null)
    try {
      const res = await verifyMut.mutateAsync({ email: registeredEmail, otp_code: otp })
      setInfoMessage(
        (res.message ?? "Verifikasi berhasil.") +
          (res.assigned_role ? ` Peran: ${res.assigned_role}.` : ""),
      )
      setStep("success")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Kode OTP salah atau kedaluwarsa.")
      } else {
        setServerError("Verifikasi gagal.")
      }
    }
  }

  const handleMagicLink = async (token: string) => {
    setServerError(null)
    try {
      const res = await verifyLinkMut.mutateAsync({ email: registeredEmail, token })
      setInfoMessage(
        (res.message ?? "Verifikasi berhasil.") +
          (res.assigned_role ? ` Peran: ${res.assigned_role}.` : ""),
      )
      setStep("success")
    } catch (err) {
      if (err instanceof AxiosError) {
        const body = err.response?.data as { detail?: string; message?: string } | undefined
        setServerError(body?.detail ?? body?.message ?? "Link verifikasi tidak valid.")
      } else {
        setServerError("Verifikasi gagal.")
      }
    }
  }

  useEffect(() => {
    if (step !== "otp") return
    const params = new URLSearchParams(window.location.search)
    const token = params.get("token")
    const emailFromLink = params.get("email")
    if (token && (emailFromLink ?? registeredEmail)) {
      const useEmail = emailFromLink ?? registeredEmail
      setRegisteredEmail(useEmail)
      handleMagicLink(token)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const handleResend = async () => {
    setServerError(null)
    setInfoMessage(null)
    try {
      const res = await resendMut.mutateAsync({ email: registeredEmail, purpose: "register" })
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

  // === Renders ===

  if (step === "success") {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          {infoMessage ?? "Akun berhasil diaktifkan."}
        </div>
        <p className="text-sm text-muted-foreground text-center">
          Akun Anda sudah aktif. Silakan login untuk melanjutkan.
        </p>
        <Button
          type="button"
          className="w-full"
          onClick={() => navigate("/login", { replace: true })}
        >
          Lanjut ke Login
        </Button>
      </div>
    )
  }

  if (step === "otp") {
    return (
      <div className="space-y-5">
        <div className="text-center text-xs text-muted-foreground">
          Kami mengirim kode OTP ke <span className="font-semibold">{registeredEmail}</span>.
          Masukkan 6 digit kode, atau klik link pada email untuk verifikasi otomatis.Cek juga FOLDER SPAM!.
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
            disabled={verifyMut.isPending}
            helperText="Kode 6 digit dari email Anda."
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
          onClick={handleVerifyOtp}
          disabled={verifyMut.isPending}
        >
          {verifyMut.isPending ? (
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" showDots={false} />
              Memverifikasi...
            </span>
          ) : (
            "Verifikasi"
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
            onClick={() => setStep("form")}
          >
            Ubah data pendaftaran
          </button>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Link verifikasi otomatis akan terdeteksi bila Anda membuka
          halaman ini lewat email.
        </p>

        <div className="text-center">
          <Link
            to="/help/activate"
            className="text-xs text-blue-600 hover:underline"
          >
            Tidak menerima kode? Buka halaman bantuan aktivasi
          </Link>
        </div>
      </div>
    )
  }

  // step === "form"
  const isLoading = registerMut.isPending

  return (
    <>
      <form onSubmit={handleSubmit(handleRegister)} className="space-y-4">
        {/* Nama Lengkap */}
        <div className="space-y-2">
          <Label htmlFor="full_name">Nama Lengkap</Label>
          <Input
            id="full_name"
            type="text"
            placeholder="Umar Abdul Aziz"
            className={errors.full_name ? "border-red-500 focus-visible:ring-red-500/30" : ""}
            {...register("full_name")}
          />
          {errors.full_name && (
            <p className="text-xs text-red-500">{errors.full_name.message}</p>
          )}
        </div>

        {/* Username */}
        <div className="space-y-2">
          <Label htmlFor="username">Username</Label>
          <div className="relative">
            <Input
              id="username"
              type="text"
              placeholder="09010623014"
              autoComplete="username"
              aria-invalid={
                errors.username || usernameCheck.data?.available === false ? true : undefined
              }
              className={`pr-9 transition-colors duration-200 ${getFieldBorderClass(
                errors.username?.message,
                usernameCheck,
              )}`}
              {...register("username")}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
              <FieldStatusIcon
                schemaError={errors.username?.message}
                check={usernameCheck}
              />
            </span>
          </div>
          {errors.username && (
            <p className="text-xs text-red-500">{errors.username.message}</p>
          )}
        </div>

        {/* Email */}
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <div className="relative">
            <Input
              id="email"
              type="email"
              placeholder="09010623014@uinsa.ac.id"
              autoComplete="email"
              aria-invalid={
                errors.email || emailCheck.data?.available === false ? true : undefined
              }
              className={`pr-9 transition-colors duration-200 ${getFieldBorderClass(
                errors.email?.message,
                emailCheck,
              )}`}
              {...register("email")}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
              <FieldStatusIcon
                schemaError={errors.email?.message}
                check={emailCheck}
              />
            </span>
          </div>
          {errors.email && (
            <p className="text-xs text-red-500">{errors.email.message}</p>
          )}
        </div>

        {/* Password */}
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            placeholder="min. 8 karakter"
            autoComplete="new-password"
            className={errors.password ? "border-red-500 focus-visible:ring-red-500/30" : ""}
            {...register("password")}
          />
          {errors.password && (
            <p className="text-xs text-red-500">{errors.password.message}</p>
          )}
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
              Mendaftar...
            </span>
          ) : (
            "Daftar"
          )}
        </Button>
      </form>

      <SSOButton />

      <p className="mt-4 text-center text-sm text-muted-foreground">
        Sudah punya akun?{" "}
        <Link to="/login" className="text-blue-600 hover:underline">
          Masuk
        </Link>
      </p>
    </>
  )
}