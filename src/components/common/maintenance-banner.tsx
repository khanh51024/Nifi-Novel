"use client"

import { Banner } from "@/components/common/banner"
import { usePublicFeatureFlags } from "@/components/common/use-public-feature-flags"
import { t } from "@/components/i18n/t"
import type { PublicFeatureFlags } from "@/lib/contracts/config"

export interface MaintenanceBannerProps {
  initialFlags?: PublicFeatureFlags
}

export function MaintenanceBanner({ initialFlags }: MaintenanceBannerProps) {
  const { maintenance } = usePublicFeatureFlags(initialFlags)

  if (!maintenance) return null

  return (
    <Banner
      variant="warning"
      title={t("maintenance.bannerTitle")}
      message={t("maintenance.bannerMessage")}
      dismissible={false}
    />
  )
}
