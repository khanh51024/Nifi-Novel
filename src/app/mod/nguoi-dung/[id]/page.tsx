import "@/components/i18n/register-mod"

import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"

import { EmptyState } from "@/components/common/empty-state"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { ModForbiddenState } from "@/features/moderation/mod-guard"
import { ModUserSkeleton } from "@/features/moderation/mod-skeletons"
import { ModUserProfileView } from "@/features/moderation/mod-user-profile-view"
import { requireModActor } from "@/features/moderation/require-mod-actor"
import { uuidSchema } from "@/lib/schemas/common"

export const metadata: Metadata = {
  title: t("mod.meta.userTitle"),
  robots: { index: false, follow: false },
}

async function ModUserPageContent({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const access = await requireModActor(`/mod/nguoi-dung/${id}`)
  if (access.status === "forbidden") {
    return <ModForbiddenState />
  }

  const parsedId = uuidSchema.safeParse(id)
  if (!parsedId.success) {
    return (
      <EmptyState
        title={t("mod.user.invalidIdTitle")}
        description={t("mod.user.invalidIdDesc")}
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/mod">{t("mod.layout.backToQueue")}</Link>
          </Button>
        }
      />
    )
  }

  return <ModUserProfileView userId={parsedId.data} isAdmin={access.isAdmin} />
}

export default function ModUserPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return (
    <Suspense fallback={<ModUserSkeleton />}>
      <ModUserPageContent params={params} />
    </Suspense>
  )
}
