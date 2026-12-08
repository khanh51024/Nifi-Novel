import * as React from "react"
import { cn } from "cn"

import { formatNumber } from "@/components/i18n/t"
import { Progress } from "@/components/ui/progress"

export interface ProgressBarProps {
  value: number
  max?: number
  label: string
  showPercent?: boolean
  className?: string
}

export function ProgressBar({
  value,
  max = 100,
  label,
  showPercent = true,
  className,
}: ProgressBarProps) {
  const labelId = React.useId()
  const safeMax = max > 0 ? max : 100
  const clamped = Math.min(100, Math.max(0, (value / safeMax) * 100))

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span id={labelId} className="font-medium text-foreground">
          {label}
        </span>
        {showPercent ? (
          <span className="tabular-nums text-muted-foreground">
            {formatNumber(Math.round(clamped))}%
          </span>
        ) : null}
      </div>
      <Progress
        value={clamped}
        aria-labelledby={labelId}
        className="h-2"
      />
    </div>
  )
}
