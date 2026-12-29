"use client"

import * as React from "react"

let loaded = false
let loadPromise: Promise<void> | null = null

function ensureCjkFontsLoaded(): void {
  if (loaded || typeof document === "undefined") return
  if (!loadPromise) {
    loadPromise = import("@/components/fonts/cjk-fonts")
      .then(({ cjkSans, cjkSerif }) => {
        const root = document.documentElement
        const classes = `${cjkSans.variable} ${cjkSerif.variable}`
          .trim()
          .split(/\s+/)
          .filter(Boolean)
        if (classes.length > 0) {
          root.classList.add(...classes)
        }
        loaded = true
      })
      .catch(() => {
        // Keep system CJK fallback fonts on chunk load failure; allow retry later.
        loadPromise = null
      })
  }
}

export function useCjkFonts(active: boolean): void {
  React.useEffect(() => {
    if (!active) return
    ensureCjkFontsLoaded()
  }, [active])
}
