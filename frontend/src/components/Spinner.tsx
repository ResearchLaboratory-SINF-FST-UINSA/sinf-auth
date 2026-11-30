import { cn } from "@/lib/utils"
import { useState, useEffect } from "react"
import { useAppLogo } from "@/components/providers/SettingsProvider"

export interface SpinnerProps {
  size?: "sm" | "md" | "lg" | "xl"
  label?: string
  className?: string
  showDots?: boolean
  src?: string
  isLoading?: boolean
  minDuration?: number
}

const sizeMap = {
  sm: 40,
  md: 80,
  lg: 120,
  xl: 160,
}

const BRAND = "#1EBBD6"
const FALLBACK_SPINNER_URL =
  "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/google.svg"

export function Spinner({
  size = "md",
  label,
  className,
  showDots = true,
  isLoading = true,
  minDuration = 3000,
}: SpinnerProps) {
  const appLogo = useAppLogo()
  // Prioritas: props src -> useAppLogo() -> fallback default URL
  const spinnerSrc = appLogo || FALLBACK_SPINNER_URL

  const [visible, setVisible] = useState(isLoading)
  const s = sizeMap[size]

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>

    if (isLoading) {
      setVisible(true)
    } else {
      timer = setTimeout(() => {
        setVisible(false)
      }, minDuration)
    }

    return () => clearTimeout(timer)
  }, [isLoading, minDuration])

  if (!visible) return null

  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <style>{`
        @keyframes og-custom-spinner {
          0%, 100% {
            transform: translateY(0) scale(0.96);
            opacity: 0.6;
          }
          50% {
            transform: translateY(-6px) scale(1.04);
            opacity: 1;
          }
        }

        @keyframes og-pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }

        @keyframes og-dot-blink {
          0%, 80%, 100% { transform: scale(0); opacity: 0.3; }
          40% { transform: scale(1); opacity: 1; }
        }

        .og-external-spinner {
          animation: og-custom-spinner 1.6s ease-in-out infinite;
        }

        .og-spinner-dots span {
          width: 7px;
          height: 7px;
          background-color: ${BRAND};
          border-radius: 50%;
          display: inline-block;
          animation: og-dot-blink 1.4s infinite ease-in-out both;
        }
        .og-spinner-dots span:nth-child(1) { animation-delay: -0.32s; }
        .og-spinner-dots span:nth-child(2) { animation-delay: -0.16s; }
        .og-spinner-dots span:nth-child(3) { animation-delay: 0s; }
      `}</style>

      <img
        src={spinnerSrc}
        alt="Loading..."
        width={s}
        height={s}
        className="og-external-spinner object-contain select-none pointer-events-none"
        style={{ width: `${s}px`, height: `${s}px` }}
      />

      {showDots && (
        <div className="og-spinner-dots flex items-center gap-1.5 h-2.5">
          <span />
          <span />
          <span />
        </div>
      )}

      {label && (
        <p
          className="text-sm font-semibold tracking-wider"
          style={{ color: BRAND, animation: "og-pulse 1.2s ease-in-out infinite" }}
        >
          {label}
        </p>
      )}
    </div>
  )
}