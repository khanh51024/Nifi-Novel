"use client"

import { READER_INIT_SCRIPT } from "@/lib/security/inline-scripts"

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
