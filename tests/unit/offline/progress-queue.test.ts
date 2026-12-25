import { describe, expect, it, vi } from "vitest"

import {
  clearOfflineProgressQueue,
  enqueueOfflineProgress,
  flushOfflineProgressQueue,
  MAX_OFFLINE_PROGRESS_ITEMS,
  OFFLINE_PROGRESS_QUEUE_KEY,
  readOfflineProgressQueue,
  reconcileOfflineProgressUser,
  type OfflineProgressItem,
} from "@/features/offline/progress-queue"

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key)
    },
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

function makeItem(
  novelIndex: number,
  clientTs: string,
  overrides?: Partial<OfflineProgressItem>
): OfflineProgressItem {
  return {
    novelId: `00000000-0000-4000-8000-${String(novelIndex).padStart(12, "0")}`,
    chapterId: `11111111-1111-4111-8111-${String(novelIndex).padStart(12, "0")}`,
    paragraphIndex: novelIndex,
    percent: 0.5,
    clientTs,
    ...overrides,
  }
}

describe("offline progress queue", () => {
  it("keeps the latest clientTs per novel and caps at 50 novels", () => {
    const storage = createMemoryStorage()
    const userId = "user-a"

    // Newer timestamp should win over older timestamp for the same novel.
    enqueueOfflineProgress(
      userId,
      makeItem(1, "2026-12-20T10:00:05.000Z", { paragraphIndex: 12 }),
      storage
    )
    enqueueOfflineProgress(
      userId,
      makeItem(1, "2026-12-20T10:00:01.000Z", { paragraphIndex: 3 }),
      storage
    )

    const afterDedup = readOfflineProgressQueue(storage)
    expect(afterDedup?.items).toHaveLength(1)
    expect(afterDedup?.items[0]?.paragraphIndex).toBe(12)
    expect(afterDedup?.items[0]?.clientTs).toBe("2026-12-20T10:00:05.000Z")

    // Enqueue 60 distinct novels; only 50 newest should remain.
    for (let i = 1; i <= 60; i += 1) {
      const ts = new Date(Date.UTC(2026, 11, 20, 12, 0, i)).toISOString()
      enqueueOfflineProgress(userId, makeItem(i, ts), storage)
    }

    const capped = readOfflineProgressQueue(storage)
    expect(capped?.items).toHaveLength(MAX_OFFLINE_PROGRESS_ITEMS)
    expect(capped?.items[0]?.novelId).toBe(makeItem(60, "").novelId)
    expect(capped?.items.at(-1)?.novelId).toBe(makeItem(11, "").novelId)
  })

  it("clears queue on logout or user switch", () => {
    const storage = createMemoryStorage()
    enqueueOfflineProgress(
      "user-a",
      makeItem(1, "2026-12-20T10:00:00.000Z"),
      storage
    )

    // Switching to another user replaces previous user's queued entries.
    enqueueOfflineProgress(
      "user-b",
      makeItem(2, "2026-12-20T10:01:00.000Z"),
      storage
    )
    const afterSwitch = readOfflineProgressQueue(storage)
    expect(afterSwitch?.userId).toBe("user-b")
    expect(afterSwitch?.items.map((item) => item.novelId)).toEqual([
      makeItem(2, "").novelId,
    ])

    // Reconcile with different user or null wipes queue.
    reconcileOfflineProgressUser("user-c", storage)
    expect(readOfflineProgressQueue(storage)).toBeNull()

    enqueueOfflineProgress(
      "user-c",
      makeItem(3, "2026-12-20T10:02:00.000Z"),
      storage
    )
    clearOfflineProgressQueue(storage)
    expect(storage.getItem(OFFLINE_PROGRESS_QUEUE_KEY)).toBeNull()
  })

  it("flushes sequentially: removes 2xx, drops 4xx, keeps 429/5xx, stops on network error", async () => {
    const storage = createMemoryStorage()
    const userId = "user-a"
    const n1 = makeItem(1, "2026-12-20T10:04:00.000Z")
    const n2 = makeItem(2, "2026-12-20T10:03:00.000Z")
    const n3 = makeItem(3, "2026-12-20T10:02:00.000Z")
    const n4 = makeItem(4, "2026-12-20T10:01:00.000Z")

    for (const item of [n1, n2, n3, n4]) {
      enqueueOfflineProgress(userId, item, storage)
    }

    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push({
          url,
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        })
        if (url.includes(n1.novelId)) return new Response(null, { status: 204 })
        if (url.includes(n2.novelId)) return new Response(null, { status: 400 })
        if (url.includes(n3.novelId)) return new Response(null, { status: 429 })
        return new Response(null, { status: 204 })
      }
    )

    const result = await flushOfflineProgressQueue({
      expectedUserId: userId,
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: () => true,
    })

    expect(result).toEqual({
      sent: 1,
      dropped: 1,
      remaining: 2,
      unauthorized: false,
    })
    // Stopped at 429 on n3, so n4 was not attempted yet.
    expect(calls).toHaveLength(3)
    expect(calls[0]?.body.clientTs).toBe(n1.clientTs)

    // Next flush stops immediately on first network error and preserves remaining items.
    const networkFail = vi.fn(async () => {
      throw new TypeError("Failed to fetch")
    })
    const netResult = await flushOfflineProgressQueue({
      expectedUserId: userId,
      storage,
      fetchImpl: networkFail as unknown as typeof fetch,
      isOnline: () => true,
    })
    expect(netResult.remaining).toBe(2)
    expect(networkFail).toHaveBeenCalledTimes(1)
  })

  it("keeps queue intact and stops flush on 401, and skips network when offline", async () => {
    const storage = createMemoryStorage()
    const userId = "user-a"
    enqueueOfflineProgress(
      userId,
      makeItem(1, "2026-12-20T10:00:00.000Z"),
      storage
    )
    enqueueOfflineProgress(
      userId,
      makeItem(2, "2026-12-20T10:01:00.000Z"),
      storage
    )

    const fetchMock = vi.fn(async () => new Response(null, { status: 401 }))
    const offlineRes = await flushOfflineProgressQueue({
      expectedUserId: userId,
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: () => false,
    })
    expect(offlineRes.remaining).toBe(2)
    expect(fetchMock).not.toHaveBeenCalled()

    const unauthRes = await flushOfflineProgressQueue({
      expectedUserId: userId,
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: () => true,
    })
    expect(unauthRes).toEqual({
      sent: 0,
      dropped: 0,
      remaining: 2,
      unauthorized: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(readOfflineProgressQueue(storage)?.items).toHaveLength(2)

    // Signing out / switching user still clears the preserved queue.
    reconcileOfflineProgressUser(null, storage)
    expect(readOfflineProgressQueue(storage)).toBeNull()
  })

  it("preserves a newer clientTs enqueued while an older flush is in flight", async () => {
    const storage = createMemoryStorage()
    const userId = "user-a"
    const oldItem = makeItem(1, "2026-12-20T10:00:00.000Z", {
      paragraphIndex: 2,
    })
    const newerItem = makeItem(1, "2026-12-20T10:05:00.000Z", {
      paragraphIndex: 9,
    })
    enqueueOfflineProgress(userId, oldItem, storage)

    const fetchMock = vi.fn(async () => {
      // Simulate user continuing to read while request is in flight.
      enqueueOfflineProgress(userId, newerItem, storage)
      return new Response(null, { status: 204 })
    })

    const res = await flushOfflineProgressQueue({
      expectedUserId: userId,
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: () => true,
    })

    expect(res.sent).toBe(1)
    expect(res.remaining).toBe(1)
    expect(readOfflineProgressQueue(storage)?.items[0]?.clientTs).toBe(
      newerItem.clientTs
    )
  })

  it("checks the signed-in account before flushing when the caller does not know it", async () => {
    const storage = createMemoryStorage()
    const item = makeItem(1, "2026-12-20T10:00:00.000Z")
    const flushAs = async (me: Response) => {
      const urls: string[] = []
      const fetchImpl = (async (input: RequestInfo | URL) => {
        urls.push(String(input))
        return String(input) === "/api/v1/me" ? me : new Response(null, { status: 204 })
      }) as typeof fetch
      const result = await flushOfflineProgressQueue({ storage, fetchImpl, isOnline: () => true })
      return { result, urls }
    }

    // An unknown viewer (expired session, server error) keeps the queue without sending it.
    enqueueOfflineProgress("user-a", item, storage)
    const expired = await flushAs(new Response(null, { status: 401 }))
    expect(expired.result).toMatchObject({ sent: 0, remaining: 1, unauthorized: true })
    const failed = await flushAs(new Response(null, { status: 503 }))
    expect(failed.result).toMatchObject({ sent: 0, remaining: 1, unauthorized: false })

    const sameUser = await flushAs(Response.json({ profile: { id: "user-a" } }))
    expect(sameUser.result).toMatchObject({ sent: 1, remaining: 0 })
    expect(sameUser.urls).toHaveLength(2)

    // Another account must never receive the previous reader's progress.
    enqueueOfflineProgress("user-a", item, storage)
    const otherUser = await flushAs(Response.json({ profile: { id: "user-b" } }))
    expect(otherUser.result).toMatchObject({ sent: 0, remaining: 0 })
    expect(otherUser.urls).toEqual(["/api/v1/me"])
    expect(readOfflineProgressQueue(storage)).toBeNull()
  })
})
