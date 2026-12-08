"use client"

import { cn } from "cn"
import { OctagonAlertIcon, RefreshCwIcon } from "lucide-react"

import { getProblemMessage } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

export interface ErrorStateProps {
  code?: string
  title?: string
  message?: string
  requestId?: string
  retryAfter?: number
  onRetry?: () => void
  className?: string
}

export function ErrorState({
  code = "INTERNAL",
  title,
  message,
  requestId,
  retryAfter,
  onRetry,
  className,
}: ErrorStateProps) {
  const resolvedMessage =
    message ??
    getProblemMessage({
      code,
      requestId,
      retryAfter,
    })

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-destructive-border bg-destructive-bg/70 px-6 py-8 text-center text-destructive-text",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="mb-3 flex size-10 items-center justify-center rounded-full bg-destructive/15"
      >
        <OctagonAlertIcon className="size-5" />
      </div>
      <h3 className="text-base font-semibold">
        {title ?? t("common.states.errorTitle")}
      </h3>
      <p className="mt-1.5 max-w-md text-sm opacity-95">{resolvedMessage}</p>
      {requestId && !resolvedMessage.includes(requestId) ? (
        <p className="mt-1 font-mono text-xs opacity-85">
          {t("common.states.requestIdLabel", { requestId })}
        </p>
      ) : null}
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="mt-4 border-destructive-border bg-background text-foreground hover:bg-muted"
        >
          <RefreshCwIcon aria-hidden="true" className="size-3.5" />
          <span>{t("common.actions.retry")}</span>
        </Button>
      ) : null}
    </div>
  )
}
