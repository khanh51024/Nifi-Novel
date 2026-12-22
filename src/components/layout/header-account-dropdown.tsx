"use client"

import * as React from "react"
import Link from "next/link"
import { LogOutIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export interface AccountMenuItem {
  readonly href: string
  readonly labelKey:
    | "nav.notifications"
    | "nav.history"
    | "nav.favorites"
    | "nav.bookmarks"
    | "nav.readerSettings"
    | "nav.securitySettings"
  readonly icon: React.ComponentType<{ className?: string }>
}

export interface HeaderAccountDropdownProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: readonly AccountMenuItem[]
  signingOut: boolean
  onSignOut: () => void
  returnFocusToRef: React.RefObject<HTMLButtonElement | null>
}

export function HeaderAccountDropdown({
  open,
  onOpenChange,
  items,
  signingOut,
  onSignOut,
  returnFocusToRef,
}: HeaderAccountDropdownProps) {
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
        aria-label={t("nav.accountMenuLabel")}
        className="w-56"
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
        <DropdownMenuLabel>{t("nav.accountNavLabel")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.map((item) => {
          const Icon = item.icon
          return (
            <DropdownMenuItem key={item.href} asChild>
              <Link href={item.href} className="cursor-pointer">
                <Icon aria-hidden="true" className="size-4" />
                <span>{t(item.labelKey)}</span>
              </Link>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={signingOut}
          onSelect={(event) => {
            event.preventDefault()
            onSignOut()
          }}
        >
          <LogOutIcon aria-hidden="true" className="size-4" />
          <span>{signingOut ? t("nav.signingOut") : t("nav.signOut")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
