import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import { ChapterManagerWorkspace } from "@/features/studio/chapters/chapter-manager-workspace"
import { ChaptersManagerSkeleton } from "@/features/studio/chapters/studio-chapters-skeletons"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import { uuidSchema } from "@/lib/schemas/common"
import { getActor } from "@/server/auth/get-actor"

export const metadata: Metadata = {
  title: t("studio.chapters.metaTitle"),
  robots: {
    index: false,
    follow: false,
  },
}

async function StudioChaptersSlot({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const currentPath = `/studio/truyen/${encodeURIComponent(id)}/chuong`
  const actor = await getActor()
  if (!actor) {
    redirect(`/dang-nhap?next=${encodeURIComponent(currentPath)}`)
  }

  const parsedId = uuidSchema.safeParse(id)
  if (!parsedId.success) {
    notFound()
  }

  const isAuthorOrAdmin =
    actor.roles.includes("author") || actor.roles.includes("admin")
  if (!isAuthorOrAdmin) {
    return <StudioForbiddenState />
  }

  return <ChapterManagerWorkspace novelId={parsedId.data} />
}

export default function StudioChaptersPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return (
    <Suspense fallback={<ChaptersManagerSkeleton />}>
      <StudioChaptersSlot params={params} />
    </Suspense>
  )
}
