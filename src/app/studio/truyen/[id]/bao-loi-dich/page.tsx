import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import {
  mapStudioServerError,
  resolveStudioNovelContext,
} from "@/features/studio/glossary/studio-server"
import { FeedbackQueueSkeleton } from "@/features/studio/glossary/studio-skeletons"
import { FeedbackQueue } from "@/features/studio/translation-feedback/feedback-queue"
import type { Paginated } from "@/lib/contracts"
import type { StudioTranslationFeedback } from "@/lib/contracts/glossary"
import { listTranslationFeedback } from "@/server/services/translation-feedback"

export const metadata: Metadata = {
  title: t("studio.nav.feedback"),
  robots: { index: false, follow: false },
}

async function StudioFeedbackSlot({ id }: { id: string }) {
  const ctx = await resolveStudioNovelContext(
    id,
    `/studio/truyen/${encodeURIComponent(id)}/bao-loi-dich`
  )

  if (ctx.kind === "forbidden") {
    return <StudioForbiddenState novelSlug={ctx.novelSlug} />
  }

  let initialFeedback: Paginated<StudioTranslationFeedback> | null = null
  let initialError: { code: string; message: string } | null = null

  try {
    initialFeedback = await listTranslationFeedback(
      ctx.novel.id,
      { limit: 20, status: "open" },
      ctx.actor
    )
  } catch (error) {
    initialError = mapStudioServerError(error)
  }

  return (
    <FeedbackQueue
      novel={{
        id: ctx.novel.id,
        slug: ctx.novel.slug,
        title: ctx.novel.title,
        sourceLang: ctx.novel.sourceLang,
      }}
      initialStatus="open"
      initialFeedback={initialFeedback}
      initialError={initialError}
      needsMfaBanner={ctx.needsMfaBanner}
      mfaHref={ctx.mfaHref}
    />
  )
}

export default async function StudioTranslationFeedbackPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <Suspense fallback={<FeedbackQueueSkeleton />}>
      <StudioFeedbackSlot id={id} />
    </Suspense>
  )
}
