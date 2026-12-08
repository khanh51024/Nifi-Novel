"use client"

import * as React from "react"

import { InlineAlert } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import {
  type AuthErrorContext,
  type AuthProblem,
  resolveAuthErrorMessage,
} from "@/features/auth/api"

export interface AuthProblemAlertProps {
  problem: AuthProblem
  context?: AuthErrorContext
  alertRef?: React.RefObject<HTMLDivElement | null>
  action?: React.ReactNode
  className?: string
}

export function AuthProblemAlert({
  problem,
  context = "default",
  alertRef,
  action,
  className,
}: AuthProblemAlertProps) {
  const message = resolveAuthErrorMessage(problem, context)
  const showSeparateRequestId =
    Boolean(problem.requestId) && !message.includes(problem.requestId!)

  return (
    <div ref={alertRef} tabIndex={-1} className="outline-none">
      <InlineAlert
        variant="error"
        className={className}
        description={
          <div className="space-y-1">
            <p>{message}</p>
            {showSeparateRequestId && problem.requestId ? (
              <p className="font-mono text-xs opacity-90">
                {t("common.states.requestIdLabel", {
                  requestId: problem.requestId,
                })}
              </p>
            ) : null}
          </div>
        }
        action={action}
      />
    </div>
  )
}
