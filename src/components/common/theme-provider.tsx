"use client"

import * as React from "react"
import { BookOpenTextIcon, CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export type ThemePreference = "system" | "light" | "dark" | "sepia"
export type ResolvedTheme = "light" | "dark" | "sepia"

export const THEME_STORAGE_KEY = "nifi-theme"
const THEME_EVENT = "nifi-theme-change"

export const THEME_INIT_SCRIPT = `(function(){try{var k=${JSON.stringify(
  THEME_STORAGE_KEY
)};var v=localStorage.getItem(k);var valid=v==="light"||v==="dark"||v==="sepia"||v==="system";var pref=valid?v:"system";var darkMq=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var resolved=pref==="system"?(darkMq?"dark":"light"):pref;var root=document.documentElement;root.setAttribute("data-theme",resolved);root.classList.toggle("dark",resolved==="dark");}catch(e){}})();`

function isThemePreference(value: string | null): value is ThemePreference {
  return (
    value === "system" ||
    value === "light" ||
    value === "dark" ||
    value === "sepia"
  )
}

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system"
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemePreference(raw) ? raw : "system"
  } catch {
    return "system"
  }
}

function resolveThemePreference(pref: ThemePreference): ResolvedTheme {
  if (pref !== "system") return pref
  if (typeof window === "undefined") return "light"
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light"
}

function applyThemeToDom(resolved: ResolvedTheme) {
  if (typeof document === "undefined") return
  const root = document.documentElement
  root.setAttribute("data-theme", resolved)
  root.classList.toggle("dark", resolved === "dark")
}

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {}

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      applyThemeToDom(resolveThemePreference(readStoredPreference()))
      onStoreChange()
    }
  }

  const handleCustom = () => {
    onStoreChange()
  }

  const mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)")
  const handleMedia = () => {
    if (readStoredPreference() === "system") {
      applyThemeToDom(resolveThemePreference("system"))
      onStoreChange()
    }
  }

  window.addEventListener("storage", handleStorage)
  window.addEventListener(THEME_EVENT, handleCustom)
  mediaQuery?.addEventListener("change", handleMedia)

  return () => {
    window.removeEventListener("storage", handleStorage)
    window.removeEventListener(THEME_EVENT, handleCustom)
    mediaQuery?.removeEventListener("change", handleMedia)
  }
}

function getResolvedSnapshot(): ResolvedTheme {
  return resolveThemePreference(readStoredPreference())
}

interface ThemeContextValue {
  theme: ThemePreference
  resolvedTheme: ResolvedTheme
  setTheme: (next: ThemePreference) => void
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = React.useSyncExternalStore<ThemePreference>(
    subscribeTheme,
    readStoredPreference,
    () => "system"
  )

  const resolvedTheme = React.useSyncExternalStore<ResolvedTheme>(
    subscribeTheme,
    getResolvedSnapshot,
    () => "light"
  )

  const setTheme = React.useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
    applyThemeToDom(resolveThemePreference(next))
    window.dispatchEvent(new Event(THEME_EVENT))
  }, [])

  const value = React.useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext)
  if (!ctx) {
    return {
      theme: "system",
      resolvedTheme: "light",
      setTheme: () => {},
    }
  }
  return ctx
}

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference
  labelKey: "theme.system" | "theme.light" | "theme.dark" | "theme.sepia"
  icon: React.ComponentType<{ className?: string }>
}> = [
  { value: "light", labelKey: "theme.light", icon: SunIcon },
  { value: "dark", labelKey: "theme.dark", icon: MoonIcon },
  { value: "sepia", labelKey: "theme.sepia", icon: BookOpenTextIcon },
  { value: "system", labelKey: "theme.system", icon: MonitorIcon },
]

export function ThemeToggle({ showLabel = false }: { showLabel?: boolean }) {
  const { theme, resolvedTheme, setTheme } = useTheme()

  const CurrentIcon =
    resolvedTheme === "dark"
      ? MoonIcon
      : resolvedTheme === "sepia"
        ? BookOpenTextIcon
        : SunIcon

  const buttonLabel = t("nav.themeMenu")

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size={showLabel ? "sm" : "icon"}
              aria-label={buttonLabel}
            >
              <CurrentIcon aria-hidden="true" className="size-4" />
              {showLabel ? (
                <span>{t(`theme.${theme}`)}</span>
              ) : (
                <span className="sr-only">{buttonLabel}</span>
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{buttonLabel}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        {THEME_OPTIONS.map((option) => {
          const Icon = option.icon
          const selected = theme === option.value
          return (
            <DropdownMenuItem
              key={option.value}
              onSelect={() => setTheme(option.value)}
              aria-checked={selected}
              role="menuitemradio"
              className="justify-between gap-3"
            >
              <span className="flex items-center gap-2">
                <Icon className="size-4" aria-hidden="true" />
                <span>{t(option.labelKey)}</span>
              </span>
              {selected ? (
                <CheckIcon className="size-4 text-primary" aria-hidden="true" />
              ) : null}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
