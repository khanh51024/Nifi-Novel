"use client"

import { toast } from "sonner"

import { t } from "@/components/i18n/t"

export type NotifyKind = "success" | "info" | "warning" | "error"

export interface NotifyOptions {
  id?: string
  action?: {
    label: string
    onClick: () => void
  }
  requestId?: string
}

export interface ApiProblem {
  code: string
  detail?: string
  reason?: string
  retryAfter?: number
  requestId?: string
}

const DEFAULT_DURATIONS: Record<NotifyKind, number> = {
  success: 4000,
  info: 5000,
  warning: 6000,
  error: 8000,
}

export function getProblemMessage(problem: ApiProblem): string {
  switch (problem.code) {
    case "UNAUTHENTICATED":
      return t("errors.UNAUTHENTICATED")
    case "FORBIDDEN":
      return t("errors.FORBIDDEN")
    case "VALIDATION_FAILED":
      return t("errors.VALIDATION_FAILED")
    case "CONTENT_BLOCKED":
      return t("errors.CONTENT_BLOCKED", {
        reason: problem.reason ?? problem.detail ?? t("common.states.errorTitle"),
      })
    case "RATE_LIMITED":
      return t("errors.RATE_LIMITED", {
        seconds: problem.retryAfter ?? 20,
      })
    case "QUOTA_EXCEEDED":
      return t("errors.QUOTA_EXCEEDED")
    case "TRANSLATION_IN_PROGRESS":
      return t("errors.TRANSLATION_IN_PROGRESS")
    case "AI_UNAVAILABLE":
      return t("errors.AI_UNAVAILABLE")
    case "MAINTENANCE":
      return t("errors.MAINTENANCE")
    case "INTERNAL":
      return problem.requestId
        ? t("errors.INTERNAL", { requestId: problem.requestId })
        : t("errors.INTERNAL_NO_ID")
    case "NETWORK":
      return t("errors.NETWORK")
    default:
      return problem.detail || t("errors.UNKNOWN")
  }
}

function show(kind: NotifyKind, message: string, options?: NotifyOptions) {
  const duration =
    kind === "error" && options?.action
      ? Number.POSITIVE_INFINITY
      : DEFAULT_DURATIONS[kind]

  const finalMessage =
    kind === "error" && options?.requestId && !message.includes(options.requestId)
      ? `${message} (${t("common.states.requestIdLabel", { requestId: options.requestId })})`
      : message

  const toastOpts = {
    id: options?.id,
    duration,
    action: options?.action
      ? {
          label: options.action.label,
          onClick: options.action.onClick,
        }
      : undefined,
  }

  switch (kind) {
    case "success":
      return toast.success(finalMessage, toastOpts)
    case "info":
      return toast.info(finalMessage, toastOpts)
    case "warning":
      return toast.warning(finalMessage, toastOpts)
    case "error":
      return toast.error(finalMessage, toastOpts)
  }
}

export const notify = {
  success: (message: string, options?: NotifyOptions) =>
    show("success", message, options),
  info: (message: string, options?: NotifyOptions) =>
    show("info", message, options),
  warning: (message: string, options?: NotifyOptions) =>
    show("warning", message, options),
  error: (message: string, options?: NotifyOptions) =>
    show("error", message, options),
  fromProblem: (problem: ApiProblem, retry?: () => void) =>
    show("error", getProblemMessage(problem), {
      id: problem.code,
      requestId: problem.code === "INTERNAL" ? undefined : problem.requestId,
      action:
        retry &&
        problem.code !== "FORBIDDEN" &&
        problem.code !== "UNAUTHENTICATED" &&
        problem.code !== "MAINTENANCE"
          ? {
              label: t("common.actions.retry"),
              onClick: retry,
            }
          : undefined,
    }),
}
