"use client"

import * as React from "react"
import { cn } from "cn"
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  InfoIcon,
  OctagonAlertIcon,
  XIcon,
} from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { t } from "@/components/i18n/t"

export type InlineAlertVariant = "info" | "warning" | "error" | "success"

export interface InlineAlertProps {
  variant?: InlineAlertVariant
  title?: string
  description?: React.ReactNode
  action?: React.ReactNode
  dismissible?: boolean
  onDismiss?: () => void
  className?: string
}

const VARIANT_CONFIG: Record<
  InlineAlertVariant,
  {
    container: string
    icon: React.ComponentType<{ className?: string }>
    role: "status" | "alert"
  }
> = {
  info: {
    container: "border-info-border bg-info-bg text-info-text",
    icon: InfoIcon,
    role: "status",
  },
  warning: {
    container: "border-warning-border bg-warning-bg text-warning-text",
    icon: AlertTriangleIcon,
    role: "status",
  },
  error: {
    container: "border-destructive-border bg-destructive-bg text-destructive-text",
    icon: OctagonAlertIcon,
    role: "alert",
  },
  success: {
    container: "border-success-border bg-success-bg text-success-text",
    icon: CheckCircle2Icon,
    role: "status",
  },
}

export function InlineAlert({
  variant = "info",
  title,
  description,
  action,
  dismissible = false,
  onDismiss,
  className,
}: InlineAlertProps) {
  const [dismissed, setDismissed] = React.useState(false)
  if (dismissed) return null

  const config = VARIANT_CONFIG[variant]
  const Icon = config.icon

  return (
    <div
      role={config.role}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm",
        config.container,
        className
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <p className="font-semibold leading-5">{title}</p> : null}
        {description ? (
          <div className="leading-5 opacity-95">{description}</div>
        ) : null}
        {action ? <div className="pt-1">{action}</div> : null}
      </div>
      {dismissible ? (
        <IconButton
          icon={<XIcon className="size-4" />}
          label={t("common.actions.close")}
          size="icon-xs"
          variant="ghost"
          className="-mt-0.5 -mr-1 text-current hover:bg-foreground/10"
          onClick={() => {
            setDismissed(true)
            onDismiss?.()
          }}
        />
      ) : null}
    </div>
  )
}
