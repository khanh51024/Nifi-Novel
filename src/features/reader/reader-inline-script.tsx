"use client"

import { READER_INIT_SCRIPT } from "@/features/reader/reader-settings-store"

// Runs inline before first paint on hard navigation; switched to text/plain on client navigation
// per Next.js preventing-flash-before-hydration guide so React skips re-evaluating script text.
export function ReaderInlineScript() {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: READER_INIT_SCRIPT }}
    />
  )
}
