import "@/components/i18n/register-help"

import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon, HelpCircleIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { HelpFaqBrowser } from "@/features/legal/help-faq-browser"
import { LEGAL_NAV_LINKS } from "@/features/legal/help-data"

const helpTitle = t("help.metaTitle")
const helpDescription = t("help.metaDescription")

export const metadata: Metadata = {
  title: helpTitle,
  description: helpDescription,
  alternates: {
    canonical: "/tro-giup",
  },
  openGraph: {
    title: helpTitle,
    description: helpDescription,
    url: "/tro-giup",
    type: "website",
    locale: "vi_VN",
  },
}

// Nguồn: docs/design/13-lo-trinh-chatbot.txt §13.3 (bước 1 dùng trang trợ giúp tĩnh, không dùng AI).
export default function HelpPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:py-10">
      <Card>
        <CardHeader className="space-y-3">
          <Badge variant="secondary" className="w-fit gap-1.5">
            <HelpCircleIcon aria-hidden="true" className="size-3.5" />
            <span>{t("help.badge")}</span>
          </Badge>
          <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
            <h1 className="font-heading">{t("help.title")}</h1>
          </CardTitle>
          <CardDescription className="text-base leading-relaxed text-muted-foreground">
            {t("help.subtitle")}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <InlineAlert
            variant="info"
            title={t("help.staticNoticeTitle")}
            description={t("help.staticNoticeDesc")}
          />

          <section aria-labelledby="help-faq-heading" className="space-y-4">
            <h2
              id="help-faq-heading"
              className="font-heading text-lg font-semibold text-foreground"
            >
              {t("help.faqSectionTitle")}
            </h2>
            <HelpFaqBrowser />
          </section>

          <Separator />

          <section aria-labelledby="help-legal-heading" className="space-y-3">
            <div className="space-y-1">
              <h2
                id="help-legal-heading"
                className="font-heading text-lg font-semibold text-foreground"
              >
                {t("help.legalLinksTitle")}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t("help.legalLinksDesc")}
              </p>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {LEGAL_NAV_LINKS.map((doc) => (
                <Button
                  key={doc.href}
                  asChild
                  variant="outline"
                  className="h-auto min-h-11 justify-between px-4 py-2.5"
                >
                  <Link href={doc.href}>
                    <span>{t(doc.navLabelKey)}</span>
                    <ArrowRightIcon
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                  </Link>
                </Button>
              ))}
            </div>
          </section>
        </CardContent>
      </Card>
    </div>
  )
}
