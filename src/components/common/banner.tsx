"use client"

import * as React from "react"
import { cn } from "cn"
import { AlertTriangleIcon, InfoIcon, OctagonAlertIcon, XIcon } from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { t } from "@/components/i18n/t"

export type BannerVariant = "info" | "warning" | "error"

export interface BannerProps {
  variant?: BannerVariant
  title?: string
  message: React.ReactNode
  action?: React.ReactNode
  dismissible?: boolean
  onDismiss?: () => void
  className?: string
}

const BANNER_STYLES: Record<
  BannerVariant,
  {
    wrapper: string
    icon: React.ComponentType<{ className?: string }>
    role: "status" | "alert"
  }
> = {
  info: {
    wrapper: "border-info-border bg-info-bg text-info-text",
    icon: InfoIcon,
    role: "status",
  },
  warning: {
    wrapper: "border-warning-border bg-warning-bg text-warning-text",
    icon: AlertTriangleIcon,
    role: "status",
  },
  error: {
    wrapper: "border-destructive-border bg-destructive-bg text-destructive-text",
    icon: OctagonAlertIcon,
    role: "alert",
  },
}

export function Banner({
  variant = "info",
  title,
  message,
  action,
  dismissible = false,
  onDismiss,
  className,
}: BannerProps) {
  const [dismissed, setDismissed] = React.useState(false)
  if (dismissed) return null

  const style = BANNER_STYLES[variant]
  const Icon = style.icon

  return (
    <div
      role={style.role}
      className={cn("w-full border-b px-4 py-2.5 text-sm", style.wrapper, className)}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 sm:mt-0" />
          <div className="min-w-0 flex-1">
            {title ? <span className="mr-1.5 font-semibold">{title}:</span> : null}
            <span>{message}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {dismissible ? (
            <IconButton
              icon={<XIcon className="size-4" />}
              label={t("common.actions.close")}
              size="icon-xs"
              variant="ghost"
              className="text-current hover:bg-foreground/10"
              onClick={() => {
                setDismissed(true)
                onDismiss?.()
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
