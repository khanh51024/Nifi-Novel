import Link from "next/link"

import { t } from "@/components/i18n/t"

const LEGAL_LINKS = [
  { href: "/dieu-khoan", labelKey: "footer.terms" as const },
  { href: "/quyen-rieng-tu", labelKey: "footer.privacy" as const },
  { href: "/huong-dan-cong-dong", labelKey: "footer.communityGuide" as const },
  { href: "/ban-quyen", labelKey: "footer.copyright" as const },
  { href: "/tro-giup", labelKey: "footer.help" as const },
]

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-card/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>{t("footer.copyrightNotice")}</p>
        <nav
          aria-label={t("footer.legalNavLabel")}
          className="flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          {LEGAL_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex min-h-6 items-center text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              {t(item.labelKey)}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  )
}
