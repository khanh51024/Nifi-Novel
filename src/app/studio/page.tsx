import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import { AuthorRequestSection } from "@/features/studio/author-request/author-request-section"
import { StudioNovelsDashboard } from "@/features/studio/novels/studio-novels-dashboard"
import { StudioDashboardSkeleton } from "@/features/studio/novels/studio-novels-skeletons"
import { getActor } from "@/server/auth/get-actor"

export const metadata: Metadata = {
  title: t("studio.novels.metaTitle"),
  robots: {
    index: false,
    follow: false,
  },
}

async function StudioHomeSlot() {
  const actor = await getActor()
  if (!actor) {
    redirect("/dang-nhap?next=%2Fstudio")
  }

  const isAuthorOrAdmin =
    actor.roles.includes("author") || actor.roles.includes("admin")

  if (!isAuthorOrAdmin) {
    return <AuthorRequestSection />
  }

  return <StudioNovelsDashboard />
}

export default function StudioHomePage() {
  return (
    <Suspense fallback={<StudioDashboardSkeleton />}>
      <StudioHomeSlot />
    </Suspense>
  )
}
