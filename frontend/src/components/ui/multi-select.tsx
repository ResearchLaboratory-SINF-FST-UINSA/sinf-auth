/**
 * @components/ui/multi-select
 *
 * Multi-select dengan chip — untuk memilih beberapa item dari daftar
 * panjang. Porntir yang terpilih tampil sebagai chip yang bisa dihapus,
 * dan daftar pilihan bisa dicari lewat kotak pencarian.
 *
 * `allowCustom` mengizinkan nilai di luar daftar (mis. target pengguna
 * custom) — nilainya ditambahkan apa adanya.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Loader2, Plus, Search, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { FloatingPanel } from "@/components/ui/floating-panel"
import { cn } from "@/lib/utils"

export interface MultiSelectOption {
  value: string
  label: string
}

interface MultiSelectProps {
  value: string[]
  onChange: (next: string[]) => void
  options: MultiSelectOption[]
  placeholder?: string
  emptyText?: string
  loading?: boolean
  /** Izinkan menambah nilai di luar daftar. */
  allowCustom?: boolean
  /** Dipanggil saat teks pencarian berubah (untuk pencarian di server). */
  onSearch?: (query: string) => void
  className?: string
}

export function MultiSelect({
  value,
  onChange,
  options,
  placeholder = "Cari dan pilih…",
  emptyText = "Tidak ada hasil.",
  loading = false,
  allowCustom = false,
  onSearch,
  className,
}: MultiSelectProps) {
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(term) ||
        o.value.toLowerCase().includes(term),
    )
  }, [options, query])

  const canAddCustom =
    allowCustom &&
    query.trim().length > 0 &&
    !options.some((o) => o.value.toLowerCase() === query.trim().toLowerCase())

  useEffect(() => {
    if (!open) return
    function onClickOutside(event: MouseEvent) {
      const target = event.target as Node
      if (containerRef.current?.contains(target)) return
      if (panelRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener("mousedown", onClickOutside)
    return () => document.removeEventListener("mousedown", onClickOutside)
  }, [open])

  function toggle(item: string) {
    onChange(
      value.includes(item)
        ? value.filter((v) => v !== item)
        : [...value, item],
    )
  }

  function addCustom(item: string) {
    const trimmed = item.trim()
    if (!trimmed || value.includes(trimmed)) return
    onChange([...value, trimmed])
    setQuery("")
  }

  const labels = new Map(options.map((o) => [o.value, o.label]))

  return (
    <div ref={containerRef} className={cn("space-y-2", className)}>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((item) => (
            <Badge key={item} variant="secondary" className="gap-1">
              {labels.get(item) ?? item}
              <button
                type="button"
                aria-label={`Hapus ${item}`}
                onClick={() => toggle(item)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
            onSearch?.(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false)
            if (e.key === "Enter" && canAddCustom) {
              e.preventDefault()
              addCustom(query)
            }
          }}
          className="pl-7"
        />
      </div>

      {open && (
        <FloatingPanel open={open} anchor={inputRef.current} panelRef={panelRef}>
          {loading && (
            <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Memuat…
            </p>
          )}
          {!loading && filtered.length === 0 && !canAddCustom && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{emptyText}</p>
          )}
          {!loading &&
            filtered.map((option) => {
            const active = value.includes(option.value)
              return (
                <button
                  key={option.value}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle(option.value)}
                >
                  <Check
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      active ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="truncate">{option.label}</span>
                </button>
              )
            })}
          {canAddCustom && (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => addCustom(query)}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Tambah &quot;{query.trim()}&quot;</span>
            </button>
          )}
        </FloatingPanel>
      )}
    </div>
  )
}
