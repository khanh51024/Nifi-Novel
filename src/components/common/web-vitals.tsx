"use client"

import { SpeedInsights } from "@vercel/speed-insights/next"

import { publicVitalsUrl } from "@/lib/utils/web-vitals-url"

/** Số đo Core Web Vitals từ người dùng thật. Chỉ render khi chạy trên Vercel. */
export function WebVitals() {
  return (
    <SpeedInsights
      beforeSend={(event) => {
        const url = publicVitalsUrl(event.url)
        return url ? { ...event, url } : null
      }}
    />
  )
}
