import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { GlossaryWorkspace } from "@/features/studio/glossary/glossary-workspace"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import {
  mapStudioServerError,
  resolveStudioNovelContext,
} from "@/features/studio/glossary/studio-server"
import { GlossaryPageSkeleton } from "@/features/studio/glossary/studio-skeletons"
import type { Paginated } from "@/lib/contracts"
import type { GlossaryTerm, NovelGlossary } from "@/lib/contracts/glossary"
import { getNovelGlossary, listTerms } from "@/server/services/glossary"

export const metadata: Metadata = {
  title: t("studio.nav.glossary"),
  robots: { index: false, follow: false },
}

async function StudioGlossarySlot({ id }: { id: string }) {
  const ctx = await resolveStudioNovelContext(
    id,
    `/studio/truyen/${encodeURIComponent(id)}/thuat-ngu`
  )

  if (ctx.kind === "forbidden") {
    return <StudioForbiddenState novelSlug={ctx.novelSlug} />
  }

  let initialGlossary: NovelGlossary = {
    glossaryId: null,
    sourceLang: ctx.novel.sourceLang,
    version: null,
  }
  let initialTerms: Paginated<GlossaryTerm> | null = null
  let initialError: { code: string; message: string } | null = null

  if (ctx.novel.sourceLang !== "vi") {
    try {
      initialGlossary = await getNovelGlossary(ctx.novel.slug, ctx.actor)
      if (initialGlossary.glossaryId) {
        initialTerms = await listTerms(
          initialGlossary.glossaryId,
          { limit: 20 },
          ctx.actor
        )
      }
    } catch (error) {
      initialError = mapStudioServerError(error)
    }
  }

  return (
    <GlossaryWorkspace
      novel={{
        id: ctx.novel.id,
        slug: ctx.novel.slug,
        title: ctx.novel.title,
        sourceLang: ctx.novel.sourceLang,
      }}
      initialGlossary={initialGlossary}
      initialTerms={initialTerms}
      initialError={initialError}
      needsMfaBanner={ctx.needsMfaBanner}
      mfaHref={ctx.mfaHref}
    />
  )
}

export default async function StudioGlossaryPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <Suspense fallback={<GlossaryPageSkeleton />}>
      <StudioGlossarySlot id={id} />
    </Suspense>
  )
}
