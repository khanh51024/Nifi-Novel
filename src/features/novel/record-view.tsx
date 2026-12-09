"use client"

import * as React from "react"

export function RecordView({ novelId }: { novelId: string }) {
  const recordedIdRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (recordedIdRef.current === novelId) return
    recordedIdRef.current = novelId

    void fetch(`/api/v1/novels/${encodeURIComponent(novelId)}/view`, {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => {
      // Ignore view-recording failures silently.
    })
  }, [novelId])

  return null
}
