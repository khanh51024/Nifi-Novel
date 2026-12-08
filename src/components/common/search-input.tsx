"use client"

import * as React from "react"
import { cn } from "cn"
import { SearchIcon, XIcon } from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { t } from "@/components/i18n/t"
import { Input } from "@/components/ui/input"

export interface SearchInputProps
  extends Omit<
    React.ComponentProps<"input">,
    "type" | "value" | "defaultValue" | "onChange" | "onSubmit"
  > {
  value?: string
  defaultValue?: string
  debounceMs?: number
  minChars?: number
  label?: string
  onSearch?: (query: string) => void
  onSubmitQuery?: (query: string) => void
  onValueChange?: (value: string) => void
}

export function SearchInput({
  value: controlledValue,
  defaultValue = "",
  debounceMs = 300,
  minChars = 2,
  label,
  placeholder,
  onSearch,
  onSubmitQuery,
  onValueChange,
  className,
  id,
  ...props
}: SearchInputProps) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue)
  const isControlled = controlledValue !== undefined
  const value = isControlled ? controlledValue : uncontrolledValue

  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const generatedId = React.useId()
  const hintId = `${id ?? generatedId}-min-hint`

  const trimmed = value.trim()
  const showMinCharsHint = trimmed.length > 0 && trimmed.length < minChars

  const clearPendingTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  React.useEffect(() => {
    return () => clearPendingTimer()
  }, [clearPendingTimer])

  const emitSearch = React.useCallback(
    (nextValue: string, immediate: boolean) => {
      clearPendingTimer()
      const nextTrimmed = nextValue.trim()
      if (nextTrimmed.length > 0 && nextTrimmed.length < minChars) {
        return
      }

      if (immediate || debounceMs <= 0) {
        onSearch?.(nextTrimmed)
        return
      }

      timerRef.current = setTimeout(() => {
        onSearch?.(nextTrimmed)
      }, debounceMs)
    },
    [clearPendingTimer, debounceMs, minChars, onSearch]
  )

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value
    if (!isControlled) {
      setUncontrolledValue(nextValue)
    }
    onValueChange?.(nextValue)
    emitSearch(nextValue, false)
  }

  const handleClear = () => {
    if (!isControlled) {
      setUncontrolledValue("")
    }
    onValueChange?.("")
    emitSearch("", true)
    inputRef.current?.focus()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      clearPendingTimer()
      if (trimmed.length === 0 || trimmed.length >= minChars) {
        onSearch?.(trimmed)
        onSubmitQuery?.(trimmed)
      }
    }
    props.onKeyDown?.(event)
  }

  return (
    <div className={cn("w-full", className)}>
      <div className="relative flex items-center">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
        />
        <Input
          ref={inputRef}
          id={id}
          type="search"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          aria-label={label ?? t("common.search.label")}
          aria-describedby={showMinCharsHint ? hintId : props["aria-describedby"]}
          placeholder={placeholder ?? t("common.search.placeholder")}
          enterKeyHint="search"
          className="h-9 pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
          {...props}
        />
        {value.length > 0 ? (
          <div className="absolute right-1">
            <IconButton
              icon={<XIcon className="size-3.5" />}
              label={t("common.search.clearLabel")}
              size="icon-xs"
              variant="ghost"
              onClick={handleClear}
            />
          </div>
        ) : null}
      </div>
      {showMinCharsHint ? (
        <p
          id={hintId}
          aria-live="polite"
          className="mt-1 text-xs text-muted-foreground"
        >
          {t("common.search.minCharsHint", { min: minChars })}
        </p>
      ) : null}
    </div>
  )
}
