import { useEffect, useRef, useState } from "react"

interface OtpInputProps {
  /** Nilai OTP saat ini, 6 digit. */
  value: string
  /** Dipanggil ketika user mengetik/ paste. */
  onChange: (next: string) => void
  /** Nonaktifkan input (mis. sedang loading). */
  disabled?: boolean
  /** Beri tahu parent kalau input ke-0 auto-focus (untuk mode autofocus). */
  autoFocusFirst?: boolean
  /** Pesan bantuan di bawah kolom. */
  helperText?: string
}

/**
 * 6-digit OTP input dengan auto-advance, backspace mundur, dan paste
 * untuk 6 digit sekaligus. Dipakai oleh halaman register & reset
 * password untuk verifikasi email.
 */
export function OtpInput({
  value,
  onChange,
  disabled = false,
  autoFocusFirst = true,
  helperText,
}: OtpInputProps) {
  const digits = (value.padEnd(6, " ")).split("").slice(0, 6)
  const [local, setLocal] = useState<string[]>(digits)
  const refs = useRef<Array<HTMLInputElement | null>>([])

  // Sinkronkan prop value → local hanya saat value berubah dari luar.
  useEffect(() => {
    const fromValue = value.padEnd(6, " ").split("").slice(0, 6)
    setLocal(fromValue.map((c) => (c === " " ? "" : c)))
  }, [value])

  const setDigit = (idx: number, ch: string) => {
    setLocal((prev) => {
      const next = [...prev]
      next[idx] = ch
      const joined = next.join("").replace(/ /g, "")
      onChange(joined)
      return next
    })
    if (ch && idx < 5) refs.current[idx + 1]?.focus()
  }

  const onKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !local[idx] && idx > 0) {
      refs.current[idx - 1]?.focus()
    }
  }

  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6)
    if (!text) return
    const next = ["", "", "", "", "", ""]
    for (let i = 0; i < text.length; i++) next[i] = text[i]
    setLocal(next)
    onChange(text)
    refs.current[Math.min(text.length, 5)]?.focus()
  }

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-1.5" onPaste={onPaste}>
        {local.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="text"
            inputMode="numeric"
            maxLength={1}
            disabled={disabled}
            autoFocus={autoFocusFirst && i === 0}
            value={d}
            onChange={(e) => {
              const clean = e.target.value.replace(/\D/g, "").slice(0, 1)
              setDigit(i, clean)
            }}
            onKeyDown={(e) => onKeyDown(i, e)}
            className="h-12 w-10 text-center text-lg font-semibold rounded-md border border-input bg-background focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all disabled:opacity-60"
          />
        ))}
      </div>
      {helperText && (
        <p className="text-[11px] text-muted-foreground">{helperText}</p>
      )}
    </div>
  )
}
