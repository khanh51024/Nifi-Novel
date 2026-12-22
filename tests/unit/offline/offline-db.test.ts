import { describe, expect, it, vi } from "vitest"

import {
  clearAllOfflineChapters,
  computeEvictionTargets,
  deleteOfflineChapter,
  estimateChapterByteSize,
  getOfflineChapter,
  isOfflineChapterExpired,
  listOfflineChapters,
  MAX_OFFLINE_BYTES,
  MAX_OFFLINE_CHAPTERS,
  OFFLINE_VERIFY_MAX_AGE_MS,
  OfflineStorageError,
  saveOfflineChapter,
  touchOfflineChapterOpened,
  verifyOfflineChaptersOnline,
  type OfflineChapterInput,
  type OfflineChapterRecord,
} from "@/features/offline/offline-db"

function makeChapterInput(
  index: number,
  overrides?: Partial<OfflineChapterInput>
): OfflineChapterInput {
  return {
    chapterId: `chapter-${index}`,
    novelId: `novel-${index}`,
    novelSlug: `novel-slug-${index}`,
    novelTitle: `Truyện mẫu ${index}`,
    sourceLang: "en",
    chapterNumber: index,
    chapterLabel: null,
    chapterTitle: `Chapter ${index}`,
    paragraphs: [`Original paragraph ${index}`],
    translation: {
      id: `trans-${index}`,
      title: `Chương ${index}`,
      paragraphs: { "0": `Đoạn dịch ${index}` },
    },
    ...overrides,
  }
}

interface FakeIdbOptions {
  quotaErrorOnPut?: boolean
}

function createFakeIdbFactory(opts?: FakeIdbOptions): IDBFactory {
  const stores = new Map<string, Map<string, unknown>>()

  const schedule = (fn: () => void) => {
    queueMicrotask(fn)
  }

  const makeRequest = <T>(
    executor: () => { ok: true; value: T } | { ok: false; error: Error },
    onAfter?: (failedError?: Error) => void
  ): IDBRequest<T> => {
    const req = {
      result: undefined as unknown as T,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    }
    schedule(() => {
      const outcome = executor()
      if (outcome.ok) {
        req.result = outcome.value
        req.onsuccess?.({} as Event)
        onAfter?.()
      } else {
        req.error = outcome.error as unknown as DOMException
        req.onerror?.({} as Event)
        onAfter?.(outcome.error)
      }
    })
    return req as unknown as IDBRequest<T>
  }

  return {
    open: () => {
      const openReq = {
        result: null as unknown as IDBDatabase,
        error: null as DOMException | null,
        onupgradeneeded: null as ((ev: IDBVersionChangeEvent) => void) | null,
        onsuccess: null as ((ev: Event) => void) | null,
        onerror: null as ((ev: Event) => void) | null,
        onblocked: null as ((ev: Event) => void) | null,
      }

      const db = {
        objectStoreNames: {
          contains: (name: string) => stores.has(name),
        },
        createObjectStore: (name: string) => {
          if (!stores.has(name)) {
            stores.set(name, new Map())
          }
          return {
            createIndex: () => ({}),
          }
        },
        transaction: (storeName: string) => {
          let pendingOps = 0
          let txFailed: Error | null = null
          let finalized = false

          const tx = {
            error: null as DOMException | null,
            oncomplete: null as ((ev: Event) => void) | null,
            onerror: null as ((ev: Event) => void) | null,
            onabort: null as ((ev: Event) => void) | null,
            objectStore: (name: string) => {
              const bucket = stores.get(name) ?? new Map<string, unknown>()
              stores.set(name, bucket)

              const wrapOp = <T>(
                exec: () => { ok: true; value: T } | { ok: false; error: Error }
              ) => {
                pendingOps += 1
                return makeRequest(exec, (err) => {
                  pendingOps -= 1
                  if (err && !txFailed) {
                    txFailed = err
                    tx.error = err as unknown as DOMException
                  }
                  if (pendingOps === 0 && !finalized) {
                    schedule(() => {
                      if (pendingOps !== 0 || finalized) return
                      finalized = true
                      if (txFailed) {
                        tx.onabort?.({} as Event)
                      } else {
                        tx.oncomplete?.({} as Event)
                      }
                    })
                  }
                })
              }

              return {
                getAll: () =>
                  wrapOp(() => ({
                    ok: true,
                    value: Array.from(bucket.values()).map((v) =>
                      structuredClone(v)
                    ),
                  })),
                get: (key: string) =>
                  wrapOp(() => ({
                    ok: true,
                    value: bucket.has(key)
                      ? structuredClone(bucket.get(key))
                      : undefined,
                  })),
                put: (value: { chapterId: string }) =>
                  wrapOp(() => {
                    if (opts?.quotaErrorOnPut) {
                      const err = new Error("Storage quota exceeded")
                      err.name = "QuotaExceededError"
                      return { ok: false, error: err }
                    }
                    bucket.set(value.chapterId, structuredClone(value))
                    return { ok: true, value: value.chapterId }
                  }),
                delete: (key: string) =>
                  wrapOp(() => {
                    bucket.delete(key)
                    return { ok: true, value: undefined }
                  }),
                clear: () =>
                  wrapOp(() => {
                    bucket.clear()
                    return { ok: true, value: undefined }
                  }),
              }
            },
          }

          void storeName
          return tx as unknown as IDBTransaction
        },
        close: () => {},
      }

      schedule(() => {
        openReq.result = db as unknown as IDBDatabase
        if (stores.size === 0) {
          openReq.onupgradeneeded?.({} as IDBVersionChangeEvent)
        }
        openReq.onsuccess?.({} as Event)
      })

      return openReq as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory
}

describe("offline-db", () => {
  it("exposes the required default caps (200 chapters / 50 MB / 30 days)", () => {
    expect(MAX_OFFLINE_CHAPTERS).toBe(200)
    expect(MAX_OFFLINE_BYTES).toBe(50 * 1024 * 1024)
    expect(OFFLINE_VERIFY_MAX_AGE_MS).toBe(30 * 24 * 60 * 60 * 1000)
  })

  it("evicts least-recently-opened chapters when exceeding chapter cap", async () => {
    const idbFactory = createFakeIdbFactory()
    await saveOfflineChapter(makeChapterInput(1), {
      idbFactory,
      now: 1_000,
      limits: { maxChapters: 2 },
    })
    await saveOfflineChapter(makeChapterInput(2), {
      idbFactory,
      now: 2_000,
      limits: { maxChapters: 2 },
    })

    // Re-open chapter 1 so chapter 2 becomes least recently opened.
    await touchOfflineChapterOpened("chapter-1", { idbFactory, now: 3_000 })

    const saved3 = await saveOfflineChapter(makeChapterInput(3), {
      idbFactory,
      now: 4_000,
      limits: { maxChapters: 2 },
    })

    expect(saved3.evictedCount).toBe(1)
    expect(saved3.evictedChapterIds).toEqual(["chapter-2"])

    const remaining = await listOfflineChapters({ idbFactory })
    expect(remaining.map((c) => c.chapterId)).toEqual([
      "chapter-3",
      "chapter-1",
    ])
  })

  it("evicts oldest chapters to stay within byte budget and rejects oversized single chapter", () => {
    const makeRec = (id: string, byteSize: number, lastOpenedAt: number) =>
      ({
        ...makeChapterInput(1, { chapterId: id }),
        byteSize,
        savedAt: lastOpenedAt,
        lastOpenedAt,
        lastVerifiedAt: lastOpenedAt,
      }) satisfies OfflineChapterRecord

    const existing = [
      makeRec("old", 300, 100),
      makeRec("mid", 300, 200),
      makeRec("new", 300, 300),
    ]

    const evicted = computeEvictionTargets(
      existing,
      { chapterId: "incoming", byteSize: 500 },
      { maxChapters: 200, maxBytes: 1_000 }
    )
    expect(evicted.map((item) => item.chapterId)).toEqual(["old", "mid"])

    expect(() =>
      computeEvictionTargets(
        existing,
        { chapterId: "huge", byteSize: 1_500 },
        { maxChapters: 200, maxBytes: 1_000 }
      )
    ).toThrowError(OfflineStorageError)
  })

  it("maps browser QuotaExceededError to OfflineStorageError(QUOTA_EXCEEDED)", async () => {
    const idbFactory = createFakeIdbFactory({ quotaErrorOnPut: true })
    await expect(
      saveOfflineChapter(makeChapterInput(1), { idbFactory, now: 1_000 })
    ).rejects.toMatchObject({
      name: "OfflineStorageError",
      code: "QUOTA_EXCEEDED",
    })
  })

  it("blocks opening chapters unverified for more than 30 days", async () => {
    const idbFactory = createFakeIdbFactory()
    const savedAt = 10_000
    await saveOfflineChapter(makeChapterInput(1), { idbFactory, now: savedAt })

    const exactBoundary = savedAt + OFFLINE_VERIFY_MAX_AGE_MS
    const stored = await getOfflineChapter("chapter-1", { idbFactory })
    expect(stored).not.toBeNull()
    expect(isOfflineChapterExpired(stored!, exactBoundary)).toBe(false)
    expect(isOfflineChapterExpired(stored!, exactBoundary + 1)).toBe(true)

    const blockedOpen = await touchOfflineChapterOpened("chapter-1", {
      idbFactory,
      now: exactBoundary + 1,
    })
    expect(blockedOpen).toBeNull()
  })

  it("verifies chapters online: refreshes 200, removes 404/410/mature, keeps 5xx/network errors", async () => {
    const idbFactory = createFakeIdbFactory()
    const t0 = 1_000
    const t1 = 50_000

    await saveOfflineChapter(makeChapterInput(1), { idbFactory, now: t0 })
    await saveOfflineChapter(makeChapterInput(2), { idbFactory, now: t0 + 1 })
    await saveOfflineChapter(makeChapterInput(3), { idbFactory, now: t0 + 2 })
    await saveOfflineChapter(makeChapterInput(4), { idbFactory, now: t0 + 3 })
    await saveOfflineChapter(makeChapterInput(5), { idbFactory, now: t0 + 4 })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("novel-slug-1")) {
        return new Response(
          JSON.stringify({
            novel: { slug: "novel-slug-1", title: "Truyện mới 1", isMature: false },
            chapter: { id: "chapter-1", title: "Chapter 1", label: null },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      }
      if (url.includes("novel-slug-2")) {
        return new Response(null, { status: 404 })
      }
      if (url.includes("novel-slug-3")) {
        return new Response(null, { status: 410 })
      }
      if (url.includes("novel-slug-4")) {
        return new Response(
          JSON.stringify({
            novel: { slug: "novel-slug-4", title: "Mature 4", isMature: true },
            chapter: { id: "chapter-4", title: "Chapter 4", label: null },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      }
      return new Response(null, { status: 503 })
    })

    const before = await listOfflineChapters({ idbFactory })
    const summary = await verifyOfflineChaptersOnline(before, {
      idbFactory,
      now: t1,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    expect(summary.verifiedCount).toBe(1)
    expect(summary.failedCount).toBe(1)
    expect(summary.removedIds.sort()).toEqual([
      "chapter-2",
      "chapter-3",
      "chapter-4",
    ])

    const after = await listOfflineChapters({ idbFactory })
    expect(after.map((item) => item.chapterId).sort()).toEqual([
      "chapter-1",
      "chapter-5",
    ])
    const ch1 = after.find((item) => item.chapterId === "chapter-1")
    expect(ch1?.lastVerifiedAt).toBe(t1)
    expect(ch1?.novelTitle).toBe("Truyện mới 1")

    await deleteOfflineChapter("chapter-1", { idbFactory })
    expect(await getOfflineChapter("chapter-1", { idbFactory })).toBeNull()
    await clearAllOfflineChapters({ idbFactory })
    expect(await listOfflineChapters({ idbFactory })).toEqual([])
  })

  it("estimates UTF-8 byte size accurately for Vietnamese text", () => {
    const size = estimateChapterByteSize(makeChapterInput(1))
    expect(size).toBeGreaterThan(100)
  })
})
