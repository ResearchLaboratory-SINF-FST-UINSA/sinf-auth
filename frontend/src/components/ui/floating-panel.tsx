/**
 * @components/ui/floating-panel
 *
 * Panel dropdown yang dirender lewat portal ke `document.body`.
 *
 * Card di aplikasi ini memakai `overflow-hidden`, jadi dropdown yang
 * diposisikan di dalam card akan terpotong. Portal dengan posisi
 * `fixed` menghindari pemotongan itu.
 */

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"

interface FloatingPanelProps {
  open: boolean
  /** Elemen yang jadi acuan posisi panel. */
  anchor: HTMLElement | null
  children: ReactNode
  className?: string
  /** Jarak minimal dari tepi viewport. */
  margin?: number
  /** Ref panel — dipakai untuk mendeteksi klik di dalam panel. */
  panelRef?: React.RefObject<HTMLDivElement | null>
}

export function FloatingPanel({
  open,
  anchor,
  children,
  className,
  margin = 8,
  panelRef,
}: FloatingPanelProps) {
  const id = useId()
  const [style, setStyle] = useState<React.CSSProperties>({
    position: "fixed",
    visibility: "hidden",
  })
  const localRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    if (!open || !anchor) return

    function update() {
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const panel = localRef.current
      const height = panel?.offsetHeight ?? 0
      const spaceBelow = window.innerHeight - rect.bottom - margin
      const top =
        spaceBelow < height && rect.top > height + margin
          ? Math.max(margin, rect.top - height - 4)
          : rect.bottom + 4
      setStyle({
        position: "fixed",
        left: Math.max(margin, rect.left),
        top,
        width: rect.width,
        maxHeight: Math.max(160, window.innerHeight - top - margin),
        zIndex: 9999,
        visibility: "visible",
      })
    }

    update()
    window.addEventListener("scroll", update, true)
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", update, true)
      window.removeEventListener("resize", update)
    }
  }, [open, anchor, margin, children])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setStyle((s) => ({ ...s, visibility: "hidden" }))
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  if (!open) return null
  if (typeof document === "undefined") return null

  return createPortal(
    <div
      id={id}
      ref={(node) => {
        localRef.current = node
        if (panelRef) panelRef.current = node
      }}
      style={style}
      className={
        className ??
        "overflow-auto rounded-lg border border-border bg-popover p-1 shadow-md"
      }
    >
      {children}
    </div>,
    document.body,
  )
}
