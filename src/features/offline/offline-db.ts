import type { ChapterPayload } from "@/lib/contracts/catalog"

export const OFFLINE_DB_NAME = "nifinovel-offline"
export const OFFLINE_DB_VERSION = 1
export const OFFLINE_CHAPTERS_STORE = "chapters"
export const MAX_OFFLINE_CHAPTERS = 200
export const MAX_OFFLINE_BYTES = 50 * 1024 * 1024
export const OFFLINE_VERIFY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
export const OFFLINE_VERIFY_INTERVAL_MS = 24 * 60 * 60 * 1000
export const MAX_OFFLINE_VERIFY_PER_RUN = 10

export type OfflineStorageErrorCode = "UNSUPPORTED" | "QUOTA_EXCEEDED" | "UNKNOWN"

export class OfflineStorageError extends Error {
  readonly code: OfflineStorageErrorCode

  constructor(code: OfflineStorageErrorCode, message?: string) {
    super(message ?? code)
    this.name = "OfflineStorageError"
    this.code = code
  }
}

export interface OfflineChapterTranslation {
  id: string
  title: string | null
  paragraphs: Record<string, string>
}

export interface OfflineChapterInput {
  chapterId: string
  novelId: string
  novelSlug: string
  novelTitle: string
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  chapterNumber: number
  chapterLabel: string | null
  chapterTitle: string
  paragraphs: string[]
  translation: OfflineChapterTranslation | null
}

export interface OfflineChapterRecord extends OfflineChapterInput {
  byteSize: number
  savedAt: number
  lastOpenedAt: number
  lastVerifiedAt: number
}

export interface OfflineStorageLimits {
  maxChapters?: number
  maxBytes?: number
}

export interface OfflineDbOptions {
  idbFactory?: IDBFactory
  now?: number
}

export interface SaveOfflineChapterResult {
  record: OfflineChapterRecord
  evictedCount: number
  evictedChapterIds: string[]
}

export interface VerifyOfflineChaptersResult {
  verifiedCount: number
  removedIds: string[]
  failedCount: number
  skippedCount: number
  deferredCount: number
  rateLimited: boolean
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const err = error as { name?: unknown; code?: unknown; message?: unknown }
  if (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED"
  ) {
    return true
  }
  if (err.code === 22 || err.code === 1014) {
    return true
  }
  return typeof err.name === "string" && /quota/i.test(err.name)
}

function resolveIdbFactory(override?: IDBFactory): IDBFactory | null {
  if (override) return override
  if (typeof globalThis === "undefined") return null
  try {
    return globalThis.indexedDB ?? null
  } catch {
    return null
  }
}

export function isOfflineStorageSupported(idbFactory?: IDBFactory): boolean {
  return resolveIdbFactory(idbFactory) !== null
}

export function estimateChapterByteSize(
  input: Pick<
    OfflineChapterInput,
    | "chapterId"
    | "novelId"
    | "novelSlug"
    | "novelTitle"
    | "sourceLang"
    | "chapterNumber"
    | "chapterLabel"
    | "chapterTitle"
    | "paragraphs"
    | "translation"
  >
): number {
  const serialized = JSON.stringify(input)
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(serialized).byteLength
  }
  return serialized.length * 2
}

export function isOfflineChapterExpired(
  record: Pick<OfflineChapterRecord, "lastVerifiedAt">,
  now: number = Date.now()
): boolean {
  return now - record.lastVerifiedAt > OFFLINE_VERIFY_MAX_AGE_MS
}

export function computeEvictionTargets(
  existing: readonly OfflineChapterRecord[],
  incoming: { chapterId: string; byteSize: number },
  limits?: OfflineStorageLimits
): OfflineChapterRecord[] {
  const maxChapters = limits?.maxChapters ?? MAX_OFFLINE_CHAPTERS
  const maxBytes = limits?.maxBytes ?? MAX_OFFLINE_BYTES

  if (incoming.byteSize > maxBytes || maxChapters < 1) {
    throw new OfflineStorageError("QUOTA_EXCEEDED")
  }

  const others = existing
    .filter((item) => item.chapterId !== incoming.chapterId)
    .sort((a, b) => {
      if (a.lastOpenedAt !== b.lastOpenedAt) {
        return a.lastOpenedAt - b.lastOpenedAt
      }
      if (a.savedAt !== b.savedAt) {
        return a.savedAt - b.savedAt
      }
      return a.chapterId.localeCompare(b.chapterId)
    })

  let totalBytes =
    incoming.byteSize + others.reduce((sum, item) => sum + item.byteSize, 0)
  let totalCount = others.length + 1
  const evicted: OfflineChapterRecord[] = []

  for (const candidate of others) {
    if (totalCount <= maxChapters && totalBytes <= maxBytes) {
      break
    }
    evicted.push(candidate)
    totalCount -= 1
    totalBytes -= candidate.byteSize
  }

  if (totalCount > maxChapters || totalBytes > maxBytes) {
    throw new OfflineStorageError("QUOTA_EXCEEDED")
  }

  return evicted
}

function openOfflineDb(idbFactory?: IDBFactory): Promise<IDBDatabase> {
  const factory = resolveIdbFactory(idbFactory)
  if (!factory) {
    return Promise.reject(new OfflineStorageError("UNSUPPORTED"))
  }

  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = factory.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION)
    } catch (error) {
      reject(
        isQuotaExceededError(error)
          ? new OfflineStorageError("QUOTA_EXCEEDED")
          : new OfflineStorageError("UNSUPPORTED")
      )
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(OFFLINE_CHAPTERS_STORE)) {
        const store = db.createObjectStore(OFFLINE_CHAPTERS_STORE, {
          keyPath: "chapterId",
        })
        if (typeof store.createIndex === "function") {
          store.createIndex("byLastOpenedAt", "lastOpenedAt")
        }
      }
    }

    request.onsuccess = () => {
      resolve(request.result)
    }

    request.onerror = () => {
      const err = request.error
      if (isQuotaExceededError(err)) {
        reject(new OfflineStorageError("QUOTA_EXCEEDED"))
        return
      }
      reject(new OfflineStorageError("UNSUPPORTED"))
    }

    request.onblocked = () => {
      reject(new OfflineStorageError("UNKNOWN", "Offline database blocked"))
    }
  })
}

function wrapIdbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      const err = request.error
      if (isQuotaExceededError(err)) {
        reject(new OfflineStorageError("QUOTA_EXCEEDED"))
        return
      }
      reject(
        err instanceof OfflineStorageError
          ? err
          : new OfflineStorageError("UNKNOWN", err?.message)
      )
    }
  })
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => {
      const err = tx.error
      if (isQuotaExceededError(err)) {
        reject(new OfflineStorageError("QUOTA_EXCEEDED"))
        return
      }
      reject(new OfflineStorageError("UNKNOWN", err?.message))
    }
    tx.onabort = () => {
      const err = tx.error
      if (isQuotaExceededError(err)) {
        reject(new OfflineStorageError("QUOTA_EXCEEDED"))
        return
      }
      reject(new OfflineStorageError("UNKNOWN", err?.message))
    }
  })
}

async function withDb<T>(
  idbFactory: IDBFactory | undefined,
  fn: (db: IDBDatabase) => Promise<T>
): Promise<T> {
  const db = await openOfflineDb(idbFactory)
  try {
    return await fn(db)
  } finally {
    db.close()
  }
}

export async function listOfflineChapters(
  options?: OfflineDbOptions
): Promise<OfflineChapterRecord[]> {
  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readonly")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const rows = (await wrapIdbRequest(
      store.getAll()
    )) as OfflineChapterRecord[]
    return rows.sort((a, b) => {
      if (a.lastOpenedAt !== b.lastOpenedAt) {
        return b.lastOpenedAt - a.lastOpenedAt
      }
      return b.savedAt - a.savedAt
    })
  })
}

export async function getOfflineChapter(
  chapterId: string,
  options?: OfflineDbOptions
): Promise<OfflineChapterRecord | null> {
  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readonly")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const result = (await wrapIdbRequest(store.get(chapterId))) as
      | OfflineChapterRecord
      | undefined
    return result ?? null
  })
}

export async function hasOfflineChapter(
  chapterId: string,
  options?: OfflineDbOptions
): Promise<boolean> {
  const found = await getOfflineChapter(chapterId, options)
  return found !== null
}

export async function saveOfflineChapter(
  input: OfflineChapterInput,
  options?: OfflineDbOptions & { limits?: OfflineStorageLimits }
): Promise<SaveOfflineChapterResult> {
  const now = options?.now ?? Date.now()
  const byteSize = estimateChapterByteSize(input)

  const record: OfflineChapterRecord = {
    chapterId: input.chapterId,
    novelId: input.novelId,
    novelSlug: input.novelSlug,
    novelTitle: input.novelTitle,
    sourceLang: input.sourceLang,
    chapterNumber: input.chapterNumber,
    chapterLabel: input.chapterLabel,
    chapterTitle: input.chapterTitle,
    paragraphs: [...input.paragraphs],
    translation: input.translation
      ? {
          id: input.translation.id,
          title: input.translation.title,
          paragraphs: { ...input.translation.paragraphs },
        }
      : null,
    byteSize,
    savedAt: now,
    lastOpenedAt: now,
    lastVerifiedAt: now,
  }

  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readwrite")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const txDone = waitForTransaction(tx)
    txDone.catch(() => {})

    const existing = (await wrapIdbRequest(
      store.getAll()
    )) as OfflineChapterRecord[]
    const evicted = computeEvictionTargets(existing, record, options?.limits)

    for (const target of evicted) {
      await wrapIdbRequest(store.delete(target.chapterId))
    }

    await wrapIdbRequest(store.put(record))
    await txDone

    return {
      record,
      evictedCount: evicted.length,
      evictedChapterIds: evicted.map((item) => item.chapterId),
    }
  })
}

export async function touchOfflineChapterOpened(
  chapterId: string,
  options?: OfflineDbOptions
): Promise<OfflineChapterRecord | null> {
  const now = options?.now ?? Date.now()
  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readwrite")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const txDone = waitForTransaction(tx)
    txDone.catch(() => {})

    const current = (await wrapIdbRequest(store.get(chapterId))) as
      | OfflineChapterRecord
      | undefined
    if (!current || isOfflineChapterExpired(current, now)) {
      await txDone
      return null
    }

    const updated: OfflineChapterRecord = {
      ...current,
      lastOpenedAt: now,
    }
    await wrapIdbRequest(store.put(updated))
    await txDone
    return updated
  })
}

export async function markOfflineChapterVerified(
  chapterId: string,
  patch?: Partial<
    Pick<
      OfflineChapterRecord,
      "novelSlug" | "novelTitle" | "chapterLabel" | "chapterTitle"
    >
  >,
  options?: OfflineDbOptions
): Promise<OfflineChapterRecord | null> {
  const now = options?.now ?? Date.now()
  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readwrite")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const txDone = waitForTransaction(tx)
    txDone.catch(() => {})

    const current = (await wrapIdbRequest(store.get(chapterId))) as
      | OfflineChapterRecord
      | undefined
    if (!current) {
      await txDone
      return null
    }

    const updated: OfflineChapterRecord = {
      ...current,
      ...patch,
      lastVerifiedAt: now,
    }
    await wrapIdbRequest(store.put(updated))
    await txDone
    return updated
  })
}

export async function deleteOfflineChapter(
  chapterId: string,
  options?: OfflineDbOptions
): Promise<void> {
  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readwrite")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const txDone = waitForTransaction(tx)
    txDone.catch(() => {})
    await wrapIdbRequest(store.delete(chapterId))
    await txDone
  })
}

export async function clearAllOfflineChapters(
  options?: OfflineDbOptions
): Promise<void> {
  return withDb(options?.idbFactory, async (db) => {
    const tx = db.transaction(OFFLINE_CHAPTERS_STORE, "readwrite")
    const store = tx.objectStore(OFFLINE_CHAPTERS_STORE)
    const txDone = waitForTransaction(tx)
    txDone.catch(() => {})
    await wrapIdbRequest(store.clear())
    await txDone
  })
}

export async function verifyOfflineChaptersOnline(
  chapters: readonly OfflineChapterRecord[],
  options?: OfflineDbOptions & {
    fetchImpl?: typeof fetch
    minVerifyIntervalMs?: number
    maxPerRun?: number
  }
): Promise<VerifyOfflineChaptersResult> {
  const fetchFn =
    options?.fetchImpl ?? (typeof fetch !== "undefined" ? fetch : null)
  if (!fetchFn || chapters.length === 0) {
    return {
      verifiedCount: 0,
      removedIds: [],
      failedCount: 0,
      skippedCount: chapters.length,
      deferredCount: 0,
      rateLimited: false,
    }
  }

  const now = options?.now ?? Date.now()
  const minVerifyIntervalMs =
    options?.minVerifyIntervalMs ?? OFFLINE_VERIFY_INTERVAL_MS
  const maxPerRun = Math.max(
    1,
    options?.maxPerRun ?? MAX_OFFLINE_VERIFY_PER_RUN
  )

  const dueChapters = chapters
    .filter((chapter) => now - chapter.lastVerifiedAt > minVerifyIntervalMs)
    .sort((a, b) => {
      if (a.lastVerifiedAt !== b.lastVerifiedAt) {
        return a.lastVerifiedAt - b.lastVerifiedAt
      }
      if (a.savedAt !== b.savedAt) {
        return a.savedAt - b.savedAt
      }
      return a.chapterId.localeCompare(b.chapterId)
    })

  const skippedCount = chapters.length - dueChapters.length
  if (dueChapters.length === 0) {
    return {
      verifiedCount: 0,
      removedIds: [],
      failedCount: 0,
      skippedCount,
      deferredCount: 0,
      rateLimited: false,
    }
  }

  const batch = dueChapters.slice(0, maxPerRun)
  let deferredCount = dueChapters.length - batch.length

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      verifiedCount: 0,
      removedIds: [],
      failedCount: batch.length,
      skippedCount,
      deferredCount,
      rateLimited: false,
    }
  }

  let verifiedCount = 0
  let failedCount = 0
  let rateLimited = false
  const removedIds: string[] = []

  for (let i = 0; i < batch.length; i += 1) {
    const chapter = batch[i]
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      failedCount += batch.length - i
      break
    }

    const url = `/api/v1/novels/${encodeURIComponent(chapter.novelSlug)}/chapters/${chapter.chapterNumber}`
    let response: Response
    try {
      response = await fetchFn(url, {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
      })
    } catch {
      failedCount += batch.length - i
      break
    }

    if (response.status === 429) {
      rateLimited = true
      deferredCount += batch.length - i
      break
    }

    if (response.status === 404 || response.status === 410) {
      await deleteOfflineChapter(chapter.chapterId, options)
      removedIds.push(chapter.chapterId)
      continue
    }

    if (!response.ok) {
      failedCount += 1
      continue
    }

    try {
      const payload = (await response.json()) as {
        novel?: { slug?: string; title?: string; isMature?: boolean }
        chapter?: { id?: unknown; title?: string; label?: string | null }
      } | null

      if (
        !payload ||
        typeof payload !== "object" ||
        typeof payload.chapter?.id !== "string" ||
        payload.chapter.id !== chapter.chapterId
      ) {
        failedCount += 1
        continue
      }

      if (payload.novel?.isMature === true) {
        await deleteOfflineChapter(chapter.chapterId, options)
        removedIds.push(chapter.chapterId)
        continue
      }

      await markOfflineChapterVerified(
        chapter.chapterId,
        {
          novelSlug:
            typeof payload.novel?.slug === "string"
              ? payload.novel.slug
              : chapter.novelSlug,
          novelTitle:
            typeof payload.novel?.title === "string"
              ? payload.novel.title
              : chapter.novelTitle,
          chapterTitle:
            typeof payload.chapter?.title === "string"
              ? payload.chapter.title
              : chapter.chapterTitle,
          chapterLabel:
            payload.chapter?.label !== undefined
              ? payload.chapter.label
              : chapter.chapterLabel,
        },
        { ...options, now }
      )
      verifiedCount += 1
    } catch {
      failedCount += 1
    }
  }

  return {
    verifiedCount,
    removedIds,
    failedCount,
    skippedCount,
    deferredCount,
    rateLimited,
  }
}
