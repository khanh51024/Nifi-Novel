import Link from "next/link"
import { ArrowRightIcon, SparklesIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export default function HomePage() {
  const isDev = process.env.NODE_ENV !== "production"

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <Card>
        <CardHeader>
          <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground">
            <SparklesIcon aria-hidden="true" className="size-3.5" />
            <span>{t("home.title")}</span>
          </div>
          <CardTitle className="pt-2 text-2xl font-bold sm:text-3xl">
            {t("home.subtitle")}
          </CardTitle>
          <CardDescription className="text-base text-muted-foreground">
            {t("home.description")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <InlineAlert
            variant="info"
            description={t("home.exploreHint")}
          />
          {isDev ? (
            <div>
              <Button asChild variant="primary">
                <Link href="/dev/components">
                  <span>{t("home.openShowcase")}</span>
                  <ArrowRightIcon aria-hidden="true" className="size-4" />
                </Link>
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
