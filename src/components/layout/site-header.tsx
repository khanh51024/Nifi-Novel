"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { cn } from "cn"
import { BellIcon, BookOpenIcon, MenuIcon, UserIcon } from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { SearchInput } from "@/components/common/search-input"
import { ThemeToggle } from "@/components/common/theme-provider"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

const NAV_ITEMS = [
  { href: "/", labelKey: "nav.home" as const },
  { href: "/tim-kiem", labelKey: "nav.explore" as const },
  { href: "/xep-hang", labelKey: "nav.rankings" as const },
]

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

export function SiteHeader() {
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [searchValue, setSearchValue] = React.useState("")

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
          <Link
            href="/"
            className="inline-flex min-h-9 items-center gap-2 rounded-md px-1 text-base font-bold tracking-tight text-foreground transition-colors hover:text-primary"
          >
            <BookOpenIcon aria-hidden="true" className="size-5 text-primary" />
            <span>{t("app.name")}</span>
          </Link>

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

          {/* TODO(mock): liên kết thông báo & tài khoản dùng trạng thái khách cho tới khi P1-07/P1-08 hoàn tất */}
          <IconButton
            icon={<BellIcon className="size-4" />}
            label={t("nav.notifications")}
            variant="ghost"
            size="icon"
            tooltipSide="bottom"
            onClick={() => router.push("/me/thong-bao")}
          />

          <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
            <Link href="/dang-nhap">
              <UserIcon aria-hidden="true" className="size-4" />
              <span>{t("common.actions.signIn")}</span>
            </Link>
          </Button>

          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("nav.menuOpen")}
                className="md:hidden"
              >
                <MenuIcon aria-hidden="true" className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[min(85vw,20rem)]">
              <SheetHeader>
                <SheetTitle>{t("app.name")}</SheetTitle>
              </SheetHeader>
              <div className="flex flex-col gap-4 px-4 pb-6">
                <SearchInput
                  value={searchValue}
                  onValueChange={setSearchValue}
                  onSubmitQuery={handleSearchSubmit}
                />

                <div className="flex flex-col gap-1">
                  <React.Suspense
                    fallback={
                      <HeaderNavFallback
                        variant="mobile"
                        onNavigate={() => setMobileOpen(false)}
                      />
                    }
                  >
                    <HeaderNav
                      variant="mobile"
                      onNavigate={() => setMobileOpen(false)}
                    />
                  </React.Suspense>
                  <Link
                    href="/me/thong-bao"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-10 items-center rounded-md px-3 text-sm font-medium text-foreground hover:bg-muted"
                  >
                    {t("nav.notifications")}
                  </Link>
                </div>

                <div className="border-t border-border pt-3">
                  <Button asChild variant="default" className="w-full">
                    <Link
                      href="/dang-nhap"
                      onClick={() => setMobileOpen(false)}
                    >
                      <UserIcon aria-hidden="true" className="size-4" />
                      <span>{t("common.actions.signIn")}</span>
                    </Link>
                  </Button>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
