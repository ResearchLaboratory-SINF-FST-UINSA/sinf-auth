import { useEffect, useRef } from "react"

/**
 * Latar belakang berupa grid titik yang bereaksi terhadap posisi kursor.
 * Murni dekoratif (aria-hidden).
 *
 * Optimasi:
 * - Offscreen canvas untuk base layer (di-reuse, hanya resize saat perlu).
 * - pointermove tidak langsung render — hanya simpan posisi terbaru, render di tick RAF.
 * - Container rect di-cache, hanya refresh saat resize/scroll.
 * - globalAlpha代替 string interpolation per dot.
 * - RAF auto-stop setelah IDLE_MS tanpa pergerakan.
 * - ctx { desynchronized: true } untuk latensi render lebih rendah.
 */
const IDLE_MS = 200

export default function MouseDotGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true })
    if (!ctx) return

    const container = canvas.parentElement
    if (!container) return

    const spacing = 28
    const maxDist = 140
    const maxDistSq = maxDist * maxDist
    const baseRadius = 1.1
    const maxRadius = 2.6

    const dots: { x: number; y: number }[] = []
    let width = 0
    let height = 0
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let dotColor = readThemeColor()

    let rectLeft = 0
    let rectTop = 0
    let rectWidth = 0
    let rectHeight = 0

    let mx = -9999
    let my = -9999
    let pendingMx = -9999
    let pendingMy = -9999
    let active = false
    let rafId = 0
    let idleTimer = 0

    const bgCanvas = document.createElement("canvas")
    const bgCtx = bgCanvas.getContext("2d", { alpha: true })
    if (!bgCtx) return

    function readThemeColor() {
      return document.documentElement.classList.contains("dark")
        ? "148, 163, 184"
        : "100, 116, 139"
    }

    const refreshRect = () => {
      const rect = container.getBoundingClientRect()
      rectLeft = rect.left
      rectTop = rect.top
      rectWidth = rect.width
      rectHeight = rect.height
    }

    const buildBackground = () => {
      bgCanvas.width = Math.max(1, Math.floor(rectWidth * dpr))
      bgCanvas.height = Math.max(1, Math.floor(rectHeight * dpr))
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      bgCtx.clearRect(0, 0, rectWidth, rectHeight)
      bgCtx.fillStyle = `rgba(${dotColor}, 0.18)`
      bgCtx.beginPath()
      for (const dot of dots) {
        bgCtx.moveTo(dot.x + baseRadius, dot.y)
        bgCtx.arc(dot.x, dot.y, baseRadius, 0, Math.PI * 2)
      }
      bgCtx.fill()
    }

    const resize = () => {
      refreshRect()
      width = rectWidth
      height = rectHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.floor(width * dpr))
      canvas.height = Math.max(1, Math.floor(height * dpr))
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      dots.length = 0
      const cols = Math.ceil(width / spacing) + 1
      const rows = Math.ceil(height / spacing) + 1
      const offsetX = (width - (cols - 1) * spacing) / 2
      const offsetY = (height - (rows - 1) * spacing) / 2
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          dots.push({ x: offsetX + c * spacing, y: offsetY + r * spacing })
        }
      }

      buildBackground()
      drawFrame()
    }

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(bgCanvas, 0, 0, width, height)

      if (mx < 0 && my < 0) return

      ctx.fillStyle = `rgba(${dotColor}, 1)`
      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i]
        const dx = dot.x - mx
        const dy = dot.y - my
        const distSq = dx * dx + dy * dy
        if (distSq >= maxDistSq) continue

        const t = 1 - Math.sqrt(distSq) / maxDist
        const radius = baseRadius + (maxRadius - baseRadius) * t
        const alpha = 0.18 + 0.55 * t

        ctx.globalAlpha = alpha
        ctx.beginPath()
        ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    const armIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = window.setTimeout(() => {
        active = false
        idleTimer = 0
      }, IDLE_MS)
    }

    const loop = () => {
      if (pendingMx !== mx || pendingMy !== my) {
        mx = pendingMx
        my = pendingMy
      }
      drawFrame()
      rafId = active ? requestAnimationFrame(loop) : 0
    }

    const startLoop = () => {
      if (rafId !== 0 || !active) return
      rafId = requestAnimationFrame(loop)
    }

    const handlePointerMove = (e: PointerEvent) => {
      pendingMx = e.clientX - rectLeft
      pendingMy = e.clientY - rectTop
      if (!active) {
        active = true
        startLoop()
      }
      armIdleTimer()
    }

    const handlePointerLeave = () => {
      pendingMx = -9999
      pendingMy = -9999
      mx = -9999
      my = -9999
      active = false
      if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = 0
      }
      cancelAnimationFrame(rafId)
      rafId = 0
      drawFrame()
    }

    const handleThemeChange = () => {
      dotColor = readThemeColor()
      buildBackground()
      drawFrame()
    }

    resize()

    const ro = new ResizeObserver(() => {
      refreshRect()
      resize()
    })
    ro.observe(container)
    const themeObserver = new MutationObserver(handleThemeChange)
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })
    container.addEventListener("pointermove", handlePointerMove)
    container.addEventListener("pointerleave", handlePointerLeave)
    window.addEventListener("scroll", refreshRect, { passive: true })
    window.addEventListener("resize", refreshRect)

    return () => {
      cancelAnimationFrame(rafId)
      if (idleTimer) clearTimeout(idleTimer)
      ro.disconnect()
      themeObserver.disconnect()
      container.removeEventListener("pointermove", handlePointerMove)
      container.removeEventListener("pointerleave", handlePointerLeave)
      window.removeEventListener("scroll", refreshRect)
      window.removeEventListener("resize", refreshRect)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  )
}
