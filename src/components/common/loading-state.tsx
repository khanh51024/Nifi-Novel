"use client"

import * as React from "react"
import { cn } from "cn"

import { NovelCardSkeleton } from "@/components/common/skeletons"
import { Spinner } from "@/components/common/spinner"
import { t } from "@/components/i18n/t"

export type LoadingStage = "instant" | "spinner" | "skeleton"

export interface LoadingStateProps {
  isLoading?: boolean
  stage?: LoadingStage
  delaySpinnerMs?: number
  delaySkeletonMs?: number
  skeleton?: React.ReactNode
  label?: string
  className?: string
}

export function LoadingState({
  isLoading = true,
  stage: forcedStage,
  delaySpinnerMs = 100,
  delaySkeletonMs = 1000,
  skeleton,
  label,
  className,
}: LoadingStateProps) {
  const [autoStage, setAutoStage] = React.useState<LoadingStage>("instant")

  React.useEffect(() => {
    if (!isLoading || forcedStage !== undefined) return

    const spinnerTimer = setTimeout(() => {
      setAutoStage("spinner")
    }, delaySpinnerMs)

    const skeletonTimer = setTimeout(() => {
      setAutoStage("skeleton")
    }, delaySkeletonMs)

    return () => {
      clearTimeout(spinnerTimer)
      clearTimeout(skeletonTimer)
      setAutoStage("instant")
    }
  }, [isLoading, forcedStage, delaySpinnerMs, delaySkeletonMs])

  if (!isLoading) return null

  const activeStage = forcedStage ?? autoStage
  if (activeStage === "instant") {
    return null
  }

  if (activeStage === "spinner") {
    return (
      <div
        className={cn(
          "flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground",
          className
        )}
      >
        <Spinner size="md" label={label ?? t("common.states.loading")} />
        <span>{label ?? t("common.states.loading")}</span>
      </div>
    )
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label ?? t("common.states.loading")}
      className={cn("space-y-3", className)}
    >
      <span className="sr-only">{label ?? t("common.states.loading")}</span>
      {skeleton ?? <NovelCardSkeleton />}
    </div>
  )
}
