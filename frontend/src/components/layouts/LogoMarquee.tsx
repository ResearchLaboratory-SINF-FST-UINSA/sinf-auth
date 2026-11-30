interface LogoItem {
  src: string
  alt: string
  /** Dimensi intrinsik untuk mencegah CLS saat lazy load. */
  width: number
  height: number
}

interface LogoMarqueeProps {
  logos?: LogoItem[]
  /** Durasi satu putaran penuh dalam detik. Default 28s. */
  durationSeconds?: number
}

const defaultLogos: LogoItem[] = [
  { src: "https://uinsa.ac.id/wp-content/uploads/2022/01/LOGO-KEMENAG-PNG-1-1-1024x974.png", alt: "", width: 1024, height: 974 },
  { src: "https://uinsa.ac.id/wp-content/uploads/2022/01/Universitas-Islam-negeri-UIN-Sunan-Ampel-Logo-4.png", alt: "UIN Sunan Ampel Surabaya", width: 600, height: 600 },
  { src: "https://uinsa.ac.id/wp-content/uploads/2024/01/BADGE-AKREDITASI-UINSA-100x80.png", alt: "", width: 100, height: 80 },
  { src: "data:image/jpeg;base64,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", alt: "Laboratorium FST UINSA", width: 32, height: 32 },
  { src: "https://uinsa.ac.id/wp-content/uploads/2024/01/BADGE-AKREDITASI-UINSA-100x80.png", alt: "", width: 100, height: 80 },
  { src: "https://uinsa.ac.id/wp-content/uploads/2025/11/sinf-high-resolution-logo-color-on-transparent-background.png", alt: "Sistem Informasi UINSA", width: 800, height: 280 },
]

/**
 * Banner logo kampus nasional & internasional yang berjalan (marquee)
 * dari kiri ke kanan secara looping tanpa henti. Statis (bukan slide
 * interaktif) — murni dekoratif untuk menunjukkan afiliasi/mitra.
 */
export default function LogoMarquee({ logos = defaultLogos, durationSeconds = 28 }: LogoMarqueeProps) {
  // Digandakan agar animasi loop terlihat mulus tanpa jeda/lompatan.
  const track = [...logos, ...logos]

  return (
    <div
      className="relative w-full overflow-hidden py-3 [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]"
      role="group"
      aria-label="Logo kampus mitra, nasional dan internasional"
    >
      <div
        className="flex w-max items-center gap-10 animate-[logo-marquee_var(--marquee-duration)_linear_infinite]"
        style={{ ["--marquee-duration" as string]: `${durationSeconds}s` }}
      >
        {track.map((logo, i) => (
          <img
            key={`${logo.alt}-${i}`}
            src={logo.src}
            alt={logo.alt}
            title={logo.alt}
            width={logo.width}
            height={logo.height}
            className="h-8 w-auto shrink-0 object-contain opacity-70 grayscale transition-opacity duration-200 hover:opacity-100 hover:grayscale-0 dark:invert dark:opacity-60 dark:hover:opacity-90 dark:hover:invert-0"
            draggable={false}
            loading="lazy"
          />
        ))}
      </div>

      <style>{`
        @keyframes logo-marquee {
          from { transform: translateX(0%); }
          to { transform: translateX(-50%); }
        }
        @media (prefers-reduced-motion: reduce) {
          .animate-\\[logo-marquee_var\\(--marquee-duration\\)_linear_infinite\\] {
            animation: none;
          }
        }
      `}</style>
    </div>
  )
}