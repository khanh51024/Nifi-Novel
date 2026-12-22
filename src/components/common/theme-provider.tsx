"use client"

import * as React from "react"
import { BookOpenTextIcon, MoonIcon, SunIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import type { ThemeToggleMenuProps } from "@/components/layout/theme-toggle-menu"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { THEME_STORAGE_KEY } from "@/lib/security/inline-scripts"

export type ThemePreference = "system" | "light" | "dark" | "sepia"
export type ResolvedTheme = "light" | "dark" | "sepia"

export { THEME_STORAGE_KEY }
const THEME_EVENT = "nifi-theme-change"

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

type ThemeToggleMenuComponent = React.ComponentType<ThemeToggleMenuProps>

let themeMenuLoader: Promise<ThemeToggleMenuComponent> | null = null

function loadThemeToggleMenu(): Promise<ThemeToggleMenuComponent> {
  if (!themeMenuLoader) {
    themeMenuLoader = import("@/components/layout/theme-toggle-menu")
      .then((mod) => mod.ThemeToggleMenu)
      .catch((error) => {
        themeMenuLoader = null
        throw error
      })
  }
  return themeMenuLoader
}

export function ThemeToggle({ showLabel = false }: { showLabel?: boolean }) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [ThemeMenu, setThemeMenu] =
    React.useState<ThemeToggleMenuComponent | null>(null)

  const preloadMenu = React.useCallback(() => {
    if (ThemeMenu) return
    void loadThemeToggleMenu()
      .then((Comp) => {
        setThemeMenu(() => Comp)
      })
      .catch(() => {
        // Chunk load failed; loader was reset so the next interaction can retry.
      })
  }, [ThemeMenu])

  const openOrToggleMenu = React.useCallback(
    (forceOpen = false) => {
      if (ThemeMenu) {
        setMenuOpen((prev) => (forceOpen ? true : !prev))
        return
      }
      void loadThemeToggleMenu()
        .then((Comp) => {
          setThemeMenu(() => Comp)
          setMenuOpen(true)
        })
        .catch(() => {
          // Keep trigger interactive for retry.
        })
    },
    [ThemeMenu]
  )

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      openOrToggleMenu(true)
    }
  }

  const CurrentIcon =
    resolvedTheme === "dark"
      ? MoonIcon
      : resolvedTheme === "sepia"
        ? BookOpenTextIcon
        : SunIcon

  const buttonLabel = t("nav.themeMenu")

  return (
    <span className="relative inline-flex">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="outline"
            size={showLabel ? "sm" : "icon"}
            aria-label={buttonLabel}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onPointerEnter={preloadMenu}
            onFocus={preloadMenu}
            onTouchStart={preloadMenu}
            onClick={() => openOrToggleMenu(false)}
            onKeyDown={handleTriggerKeyDown}
          >
            <CurrentIcon aria-hidden="true" className="size-4" />
            {showLabel ? (
              <span>{t(`theme.${theme}`)}</span>
            ) : (
              <span className="sr-only">{buttonLabel}</span>
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{buttonLabel}</TooltipContent>
      </Tooltip>
      {ThemeMenu ? (
        <ThemeMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          theme={theme}
          onSelectTheme={setTheme}
          returnFocusToRef={triggerRef}
        />
      ) : null}
    </span>
  )
}
