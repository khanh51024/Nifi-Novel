"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { cn } from "cn"
import { BookOpenIcon, MenuIcon } from "lucide-react"

import { SearchInput } from "@/components/common/search-input"
import { ThemeToggle } from "@/components/common/theme-provider"
import { t } from "@/components/i18n/t"
import type { MobileNavSheetProps } from "@/components/layout/mobile-nav-sheet"
import { isReaderChapterPath } from "@/components/layout/reader-route"
import { Button } from "@/components/ui/button"

type MobileNavSheetComponent = React.ComponentType<MobileNavSheetProps>

let mobileSheetLoader: Promise<MobileNavSheetComponent> | null = null

function loadMobileNavSheet(): Promise<MobileNavSheetComponent> {
  if (!mobileSheetLoader) {
    mobileSheetLoader = import("@/components/layout/mobile-nav-sheet")
      .then((mod) => mod.MobileNavSheet)
      .catch((error) => {
        mobileSheetLoader = null
        throw error
      })
  }
  return mobileSheetLoader
}

const NAV_ITEMS = [
  { href: "/", labelKey: "nav.home" as const },
  { href: "/tim-kiem", labelKey: "nav.explore" as const },
  { href: "/xep-hang", labelKey: "nav.rankings" as const },
]

function HeaderBrandLinkFallback() {
  return (
    <Link
      href="/"
      prefetch={false}
      className="inline-flex min-h-9 items-center gap-2 rounded-md px-1 text-base font-bold tracking-tight text-foreground transition-colors hover:text-primary"
    >
      <BookOpenIcon aria-hidden="true" className="size-5 text-primary" />
      <span>{t("app.name")}</span>
    </Link>
  )
}

function HeaderBrandLink() {
  const pathname = usePathname()
  const disablePrefetch = isReaderChapterPath(pathname)

  return (
    <Link
      href="/"
      prefetch={disablePrefetch ? false : undefined}
      className="inline-flex min-h-9 items-center gap-2 rounded-md px-1 text-base font-bold tracking-tight text-foreground transition-colors hover:text-primary"
    >
      <BookOpenIcon aria-hidden="true" className="size-5 text-primary" />
      <span>{t("app.name")}</span>
    </Link>
  )
}

function HeaderNavFallback({
  variant,
  onNavigate,
}: {
  variant: "desktop" | "mobile"
  onNavigate?: () => void
}) {
  const isDesktop = variant === "desktop"
  return (
    <nav
      aria-label={t("nav.mainNavLabel")}
      className={
        isDesktop ? "hidden items-center gap-1 md:flex" : "flex flex-col gap-1"
      }
    >
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={item.href === "/" ? false : undefined}
          onClick={onNavigate}
          className={
            isDesktop
              ? "inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              : "flex min-h-10 items-center rounded-md px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          }
        >
          {t(item.labelKey)}
        </Link>
      ))}
    </nav>
  )
}

function HeaderNav({
  variant,
  onNavigate,
}: {
  variant: "desktop" | "mobile"
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const isDesktop = variant === "desktop"
  const isReader = isReaderChapterPath(pathname)

  return (
    <nav
      aria-label={t("nav.mainNavLabel")}
      className={
        isDesktop ? "hidden items-center gap-1 md:flex" : "flex flex-col gap-1"
      }
    >
      {NAV_ITEMS.map((item) => {
        const isActive =
          item.href === "/"
            ? pathname === "/"
            : pathname?.startsWith(item.href)
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={isReader && item.href === "/" ? false : undefined}
            onClick={onNavigate}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              isDesktop
                ? "inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium transition-colors"
                : "flex min-h-10 items-center rounded-md px-3 text-sm font-medium transition-colors",
              isActive
                ? "bg-secondary text-secondary-foreground"
                : isDesktop
                  ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                  : "text-foreground hover:bg-muted"
            )}
          >
            {t(item.labelKey)}
          </Link>
        )
      })}
    </nav>
  )
}

export interface SiteHeaderShellProps {
  desktopAuth: React.ReactNode
  mobileAuth: React.ReactNode
}

export function SiteHeaderShell({
  desktopAuth,
  mobileAuth,
}: SiteHeaderShellProps) {
  const router = useRouter()
  const menuTriggerRef = React.useRef<HTMLButtonElement | null>(null)
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [MobileSheet, setMobileSheet] =
    React.useState<MobileNavSheetComponent | null>(null)
  const [searchValue, setSearchValue] = React.useState("")

  const preloadMobileMenu = React.useCallback(() => {
    if (MobileSheet) return
    void loadMobileNavSheet()
      .then((Comp) => {
        setMobileSheet(() => Comp)
      })
      .catch(() => {
        // Chunk load failed; loader was reset so the next click can retry.
      })
  }, [MobileSheet])

  const openMobileMenu = React.useCallback(() => {
    if (MobileSheet) {
      setMobileOpen(true)
      return
    }
    void loadMobileNavSheet()
      .then((Comp) => {
        setMobileSheet(() => Comp)
        setMobileOpen(true)
      })
      .catch(() => {
        // Keep button interactive for retry.
      })
  }, [MobileSheet])

  const closeMobileMenu = React.useCallback(() => {
    setMobileOpen(false)
  }, [])

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      openMobileMenu()
    }
  }

  const handleSearchSubmit = (query: string) => {
    const trimmed = query.trim()
    setMobileOpen(false)
    if (trimmed) {
      router.push(`/tim-kiem?q=${encodeURIComponent(trimmed)}`)
    } else {
      router.push("/tim-kiem")
    }
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-4">
          <React.Suspense fallback={<HeaderBrandLinkFallback />}>
            <HeaderBrandLink />
          </React.Suspense>

          <React.Suspense fallback={<HeaderNavFallback variant="desktop" />}>
            <HeaderNav variant="desktop" />
          </React.Suspense>
        </div>

        <div className="hidden w-full max-w-xs md:block">
          <SearchInput
            value={searchValue}
            onValueChange={setSearchValue}
            onSubmitQuery={handleSearchSubmit}
          />
        </div>

        <div className="flex items-center gap-1.5">
          <ThemeToggle />

          {desktopAuth}

          <Button
            ref={menuTriggerRef}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("nav.menuOpen")}
            aria-expanded={mobileOpen}
            aria-haspopup="dialog"
            className="md:hidden"
            onPointerEnter={preloadMobileMenu}
            onFocus={preloadMobileMenu}
            onTouchStart={preloadMobileMenu}
            onClick={openMobileMenu}
            onKeyDown={handleMenuKeyDown}
          >
            <MenuIcon aria-hidden="true" className="size-5" />
          </Button>

          {MobileSheet ? (
            <MobileSheet
              open={mobileOpen}
              onOpenChange={setMobileOpen}
              searchValue={searchValue}
              onSearchValueChange={setSearchValue}
              onSearchSubmit={handleSearchSubmit}
              navContent={
                <React.Suspense
                  fallback={
                    <HeaderNavFallback
                      variant="mobile"
                      onNavigate={closeMobileMenu}
                    />
                  }
                >
                  <HeaderNav variant="mobile" onNavigate={closeMobileMenu} />
                </React.Suspense>
              }
              mobileAuth={mobileAuth}
              onCloseMenu={closeMobileMenu}
              returnFocusToRef={menuTriggerRef}
            />
          ) : null}
        </div>
      </div>
    </header>
  )
}
