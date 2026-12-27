/**
 * @components/ui/search-combobox
 *
 * Combobox searchable — input teks dengan daftar pilihan yang difilter
 * saat mengetik. Dipakai untuk pilihan yang jumlahnya banyak (kode MK,
 * dosen pembimbing, role kredensial demo) supaya tidak perlu scroll di
 * dalam dropdown native.
 *
 * Nilai di luar daftar tetap bisa dipilih bila `allowCustom` aktif —
 * pilihannya disimpan apa adanya sebagai nilai.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Loader2, Plus, Search, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { FloatingPanel } from "@/components/ui/floating-panel"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export interface ComboboxOption {
  value: string
  label: string
  description?: string
}

interface SearchComboboxProps {
  id?: string
  value: string | null
  onChange: (value: string | null) => void
  options: ComboboxOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  loading?: boolean
  /** Izinkan memilih nilai yang tidak ada di daftar. */
  allowCustom?: boolean
  /** Dipanggil saat teks pencarian berubah (untuk pencarian di server). */
  onSearch?: (query: string) => void
  disabled?: boolean
  className?: string
}

export function SearchCombobox({
  id,
  value,
  onChange,
  options,
  placeholder = "— Pilih —",
  searchPlaceholder = "Ketik untuk mencari…",
  emptyText = "Tidak ada hasil.",
  loading = false,
  allowCustom = false,
  onSearch,
  disabled = false,
  className,
}: SearchComboboxProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  )

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(term) ||
        o.value.toLowerCase().includes(term) ||
        (o.description ?? "").toLowerCase().includes(term),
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

  function handleSearch(next: string) {
    setQuery(next)
    setOpen(true)
    onSearch?.(next)
  }

  function pick(next: string) {
    onChange(next)
    setQuery("")
    setOpen(false)
  }

  function clear() {
    onChange(null)
    setQuery("")
    setOpen(false)
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          ref={inputRef}
          disabled={disabled}
          value={open ? query : (selected?.label ?? query)}
          placeholder={open ? searchPlaceholder : placeholder}
          onFocus={() => {
            setOpen(true)
            setQuery("")
          }}
          onChange={(e) => handleSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false)
            if (e.key === "Enter" && canAddCustom) {
              e.preventDefault()
              pick(query.trim())
            }
          }}
          className="pr-8 pl-7"
        />
        {(selected || query) && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-1/2 right-0 h-7 w-7 -translate-y-1/2"
            onClick={clear}
            aria-label="Kosongkan"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {open && !disabled && (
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
            filtered.map((option) => (
              <button
                key={option.value}
                type="button"
                className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(option.value)}
              >
                <Check
                  className={cn(
                    "mt-0.5 h-3.5 w-3.5 shrink-0",
                    option.value === value
                      ? "opacity-100"
                      : "opacity-0",
                  )}
                />
                <span className="min-w-0">
                  <span className="block truncate">{option.label}</span>
                  {option.description && (
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </span>
              </button>
            ))}
          {canAddCustom && (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(query.trim())}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                Tambah &quot;{query.trim()}&quot; sebagai nilai baru
              </span>
            </button>
          )}
        </FloatingPanel>
      )}
    </div>
  )
}
