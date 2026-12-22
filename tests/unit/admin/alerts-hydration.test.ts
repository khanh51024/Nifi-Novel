import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ComponentType } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ADMIN_ALERTS_QUERY_KEY } from "@/features/admin/alerts/admin-alerts-api"
import { AdminAlertsSection } from "@/features/admin/alerts/admin-alerts-section"
import { AdminNav } from "@/features/admin/shared/admin-nav"
import type { OpsAlert } from "@/lib/contracts/admin"

const alert: OpsAlert = {
  id: "00000000-0000-4000-8000-000000003600",
  kind: "manual_queue_backlog",
  severity: "warning",
  details: { pendingCount: 58, limit: 50 },
  firstSeen: "2026-11-15T00:00:00Z",
  lastSeen: "2026-11-15T00:00:00Z",
  count: 1,
  acknowledgedAt: null,
  acknowledgedBy: null,
}

function render(component: ComponentType, cached: boolean) {
  const client = new QueryClient()
  if (cached) client.setQueryData(ADMIN_ALERTS_QUERY_KEY("open"), [alert])
  const html = renderToString(
    createElement(QueryClientProvider, { client }, createElement(component))
  )
  client.clear()
  return html
}

// React dùng server snapshot cho cả lần render hydrate. Hai component nằm ở hai Suspense khác nhau và
// dùng chung cache, nên cache có thể đã đầy trước khi component thứ hai hydrate (React #418).
describe("hydrate cảnh báo vận hành khi cache đã có dữ liệu", () => {
  it.each([
    ["AdminNav", AdminNav],
    ["AdminAlertsSection", AdminAlertsSection],
  ] as const)("%s: lần render đầu giống HTML từ server", (_name, component) => {
    expect(render(component, true)).toBe(render(component, false))
  })
})
