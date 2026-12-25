import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { expect, it } from "vitest"

import { refreshAfterWrite } from "@/features/admin/shared/refresh-after-write"

it("reloads a list whose first load started before the write", async () => {
  const client = new QueryClient()
  const pending: Array<(value: string) => void> = []
  const observer = new QueryObserver(client, {
    queryKey: ["admin", "users", "tim-kiem"],
    // Reading the signal lets cancelQueries abort the request, as fetchAdminUsers does.
    queryFn: ({ signal }) => {
      void signal
      return new Promise<string>((resolve) => pending.push(resolve))
    },
  })
  const unsubscribe = observer.subscribe(() => {})
  try {
    expect(pending).toHaveLength(1)

    const refreshed = refreshAfterWrite(client, ["admin", "users"])
    pending[0]("vai trò cũ")
    await expect.poll(() => pending.length).toBe(2)
    pending[1]("vai trò mới")
    await refreshed

    expect(observer.getCurrentResult().data).toBe("vai trò mới")
  } finally {
    unsubscribe()
    client.clear()
  }
})
