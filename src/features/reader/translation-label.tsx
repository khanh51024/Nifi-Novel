import { LanguagesIcon, SparklesIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export interface TranslationLabelProps {
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  translation: ChapterPayload["translation"]
}

export function TranslationLabel({
  sourceLang,
  translation,
}: TranslationLabelProps) {
  if (sourceLang === "vi") {
    return null
  }

  if (!translation) {
    return (
      <InlineAlert
        variant="info"
        title={t("reader.noTranslationTitle")}
        description={t("reader.noTranslationDesc")}
        action={
          <Button type="button" variant="outline" size="sm" disabled>
            <LanguagesIcon aria-hidden="true" className="size-4" />
            <span>{t("reader.translateSoonAction")}</span>
          </Button>
        }
      />
    )
  }

  const translatedCount = Object.keys(translation.paragraphs).length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="gap-1.5">
          <SparklesIcon aria-hidden="true" className="size-3.5" />
          <span>{t("reader.aiTranslationBadge")}</span>
        </Badge>
      </div>

      {translation.status === "superseded" ? (
        <InlineAlert
          variant="warning"
          title={t("reader.supersededTitle")}
          description={t("reader.supersededDesc")}
        />
      ) : null}

      {translation.isStale ? (
        <InlineAlert
          variant="warning"
          title={t("reader.staleGlossaryTitle")}
          description={t("reader.staleGlossaryDesc")}
        />
      ) : null}

      {translation.status === "processing" ? (
        <InlineAlert
          variant="info"
          title={t("reader.processingTitle")}
          description={t("reader.processingDesc", {
            done: formatNumber(translatedCount),
            total: formatNumber(translation.totalParagraphs),
          })}
          action={
            <Button type="button" variant="outline" size="sm" disabled>
              <LanguagesIcon aria-hidden="true" className="size-4" />
              <span>{t("reader.continueTranslateSoonAction")}</span>
            </Button>
          }
        />
      ) : null}

      {translation.status === "failed" ? (
        <InlineAlert
          variant="warning"
          title={t("reader.failedTranslationTitle")}
          description={t("reader.failedTranslationDesc")}
          action={
            <Button type="button" variant="outline" size="sm" disabled>
              <LanguagesIcon aria-hidden="true" className="size-4" />
              <span>{t("reader.continueTranslateSoonAction")}</span>
            </Button>
          }
        />
      ) : null}
    </div>
  )
}
