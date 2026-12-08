import { cn } from "cn"
import {
  CheckCircle2Icon,
  ClockIcon,
  EyeOffIcon,
  FileEditIcon,
  XCircleIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"

export type ModerationStatus =
  | "draft"
  | "pending"
  | "approved"
  | "rejected"
  | "hidden"

const STATUS_STYLE: Record<
  ModerationStatus,
  {
    labelKey:
      | "common.status.draft"
      | "common.status.pending"
      | "common.status.approved"
      | "common.status.rejected"
      | "common.status.hidden"
    className: string
    icon: React.ComponentType<{ className?: string }>
  }
> = {
  draft: {
    labelKey: "common.status.draft",
    className: "border-border bg-muted text-foreground",
    icon: FileEditIcon,
  },
  pending: {
    labelKey: "common.status.pending",
    className: "border-warning-border bg-warning-bg text-warning-text",
    icon: ClockIcon,
  },
  approved: {
    labelKey: "common.status.approved",
    className: "border-success-border bg-success-bg text-success-text",
    icon: CheckCircle2Icon,
  },
  rejected: {
    labelKey: "common.status.rejected",
    className:
      "border-destructive-border bg-destructive-bg text-destructive-text",
    icon: XCircleIcon,
  },
  hidden: {
    labelKey: "common.status.hidden",
    className: "border-info-border bg-info-bg text-info-text",
    icon: EyeOffIcon,
  },
}

export function StatusBadge({
  status,
  className,
}: {
  status: ModerationStatus
  className?: string
}) {
  const config = STATUS_STYLE[status]
  const Icon = config.icon

  return (
    <Badge
      variant="outline"
      className={cn("h-6 gap-1 px-2.5 text-xs font-medium", config.className, className)}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      <span>{t(config.labelKey)}</span>
    </Badge>
  )
}
