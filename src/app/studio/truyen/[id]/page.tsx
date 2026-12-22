import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import { AuthorRequestSection } from "@/features/studio/author-request/author-request-section"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import { NovelEditorWorkspace } from "@/features/studio/novels/novel-editor-workspace"
import { NovelEditorSkeleton } from "@/features/studio/novels/studio-novels-skeletons"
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
        ? t("studio.novels.editor.createMetaTitle")
        : t("studio.novels.editor.editMetaTitle"),
    robots: {
      index: false,
      follow: false,
    },
  }
}

async function StudioNovelEditorSlot({ id }: { id: string }) {
  const currentPath = `/studio/truyen/${encodeURIComponent(id)}`
  const actor = await getActor()
  if (!actor) {
    redirect(`/dang-nhap?next=${encodeURIComponent(currentPath)}`)
  }

  const isAuthorOrAdmin =
    actor.roles.includes("author") || actor.roles.includes("admin")

  if (id === "moi") {
    if (!isAuthorOrAdmin) {
      return <AuthorRequestSection />
    }
    return <NovelEditorWorkspace mode="create" novelId={null} />
  }

  const parsedId = uuidSchema.safeParse(id)
  if (!parsedId.success) {
    notFound()
  }

  if (!isAuthorOrAdmin) {
    return <StudioForbiddenState />
  }

  return <NovelEditorWorkspace mode="edit" novelId={parsedId.data} />
}

export default async function StudioNovelEditorPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <Suspense fallback={<NovelEditorSkeleton />}>
      <StudioNovelEditorSlot id={id} />
    </Suspense>
  )
}
