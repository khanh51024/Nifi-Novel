"use client"

import * as React from "react"
import { cn } from "cn"
import { AlertCircleIcon } from "lucide-react"

import { formatNumber, t } from "@/components/i18n/t"
import { Label } from "@/components/ui/label"

export interface FormFieldCounter {
  current?: number
  max: number
}

type FieldControlProps = {
  id?: string
  "aria-invalid"?: boolean
  "aria-describedby"?: string
  "aria-required"?: boolean
}

export interface FormFieldProps {
  label: string
  htmlFor?: string
  hint?: string
  error?: string
  required?: boolean
  /**
   * Show "(bắt buộc)" when required, or "(không bắt buộc)" when optional
   * (theo §6.7.4: chọn nhãn ít xuất hiện hơn trong form).
   */
  requirementHint?: "required" | "optional" | "none"
  counter?: FormFieldCounter
  className?: string
  children: React.ReactElement<FieldControlProps>
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  requirementHint,
  counter,
  className,
  children,
}: FormFieldProps) {
  const generatedId = React.useId()
  const controlId = htmlFor ?? children.props.id ?? `field-${generatedId}`
  const hintId = hint ? `${controlId}-hint` : undefined
  const errorId = error ? `${controlId}-error` : undefined
  const counterId = counter ? `${controlId}-counter` : undefined

  const currentCount = counter?.current ?? 0
  const maxCount = counter?.max ?? 0
  const showCounter =
    Boolean(counter) &&
    maxCount > 0 &&
    (currentCount >= maxCount * 0.8 || Boolean(error))

  const describedBy = [
    children.props["aria-describedby"],
    hintId,
    errorId,
    showCounter ? counterId : undefined,
  ]
    .filter(Boolean)
    .join(" ")

  const mode =
    requirementHint ?? (required ? "required" : "none")

  const control = React.cloneElement(children, {
    id: controlId,
    "aria-invalid": Boolean(error) || children.props["aria-invalid"],
    "aria-describedby": describedBy || undefined,
    "aria-required": required || children.props["aria-required"],
  })

  const remaining = Math.max(0, maxCount - currentCount)
  const isOverLimit = currentCount > maxCount

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={controlId} className="text-sm font-medium text-foreground">
          <span>{label}</span>
          {mode === "required" ? (
            <span className="ml-1 font-normal text-muted-foreground">
              {t("common.form.requiredMark")}
            </span>
          ) : mode === "optional" ? (
            <span className="ml-1 font-normal text-muted-foreground">
              {t("common.form.optionalMark")}
            </span>
          ) : null}
        </Label>
      </div>

      {control}

      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs">
        <div className="min-w-0 flex-1 space-y-1">
          {error ? (
            <p
              id={errorId}
              role="alert"
              className="flex items-start gap-1.5 font-medium text-destructive-text"
            >
              <AlertCircleIcon
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0"
              />
              <span>{error}</span>
            </p>
          ) : null}
          {hint ? (
            <p id={hintId} className="text-muted-foreground">
              {hint}
            </p>
          ) : null}
        </div>

        {showCounter ? (
          <p
            id={counterId}
            aria-live="polite"
            className={cn(
              "shrink-0 tabular-nums",
              isOverLimit
                ? "font-medium text-destructive-text"
                : "text-muted-foreground"
            )}
          >
            {isOverLimit
              ? t("common.form.charCount", {
                  count: formatNumber(currentCount),
                  max: formatNumber(maxCount),
                })
              : t("common.form.charsRemaining", {
                  remaining: formatNumber(remaining),
                  max: formatNumber(maxCount),
                })}
          </p>
        ) : null}
      </div>
    </div>
  )
}

export interface FormErrorSummaryProps {
  errors: Array<{ id?: string; message: string }>
  className?: string
}

export function FormErrorSummary({ errors, className }: FormErrorSummaryProps) {
  if (errors.length === 0) return null

  return (
    <div
      role="alert"
      tabIndex={-1}
      className={cn(
        "rounded-lg border border-destructive-border bg-destructive-bg p-3 text-sm text-destructive-text",
        className
      )}
    >
      <p className="flex items-center gap-2 font-medium">
        <AlertCircleIcon aria-hidden="true" className="size-4 shrink-0" />
        <span>
          {t("common.form.errorSummaryTitle", {
            count: formatNumber(errors.length),
          })}
        </span>
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {errors.map((item, idx) => (
          <li key={item.id ?? `${idx}-${item.message}`}>
            {item.id ? (
              <a
                href={`#${item.id}`}
                className="underline underline-offset-2 hover:opacity-80"
              >
                {item.message}
              </a>
            ) : (
              item.message
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
