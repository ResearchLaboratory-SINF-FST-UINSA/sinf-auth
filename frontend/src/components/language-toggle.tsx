import { Globe, Check } from "lucide-react"
import { useLanguage } from "@/components/providers/language-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export function LanguageToggle({ isCollapsed = false }: { isCollapsed?: boolean }) {
  const { language, setLanguage } = useLanguage()

  const handleSelect = (lang: "id" | "en") => {
    setLanguage(lang)
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`w-full flex items-center rounded-lg text-xs font-medium transition-colors border border-transparent hover:border-zinc-200 dark:hover:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-zinc-700 dark:text-zinc-300 ${
            isCollapsed ? "h-9 justify-center px-0" : "h-9 justify-start px-2.5 gap-2.5"
          }`}
          title="Ganti Bahasa / Change Language"
        >
          <Globe className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
          {!isCollapsed && (
            <span className="truncate flex-1 text-left">
              {language === "id" ? "Bahasa Indonesia" : "English (US)"}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side={isCollapsed ? "right" : "top"}
        align="start"
        className="w-48 mb-1.5 z-[100]"
      >
        <DropdownMenuItem
          onMouseDown={(e) => {
            e.preventDefault()
            handleSelect("id")
          }}
          onSelect={() => handleSelect("id")}
          className="flex items-center justify-between cursor-pointer text-xs select-none"
        >
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[11px] bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
              ID
            </span>
            <span>Bahasa Indonesia</span>
          </div>
          {language === "id" && <Check className="h-3.5 w-3.5 text-primary" />}
        </DropdownMenuItem>

        <DropdownMenuItem
          onMouseDown={(e) => {
            e.preventDefault()
            handleSelect("en")
          }}
          onSelect={() => handleSelect("en")}
          className="flex items-center justify-between cursor-pointer text-xs select-none"
        >
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[11px] bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
              EN
            </span>
            <span>English</span>
          </div>
          {language === "en" && <Check className="h-3.5 w-3.5 text-primary" />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}