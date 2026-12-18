import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { TakedownForm } from "@/features/takedown/takedown-form"

const PAGE_TITLE = t("takedown.metaTitle")
const PAGE_DESCRIPTION = t("takedown.metaDescription")

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: "/ban-quyen/yeu-cau-go",
  },
  openGraph: {
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    url: "/ban-quyen/yeu-cau-go",
    type: "website",
    locale: "vi_VN",
  },
}

export default function TakedownRequestPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-10">
      <div className="space-y-3">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href="/ban-quyen">
              <ArrowLeftIcon aria-hidden="true" className="size-4" />
              <span>{t("takedown.backToPolicy")}</span>
            </Link>
          </Button>
        </div>

        <div className="space-y-1.5">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t("takedown.heading")}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            {t("takedown.subtitle")}
          </p>
        </div>
      </div>

      <TakedownForm />
    </div>
  )
}
