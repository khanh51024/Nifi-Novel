"use client"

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

interface ToastDispatchOptions {
  id: string
  duration: number
  action?: {
    label: string
    onClick: () => void
  }
}

export interface SonnerToastAdapter {
  success: (message: string, options?: ToastDispatchOptions) => string | number
  info: (message: string, options?: ToastDispatchOptions) => string | number
  warning: (message: string, options?: ToastDispatchOptions) => string | number
  error: (message: string, options?: ToastDispatchOptions) => string | number
}

interface QueuedToast {
  kind: NotifyKind
  message: string
  options: ToastDispatchOptions
}

const DEFAULT_DURATIONS: Record<NotifyKind, number> = {
  success: 4000,
  info: 5000,
  warning: 6000,
  error: 8000,
}

let toastAdapter: SonnerToastAdapter | null = null
let toasterDomReady = false
let toastSequence = 0
const pendingQueue: QueuedToast[] = []
const wakeListeners = new Set<() => void>()

function dispatchToast(adapter: SonnerToastAdapter, item: QueuedToast) {
  switch (item.kind) {
    case "success":
      return adapter.success(item.message, item.options)
    case "info":
      return adapter.info(item.message, item.options)
    case "warning":
      return adapter.warning(item.message, item.options)
    case "error":
      return adapter.error(item.message, item.options)
  }
}

function flushQueue() {
  if (!toasterDomReady || !toastAdapter || pendingQueue.length === 0) {
    return
  }
  const items = pendingQueue.splice(0, pendingQueue.length)
  for (const item of items) {
    dispatchToast(toastAdapter, item)
  }
}

/**
 * Đăng ký callback đánh thức Lazy Toaster ngay khi có toast phát sớm trước thời điểm rảnh.
 */
export function subscribeToasterWake(listener: () => void): () => void {
  wakeListeners.add(listener)
  if (pendingQueue.length > 0) {
    listener()
  }
  return () => {
    wakeListeners.delete(listener)
  }
}

/**
 * Gọi sau khi vùng `aria-live` của `<Toaster />` đã gắn vào DOM.
 * Đợi sang khung hình kế tiếp rồi mới xả hàng đợi để trình đọc màn hình nhận thông báo.
 */
export function registerMountedToaster(adapter: SonnerToastAdapter): () => void {
  toastAdapter = adapter
  toasterDomReady = false

  let cancelled = false
  let frame1: number | null = null
  let frame2: number | null = null

  const markReadyAndFlush = () => {
    if (cancelled) return
    toasterDomReady = true
    flushQueue()
  }

  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(markReadyAndFlush)
    })
  } else {
    markReadyAndFlush()
  }

  return () => {
    cancelled = true
    if (typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
      if (frame1 !== null) window.cancelAnimationFrame(frame1)
      if (frame2 !== null) window.cancelAnimationFrame(frame2)
    }
    if (toastAdapter === adapter) {
      toasterDomReady = false
      toastAdapter = null
    }
  }
}

/** Chỉ dùng cho unit test để đặt lại trạng thái hàng đợi giữa các ca kiểm thử. */
export function resetNotifyQueueForTest(): void {
  toastAdapter = null
  toasterDomReady = false
  toastSequence = 0
  pendingQueue.length = 0
  wakeListeners.clear()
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

function show(
  kind: NotifyKind,
  message: string,
  options?: NotifyOptions
): string | number {
  const duration =
    kind === "error" && options?.action
      ? Number.POSITIVE_INFINITY
      : DEFAULT_DURATIONS[kind]

  const finalMessage =
    kind === "error" && options?.requestId && !message.includes(options.requestId)
      ? `${message} (${t("common.states.requestIdLabel", { requestId: options.requestId })})`
      : message

  const id = options?.id ?? `nifi-toast-${++toastSequence}`
  const item: QueuedToast = {
    kind,
    message: finalMessage,
    options: {
      id,
      duration,
      action: options?.action
        ? {
            label: options.action.label,
            onClick: options.action.onClick,
          }
        : undefined,
    },
  }

  if (toasterDomReady && toastAdapter) {
    return dispatchToast(toastAdapter, item)
  }

  pendingQueue.push(item)
  for (const listener of wakeListeners) {
    listener()
  }
  return id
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
