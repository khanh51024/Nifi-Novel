"use client"

import * as React from "react"
import {
  BookOpenTextIcon,
  CheckIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react"

import type { ThemePreference } from "@/components/common/theme-provider"
import { t } from "@/components/i18n/t"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference
  labelKey: "theme.system" | "theme.light" | "theme.dark" | "theme.sepia"
  icon: React.ComponentType<{ className?: string }>
}> = [
  { value: "light", labelKey: "theme.light", icon: SunIcon },
  { value: "dark", labelKey: "theme.dark", icon: MoonIcon },
  { value: "sepia", labelKey: "theme.sepia", icon: BookOpenTextIcon },
  { value: "system", labelKey: "theme.system", icon: MonitorIcon },
]

export interface ThemeToggleMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  theme: ThemePreference
  onSelectTheme: (next: ThemePreference) => void
  returnFocusToRef: React.RefObject<HTMLButtonElement | null>
}

export function ThemeToggleMenu({
  open,
  onOpenChange,
  theme,
  onSelectTheme,
  returnFocusToRef,
}: ThemeToggleMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          tabIndex={-1}
          className="pointer-events-none absolute inset-0"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        // Trigger của Radix là span ẩn, nên tự đặt tên cho menu.
        aria-labelledby={undefined}
        aria-label={t("nav.themeMenu")}
        onPointerDownOutside={(event) => {
          const trigger = returnFocusToRef.current
          if (trigger && trigger.contains(event.target as Node)) {
            event.preventDefault()
          }
        }}
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus({ preventScroll: true })
          }
        }}
      >
        {THEME_OPTIONS.map((option) => {
          const Icon = option.icon
          const selected = theme === option.value
          return (
            <DropdownMenuItem
              key={option.value}
              onSelect={() => onSelectTheme(option.value)}
              aria-checked={selected}
              role="menuitemradio"
              className="justify-between gap-3"
            >
              <span className="flex items-center gap-2">
                <Icon className="size-4" aria-hidden="true" />
                <span>{t(option.labelKey)}</span>
              </span>
              {selected ? (
                <CheckIcon className="size-4 text-primary" aria-hidden="true" />
              ) : null}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
