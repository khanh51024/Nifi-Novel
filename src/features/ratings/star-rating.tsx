"use client"

import * as React from "react"
import { cn } from "cn"
import { StarIcon } from "lucide-react"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"

import { formatNumber, t } from "@/components/i18n/t"

const STARS = [1, 2, 3, 4, 5] as const
type StarScore = (typeof STARS)[number]

const STAR_OPTION_LABEL_KEY: Record<
  StarScore,
  | "ratings.stars.option1"
  | "ratings.stars.option2"
  | "ratings.stars.option3"
  | "ratings.stars.option4"
  | "ratings.stars.option5"
> = {
  1: "ratings.stars.option1",
  2: "ratings.stars.option2",
  3: "ratings.stars.option3",
  4: "ratings.stars.option4",
  5: "ratings.stars.option5",
}

const STAR_SHORT_LABEL_KEY: Record<
  StarScore,
  | "ratings.stars.short1"
  | "ratings.stars.short2"
  | "ratings.stars.short3"
  | "ratings.stars.short4"
  | "ratings.stars.short5"
> = {
  1: "ratings.stars.short1",
  2: "ratings.stars.short2",
  3: "ratings.stars.short3",
  4: "ratings.stars.short4",
  5: "ratings.stars.short5",
}

export interface StarRatingRadioProps {
  value: number | null
  onChange: (score: number) => void
  disabled?: boolean
  invalid?: boolean
  labelledBy?: string
  describedBy?: string
  firstOptionRef?: React.RefObject<HTMLButtonElement | null>
  className?: string
}

export function StarRatingRadio({
  value,
  onChange,
  disabled = false,
  invalid = false,
  labelledBy,
  describedBy,
  firstOptionRef,
  className,
}: StarRatingRadioProps) {
  const [hovered, setHovered] = React.useState<number | null>(null)
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const activeScore = hovered ?? value ?? 0
  const captionScore =
    activeScore >= 1 && activeScore <= 5 ? (activeScore as StarScore) : null

  const selectAndFocus = React.useCallback(
    (nextStar: StarScore) => {
      onChange(nextStar)
      itemRefs.current[nextStar - 1]?.focus()
    },
    [onChange]
  )

  const handleStarKeyDown = React.useCallback(
    (star: StarScore, event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault()
        const next = (star === 5 ? 1 : star + 1) as StarScore
        selectAndFocus(next)
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault()
        const prev = (star === 1 ? 5 : star - 1) as StarScore
        selectAndFocus(prev)
      } else if (event.key === "Home") {
        event.preventDefault()
        selectAndFocus(1)
      } else if (event.key === "End") {
        event.preventDefault()
        selectAndFocus(5)
      }
    },
    [disabled, selectAndFocus]
  )

  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <RadioGroupPrimitive.Root
        orientation="horizontal"
        value={value !== null ? String(value) : ""}
        onValueChange={(raw) => {
          const parsed = Number(raw)
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) {
            onChange(parsed)
          }
        }}
        disabled={disabled}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required="true"
        onMouseLeave={() => setHovered(null)}
        className="inline-flex items-center gap-1"
      >
        {STARS.map((star) => {
          const filled = star <= activeScore
          return (
            <RadioGroupPrimitive.Item
              key={star}
              ref={(node) => {
                itemRefs.current[star - 1] = node
                if (star === 1 && firstOptionRef) {
                  firstOptionRef.current = node
                }
              }}
              value={String(star)}
              aria-label={t(STAR_OPTION_LABEL_KEY[star])}
              onKeyDown={(event) => handleStarKeyDown(star, event)}
              onMouseEnter={() => {
                if (!disabled) setHovered(star)
              }}
              onFocus={() => setHovered(null)}
              className={cn(
                "inline-flex size-9 cursor-pointer items-center justify-center rounded-md border border-transparent transition-colors outline-none",
                "hover:bg-accent/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                "disabled:cursor-not-allowed disabled:opacity-50",
                filled ? "text-warning-text" : "text-muted-foreground/50"
              )}
            >
              <StarIcon
                aria-hidden="true"
                className={cn(
                  "size-6 transition-transform",
                  filled && "fill-current"
                )}
              />
            </RadioGroupPrimitive.Item>
          )
        })}
      </RadioGroupPrimitive.Root>

      <span className="min-h-5 text-sm font-medium text-muted-foreground">
        {captionScore
          ? t(STAR_SHORT_LABEL_KEY[captionScore])
          : t("ratings.stars.unselected")}
      </span>
    </div>
  )
}

export interface StarRatingDisplayProps {
  score: number
  size?: "sm" | "md"
  className?: string
}

export function StarRatingDisplay({
  score,
  size = "sm",
  className,
}: StarRatingDisplayProps) {
  const clamped = Math.max(0, Math.min(5, score))
  const isWhole = Number.isInteger(clamped)
  const formattedScore = formatNumber(clamped, {
    minimumFractionDigits: isWhole ? 0 : 1,
    maximumFractionDigits: 1,
  })
  const iconSize = size === "md" ? "size-5" : "size-4"

  return (
    <span
      role="img"
      aria-label={t("ratings.stars.displayAria", { score: formattedScore })}
      className={cn("inline-flex items-center gap-0.5", className)}
    >
      {STARS.map((star) => {
        const fillPercent = Math.max(0, Math.min(1, clamped - (star - 1)))
        if (fillPercent >= 0.75) {
          return (
            <StarIcon
              key={star}
              aria-hidden="true"
              className={cn(iconSize, "fill-current text-warning-text")}
            />
          )
        }
        if (fillPercent >= 0.25) {
          return (
            <span
              key={star}
              aria-hidden="true"
              className={cn("relative inline-flex", iconSize)}
            >
              <StarIcon
                className={cn(iconSize, "text-muted-foreground/40")}
              />
              <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                <StarIcon
                  className={cn(iconSize, "fill-current text-warning-text")}
                />
              </span>
            </span>
          )
        }
        return (
          <StarIcon
            key={star}
            aria-hidden="true"
            className={cn(iconSize, "text-muted-foreground/40")}
          />
        )
      })}
    </span>
  )
}
