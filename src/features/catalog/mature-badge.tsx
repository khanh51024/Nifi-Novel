import { cn } from "cn"

import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"

export function MatureBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      aria-label={t("catalog.matureLabel")}
      title={t("catalog.matureLabel")}
      className={cn(
        "border-destructive-border bg-destructive-bg text-destructive-text font-semibold",
        className
      )}
    >
      {t("catalog.matureBadge")}
    </Badge>
  )
}
