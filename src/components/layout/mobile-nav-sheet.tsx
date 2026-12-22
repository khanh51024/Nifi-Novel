"use client"

import * as React from "react"

import { SearchInput } from "@/components/common/search-input"
import { t } from "@/components/i18n/t"
import { MobileMenuProvider } from "@/components/layout/mobile-menu-context"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"

export interface MobileNavSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  searchValue: string
  onSearchValueChange: (value: string) => void
  onSearchSubmit: (query: string) => void
  navContent: React.ReactNode
  mobileAuth: React.ReactNode
  onCloseMenu: () => void
  returnFocusToRef: React.RefObject<HTMLButtonElement | null>
}

export function MobileNavSheet({
  open,
  onOpenChange,
  searchValue,
  onSearchValueChange,
  onSearchSubmit,
  navContent,
  mobileAuth,
  onCloseMenu,
  returnFocusToRef,
}: MobileNavSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[min(85vw,20rem)]"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus({ preventScroll: true })
          }
        }}
      >
        <SheetHeader>
          <SheetTitle>{t("app.name")}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-6">
          <SearchInput
            value={searchValue}
            onValueChange={onSearchValueChange}
            onSubmitQuery={onSearchSubmit}
          />

          <div className="flex flex-col gap-1">{navContent}</div>

          <div className="border-t border-border pt-3">
            <MobileMenuProvider onClose={onCloseMenu}>
              {mobileAuth}
            </MobileMenuProvider>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
