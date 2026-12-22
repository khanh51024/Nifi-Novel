import "@/components/i18n/register-studio"

import { cn } from "cn"
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ClockIcon,
  FileEditIcon,
  SearchCheckIcon,
  XCircleIcon,
} from "lucide-react"

import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import type { StudioChapter } from "@/lib/contracts/studio"
import type { ChapterState } from "@/lib/schemas/studio"

const CHAPTER_STATE_CONFIG: Record<
  ChapterState,
  {
    labelKey:
      | "studio.chapters.states.draft"
      | "studio.chapters.states.pending"
      | "studio.chapters.states.approved"
      | "studio.chapters.states.rejected"
      | "studio.chapters.states.flagged"
    className: string
    icon: React.ComponentType<{ className?: string }>
  }
> = {
  draft: {
    labelKey: "studio.chapters.states.draft",
    className: "border-border bg-muted text-foreground",
    icon: FileEditIcon,
  },
  pending: {
    labelKey: "studio.chapters.states.pending",
    className: "border-warning-border bg-warning-bg text-warning-text",
    icon: ClockIcon,
  },
  approved: {
    labelKey: "studio.chapters.states.approved",
    className: "border-success-border bg-success-bg text-success-text",
    icon: CheckCircle2Icon,
  },
  rejected: {
    labelKey: "studio.chapters.states.rejected",
    className:
      "border-destructive-border bg-destructive-bg text-destructive-text",
    icon: XCircleIcon,
  },
  flagged: {
    labelKey: "studio.chapters.states.flagged",
    className: "border-warning-border bg-warning-bg text-warning-text",
    icon: SearchCheckIcon,
  },
}

export function ChapterStateBadge({
  state,
  className,
}: {
  state: ChapterState
  className?: string
}) {
  const config = CHAPTER_STATE_CONFIG[state]
  const Icon = config.icon
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 gap-1 px-2.5 text-xs font-medium",
        config.className,
        className
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      <span>{t(config.labelKey)}</span>
    </Badge>
  )
}

export function ChapterPendingRevisionBadge({
  className,
}: {
  className?: string
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 border-info-border bg-info-bg px-2.5 text-xs font-medium text-info-text",
        className
      )}
    >
      {t("studio.chapters.pendingRevisionBadge")}
    </Badge>
  )
}

export function ChapterDuplicateBadge({
  warning,
  className,
}: {
  warning: NonNullable<StudioChapter["duplicateWarning"]>
  className?: string
}) {
  const label =
    warning.kind === "exact"
      ? t("studio.chapters.duplicateExact")
      : t("studio.chapters.duplicateNear", {
          distance: formatNumber(warning.distance),
        })

  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 gap-1 border-warning-border bg-warning-bg px-2.5 text-xs font-medium text-warning-text",
        className
      )}
    >
      <AlertTriangleIcon aria-hidden="true" className="size-3.5" />
      <span>{label}</span>
    </Badge>
  )
}
