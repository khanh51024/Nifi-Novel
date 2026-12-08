import { cn } from "cn"
import { Loader2Icon } from "lucide-react"

import { t } from "@/components/i18n/t"

export interface SpinnerProps {
  size?: "sm" | "md" | "lg"
  label?: string
  className?: string
}

const SIZE_CLASSES: Record<NonNullable<SpinnerProps["size"]>, string> = {
  sm: "size-4",
  md: "size-5",
  lg: "size-7",
}

export function Spinner({ size = "md", label, className }: SpinnerProps) {
  const accessibleLabel = label ?? t("common.states.loading")

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn("inline-flex items-center justify-center gap-2", className)}
    >
      <Loader2Icon
        aria-hidden="true"
        className={cn(
          "animate-spin text-muted-foreground motion-reduce:animate-none",
          SIZE_CLASSES[size]
        )}
      />
      <span className="sr-only">{accessibleLabel}</span>
    </span>
  )
}
