import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import { ChapterEditorWorkspace } from "@/features/studio/chapters/chapter-editor-workspace"
import { ChapterEditorSkeleton } from "@/features/studio/chapters/studio-chapters-skeletons"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import { uuidSchema } from "@/lib/schemas/common"
import { getActor } from "@/server/auth/get-actor"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  return {
    title:
      id === "moi"
        ? t("studio.chapters.createMetaTitle")
        : t("studio.chapters.editMetaTitle"),
    robots: {
      index: false,
      follow: false,
    },
  }
}

async function StudioChapterEditorSlot({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ novel?: string | string[] }>
}) {
  const [{ id }, resolvedSearch] = await Promise.all([params, searchParams])
  const rawNovel = Array.isArray(resolvedSearch.novel)
    ? resolvedSearch.novel[0]
    : resolvedSearch.novel

  const currentPath = rawNovel
    ? `/studio/chuong/${encodeURIComponent(id)}?novel=${encodeURIComponent(rawNovel)}`
    : `/studio/chuong/${encodeURIComponent(id)}`

  const actor = await getActor()
  if (!actor) {
    redirect(`/dang-nhap?next=${encodeURIComponent(currentPath)}`)
  }

  const isAuthorOrAdmin =
    actor.roles.includes("author") || actor.roles.includes("admin")

  const parsedNovel = rawNovel ? uuidSchema.safeParse(rawNovel) : null

  if (id === "moi") {
    if (!parsedNovel || !parsedNovel.success) {
      notFound()
    }
    if (!isAuthorOrAdmin) {
      return <StudioForbiddenState />
    }
    return (
      <ChapterEditorWorkspace
        mode="create"
        chapterId={null}
        novelId={parsedNovel.data}
      />
    )
  }

  const parsedId = uuidSchema.safeParse(id)
  if (!parsedId.success) {
    notFound()
  }

  if (!isAuthorOrAdmin) {
    return <StudioForbiddenState />
  }

  return (
    <ChapterEditorWorkspace
      mode="edit"
      chapterId={parsedId.data}
      novelId={parsedNovel?.success ? parsedNovel.data : null}
    />
  )
}

export default function StudioChapterEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ novel?: string | string[] }>
}) {
  return (
    <Suspense fallback={<ChapterEditorSkeleton />}>
      <StudioChapterEditorSlot params={params} searchParams={searchParams} />
    </Suspense>
  )
}
