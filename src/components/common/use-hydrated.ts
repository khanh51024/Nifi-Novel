"use client"

import * as React from "react"

const subscribeNoop = () => () => {}

/**
 * Trả về false khi render ở server và trong lần render hydrate, sau đó là true.
 * Dùng khi dữ liệu (ví dụ cache TanStack Query dùng chung giữa hai Suspense) có thể đã sẵn sàng
 * trước khi component hydrate, khiến lần render đầu ở client khác HTML từ server.
 */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  )
}
