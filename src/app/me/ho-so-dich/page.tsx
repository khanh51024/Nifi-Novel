import "@/components/i18n/register-translationProfile"

import { Suspense } from "react"
import type { Metadata } from "next"

import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"
import {
  TranslationProfilesList,
  type TranslationProfileListItem,
} from "@/app/me/ho-so-dich/_components/translation-profiles-list"
import { MeListSkeleton } from "@/features/library/me-skeletons"
import { requireMeActor } from "@/features/library/require-me-actor"
import { createServerSupabaseClient } from "@/lib/supabase/server"

export const metadata: Metadata = {
  title: t("translationProfile.me.metaTitle"),
  robots: { index: false, follow: false },
}

interface RawProfileRow {
  novel_id: string
  context: string
  enabled: boolean
  use_shared_glossary: boolean
  version: number
  novel:
    | {
        id: string
        slug: string
        title: string
        source_lang: "en" | "zh" | "vi"
        deleted_at: string | null
      }
    | Array<{
        id: string
        slug: string
        title: string
        source_lang: "en" | "zh" | "vi"
        deleted_at: string | null
      }>
    | null
  translation_profile_terms: Array<{ count: number }> | null
}

function normalizeNovel(row: RawProfileRow["novel"]) {
  const candidate = Array.isArray(row) ? (row[0] ?? null) : row
  if (!candidate || candidate.deleted_at !== null) return null
  return {
    id: candidate.id,
    slug: candidate.slug,
    title: candidate.title,
    sourceLang: candidate.source_lang,
  }
}

async function TranslationProfilesContent() {
  const actor = await requireMeActor("/me/ho-so-dich")
  const supabase = await createServerSupabaseClient({ readOnly: true })

  const { data, error } = await supabase
    .from("translation_profiles")
    .select(
      "novel_id, context, enabled, use_shared_glossary, version, novel:novels(id, slug, title, source_lang, deleted_at), translation_profile_terms(count)"
    )
    .eq("user_id", actor.userId)
    .order("version", { ascending: false })

  if (error) {
    return (
      <ErrorState title={t("translationProfile.me.errorTitle")} />
    )
  }

  const rows = (data ?? []) as unknown as RawProfileRow[]
  const items: TranslationProfileListItem[] = rows.map((row) => ({
    novelId: row.novel_id,
    context: row.context,
    enabled: row.enabled,
    useSharedGlossary: row.use_shared_glossary,
    version: row.version,
    termCount: Number(row.translation_profile_terms?.[0]?.count ?? 0),
    novel: normalizeNovel(row.novel),
  }))

  return <TranslationProfilesList initialItems={items} />
}

export default function MeTranslationProfilesPage() {
  return (
    <Suspense fallback={<MeListSkeleton />}>
      <TranslationProfilesContent />
    </Suspense>
  )
}
