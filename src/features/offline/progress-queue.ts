import { accountEndpoints, type MeResponse } from "@/lib/contracts/account"

export const OFFLINE_PROGRESS_QUEUE_KEY = "nifinovel:offline-progress-queue:v1"
export const MAX_OFFLINE_PROGRESS_ITEMS = 50

export interface OfflineProgressItem {
  novelId: string
  chapterId: string
  paragraphIndex: number
  percent: number
  clientTs: string
}

export interface OfflineProgressQueueEnvelope {
  version: 1
  userId: string
  items: OfflineProgressItem[]
}

export interface FlushOfflineProgressOptions {
  expectedUserId?: string
  fetchImpl?: typeof fetch
  storage?: Storage
  isOnline?: () => boolean
}

export interface FlushOfflineProgressResult {
  sent: number
  dropped: number
  remaining: number
  unauthorized: boolean
}

let activeFlush: Promise<FlushOfflineProgressResult> | null = null

function resolveStorage(override?: Storage): Storage | null {
  if (override) return override
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function compareClientTs(a: string, b: string): number {
  const diffMs = Date.parse(a) - Date.parse(b)
  if (diffMs !== 0) return diffMs
  const frac = (ts: string) =>
    ts.match(/\.\d{3}(\d+)/)?.[1].replace(/0+$/, "") ?? ""
  const left = frac(a)
  const right = frac(b)
  return left === right ? 0 : left > right ? 1 : -1
}

function isValidItem(candidate: unknown): candidate is OfflineProgressItem {
  if (!candidate || typeof candidate !== "object") return false
  const row = candidate as Record<string, unknown>
  if (typeof row.novelId !== "string" || row.novelId.length === 0) return false
  if (typeof row.chapterId !== "string" || row.chapterId.length === 0) {
    return false
  }
  if (
    typeof row.paragraphIndex !== "number" ||
    !Number.isInteger(row.paragraphIndex) ||
    row.paragraphIndex < 0
  ) {
    return false
  }
  if (
    typeof row.percent !== "number" ||
    !Number.isFinite(row.percent) ||
    row.percent < 0 ||
    row.percent > 1
  ) {
    return false
  }
  if (typeof row.clientTs !== "string" || Number.isNaN(Date.parse(row.clientTs))) {
    return false
  }
  return true
}

function normalizeItems(items: readonly unknown[]): OfflineProgressItem[] {
  const byNovel = new Map<string, OfflineProgressItem>()
  for (const raw of items) {
    if (!isValidItem(raw)) continue
    const prev = byNovel.get(raw.novelId)
    if (!prev || compareClientTs(raw.clientTs, prev.clientTs) >= 0) {
      byNovel.set(raw.novelId, {
        novelId: raw.novelId,
        chapterId: raw.chapterId,
        paragraphIndex: raw.paragraphIndex,
        percent: raw.percent,
        clientTs: raw.clientTs,
      })
    }
  }
  return Array.from(byNovel.values())
    .sort((a, b) => compareClientTs(b.clientTs, a.clientTs))
    .slice(0, MAX_OFFLINE_PROGRESS_ITEMS)
}

function writeEnvelope(
  envelope: OfflineProgressQueueEnvelope | null,
  storageOverride?: Storage
): void {
  const storage = resolveStorage(storageOverride)
  if (!storage) return
  try {
    if (!envelope || envelope.items.length === 0) {
      storage.removeItem(OFFLINE_PROGRESS_QUEUE_KEY)
      return
    }
    storage.setItem(OFFLINE_PROGRESS_QUEUE_KEY, JSON.stringify(envelope))
  } catch {
    // Ignore storage quota or restricted context errors silently.
  }
}

export function readOfflineProgressQueue(
  storageOverride?: Storage
): OfflineProgressQueueEnvelope | null {
  const storage = resolveStorage(storageOverride)
  if (!storage) return null
  try {
    const raw = storage.getItem(OFFLINE_PROGRESS_QUEUE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return null
    const record = parsed as Record<string, unknown>
    if (
      record.version !== 1 ||
      typeof record.userId !== "string" ||
      record.userId.length === 0 ||
      !Array.isArray(record.items)
    ) {
      return null
    }
    const items = normalizeItems(record.items)
    if (items.length === 0) return null
    return {
      version: 1,
      userId: record.userId,
      items,
    }
  } catch {
    return null
  }
}

export function clearOfflineProgressQueue(storageOverride?: Storage): void {
  writeEnvelope(null, storageOverride)
}

export function reconcileOfflineProgressUser(
  userId: string | null,
  storageOverride?: Storage
): void {
  const existing = readOfflineProgressQueue(storageOverride)
  if (!existing) return
  if (!userId || existing.userId !== userId) {
    clearOfflineProgressQueue(storageOverride)
  }
}

export function enqueueOfflineProgress(
  userId: string,
  item: OfflineProgressItem,
  storageOverride?: Storage
): void {
  if (!userId || !isValidItem(item)) return
  const existing = readOfflineProgressQueue(storageOverride)
  const baseItems = existing && existing.userId === userId ? existing.items : []
  const merged = normalizeItems([...baseItems, item])
  writeEnvelope(
    {
      version: 1,
      userId,
      items: merged,
    },
    storageOverride
  )
}

export function removeOfflineProgressItem(
  userId: string,
  novelId: string,
  expectedClientTs?: string,
  storageOverride?: Storage
): void {
  const existing = readOfflineProgressQueue(storageOverride)
  if (!existing || existing.userId !== userId) return
  const nextItems = existing.items.filter((item) => {
    if (item.novelId !== novelId) return true
    if (expectedClientTs !== undefined && item.clientTs !== expectedClientTs) {
      return true
    }
    return false
  })
  writeEnvelope(
    nextItems.length > 0 ? { version: 1, userId, items: nextItems } : null,
    storageOverride
  )
}

async function fetchCurrentUserId(
  fetchFn: typeof fetch
): Promise<{ userId: string | null; unauthorized: boolean }> {
  try {
    const response = await fetchFn(accountEndpoints.me, {
      credentials: "same-origin",
      cache: "no-store",
    })
    if (!response.ok) {
      return { userId: null, unauthorized: response.status === 401 }
    }
    const account = (await response.json()) as Partial<MeResponse> | null
    return {
      userId: account?.profile?.id ?? null,
      unauthorized: false,
    }
  } catch {
    return { userId: null, unauthorized: false }
  }
}

async function performFlush(
  options?: FlushOfflineProgressOptions
): Promise<FlushOfflineProgressResult> {
  const checkOnline =
    options?.isOnline ??
    (() => (typeof navigator === "undefined" ? true : navigator.onLine !== false))

  const envelope = readOfflineProgressQueue(options?.storage)
  if (!envelope) {
    return { sent: 0, dropped: 0, remaining: 0, unauthorized: false }
  }

  if (options?.expectedUserId && envelope.userId !== options.expectedUserId) {
    clearOfflineProgressQueue(options?.storage)
    return { sent: 0, dropped: 0, remaining: 0, unauthorized: false }
  }

  if (!checkOnline()) {
    return {
      sent: 0,
      dropped: 0,
      remaining: envelope.items.length,
      unauthorized: false,
    }
  }

  const fetchFn =
    options?.fetchImpl ?? (typeof fetch !== "undefined" ? fetch : null)
  if (!fetchFn) {
    return {
      sent: 0,
      dropped: 0,
      remaining: envelope.items.length,
      unauthorized: false,
    }
  }

  let sent = 0
  let dropped = 0
  let unauthorized = false

  if (!options?.expectedUserId) {
    // The queue may belong to an earlier account on this browser: confirm who is signed in first.
    const viewer = await fetchCurrentUserId(fetchFn)
    if (viewer.userId !== envelope.userId) {
      if (viewer.userId) clearOfflineProgressQueue(options?.storage)
      return {
        sent,
        dropped,
        remaining: viewer.userId ? 0 : envelope.items.length,
        unauthorized: viewer.unauthorized,
      }
    }
  }

  for (const item of envelope.items) {
    if (!checkOnline()) {
      break
    }

    const url = `/api/v1/me/progress/${encodeURIComponent(item.novelId)}`
    let response: Response
    try {
      response = await fetchFn(url, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chapterId: item.chapterId,
          paragraphIndex: item.paragraphIndex,
          percent: item.percent,
          clientTs: item.clientTs,
        }),
      })
    } catch {
      // Stop on the first network failure and keep remaining items intact.
      break
    }

    if (response.ok) {
      removeOfflineProgressItem(
        envelope.userId,
        item.novelId,
        item.clientTs,
        options?.storage
      )
      sent += 1
      continue
    }

    if (response.status === 401) {
      unauthorized = true
      break
    }

    if (response.status === 429 || response.status >= 500) {
      // Keep item for retry later; stop sequential flush to avoid hammering.
      break
    }

    if (response.status >= 400 && response.status < 500) {
      removeOfflineProgressItem(
        envelope.userId,
        item.novelId,
        item.clientTs,
        options?.storage
      )
      dropped += 1
    }
  }

  const after = readOfflineProgressQueue(options?.storage)
  return {
    sent,
    dropped,
    remaining: after ? after.items.length : 0,
    unauthorized,
  }
}

export function flushOfflineProgressQueue(
  options?: FlushOfflineProgressOptions
): Promise<FlushOfflineProgressResult> {
  if (options?.storage || options?.fetchImpl || options?.isOnline) {
    return performFlush(options)
  }
  if (!activeFlush) {
    activeFlush = performFlush(options).finally(() => {
      activeFlush = null
    })
  }
  return activeFlush
}
