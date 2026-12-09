"use client"

import * as React from "react"

const MobileMenuCloseContext = React.createContext<(() => void) | null>(null)

export function MobileMenuProvider({
  onClose,
  children,
}: {
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <MobileMenuCloseContext.Provider value={onClose}>
      {children}
    </MobileMenuCloseContext.Provider>
  )
}

export function useCloseMobileMenu(): (() => void) | undefined {
  return React.useContext(MobileMenuCloseContext) ?? undefined
}
