import "@/components/i18n/register-legal"

import Link from "next/link"
import { ArrowRightIcon, FileTextIcon, HelpCircleIcon } from "lucide-react"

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
import {
  LEGAL_DOC_LIST,
  LEGAL_DOCUMENTS,
  type LegalDocKey,
} from "@/features/legal/legal-data"

export function LegalDocumentPage({ docKey }: { docKey: LegalDocKey }) {
  const doc = LEGAL_DOCUMENTS[docKey]

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:py-10">
      <nav
        aria-label={t("legal.common.relatedNavLabel")}
        className="flex flex-wrap items-center gap-2"
      >
        {LEGAL_DOC_LIST.map((item) => {
          const isCurrent = item.key === doc.key
          return (
            <Button
              key={item.href}
              asChild
              variant={isCurrent ? "secondary" : "outline"}
              size="sm"
            >
              <Link
                href={item.href}
                aria-current={isCurrent ? "page" : undefined}
              >
                {t(item.navLabelKey)}
              </Link>
            </Button>
          )
        })}
        <Button asChild variant="ghost" size="sm">
          <Link href="/tro-giup">{t("footer.help")}</Link>
        </Button>
      </nav>

      <Card>
        <CardHeader className="space-y-3">
          <Badge variant="secondary" className="w-fit gap-1.5">
            <FileTextIcon aria-hidden="true" className="size-3.5" />
            <span>{t("legal.common.draftBadge")}</span>
          </Badge>
          <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
            <h1 className="font-heading">{t(doc.titleKey)}</h1>
          </CardTitle>
          <CardDescription className="text-base leading-relaxed text-muted-foreground">
            {t(doc.subtitleKey)}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <InlineAlert
            variant="info"
            description={t("legal.common.lastUpdatedNote")}
          />

          {doc.showTakedownNote ? (
            <InlineAlert
              variant="info"
              title={t("takedown.policyCta.title")}
              description={t("takedown.policyCta.description")}
              action={
                <Button asChild size="sm" variant="default">
                  <Link href="/ban-quyen/yeu-cau-go">
                    <span>{t("takedown.policyCta.link")}</span>
                    <ArrowRightIcon aria-hidden="true" className="size-3.5" />
                  </Link>
                </Button>
              }
            />
          ) : null}

          <nav
            aria-label={t("legal.common.tocLabel")}
            className="rounded-lg border border-border bg-muted/40 p-4"
          >
            <p className="text-sm font-semibold text-foreground">
              {t("legal.common.tocLabel")}
            </p>
            <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
              {doc.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="inline-flex min-h-6 items-center text-sm text-primary underline-offset-4 hover:underline"
                  >
                    {t(section.titleKey)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <Separator />

          <article className="space-y-6">
            {doc.sections.map((section) => {
              const headingId = `${doc.key}-${section.id}`
              return (
                <section
                  key={section.id}
                  id={section.id}
                  aria-labelledby={headingId}
                  className="scroll-mt-20 space-y-2"
                >
                  <h2
                    id={headingId}
                    className="font-heading text-lg font-semibold text-foreground"
                  >
                    {t(section.titleKey)}
                  </h2>
                  <p className="rounded-lg border border-dashed border-border bg-muted/30 px-4 py-3 text-sm leading-relaxed text-muted-foreground">
                    {t(section.bodyKey)}
                  </p>
                </section>
              )
            })}
          </article>

          <Separator />

          <div className="flex flex-col gap-3 rounded-lg bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-sm text-muted-foreground">
              <HelpCircleIcon
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-primary"
              />
              <p>{t("legal.common.helpPrompt")}</p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link href="/tro-giup">
                <span>{t("legal.common.helpLink")}</span>
                <ArrowRightIcon aria-hidden="true" className="size-3.5" />
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
