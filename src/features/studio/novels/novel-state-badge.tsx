import "@/components/i18n/register-studio"

import { cn } from "cn"
import {
  CheckCircle2Icon,
  ClockIcon,
  EyeOffIcon,
  FileEditIcon,
  SearchCheckIcon,
  XCircleIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import type { NovelState } from "@/lib/schemas/studio"

const STATE_CONFIG: Record<
  NovelState,
  {
    labelKey:
      | "studio.novels.states.draft"
      | "studio.novels.states.pending"
      | "studio.novels.states.approved"
      | "studio.novels.states.rejected"
      | "studio.novels.states.flagged"
    className: string
    icon: React.ComponentType<{ className?: string }>
  }
> = {
  draft: {
    labelKey: "studio.novels.states.draft",
    className: "border-border bg-muted text-foreground",
    icon: FileEditIcon,
  },
  pending: {
    labelKey: "studio.novels.states.pending",
    className: "border-warning-border bg-warning-bg text-warning-text",
    icon: ClockIcon,
  },
  approved: {
    labelKey: "studio.novels.states.approved",
    className: "border-success-border bg-success-bg text-success-text",
    icon: CheckCircle2Icon,
  },
  rejected: {
    labelKey: "studio.novels.states.rejected",
    className:
      "border-destructive-border bg-destructive-bg text-destructive-text",
    icon: XCircleIcon,
  },
  flagged: {
    labelKey: "studio.novels.states.flagged",
    className: "border-warning-border bg-warning-bg text-warning-text",
    icon: SearchCheckIcon,
  },
}

export function NovelStateBadge({
  state,
  className,
}: {
  state: NovelState
  className?: string
}) {
  const config = STATE_CONFIG[state]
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

export function NovelHiddenBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 gap-1 border-info-border bg-info-bg px-2.5 text-xs font-medium text-info-text",
        className
      )}
    >
      <EyeOffIcon aria-hidden="true" className="size-3.5" />
      <span>{t("studio.novels.states.hidden")}</span>
    </Badge>
  )
}
