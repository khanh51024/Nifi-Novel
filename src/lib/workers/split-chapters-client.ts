import type { ChapterImportResult } from "../contracts/studio"
import { splitChapters } from "../studio/split-chapters"
import {
  decodeUtf8ArrayBuffer,
  InvalidUtf8Error,
  isWorkerAbortError,
  runWorkerTask,
  WORKER_MIN_BYTES,
  WORKER_TIMEOUT_MS,
  WorkerAbortError,
  WorkerTaskError,
  WorkerTimeoutError,
  WorkerUnavailableError,
  type WorkerLike,
} from "./run-worker-task"
import type {
  SplitChaptersWorkerOptions,
  SplitChaptersWorkerRequest,
  SplitChaptersWorkerResult,
} from "./split-chapters-handler"

export const LOCAL_DIRECT_FALLBACK_MAX_BYTES = 1 * 1024 * 1024

export interface SplitChaptersFileOptions extends SplitChaptersWorkerOptions {
  signal?: AbortSignal
  timeoutMs?: number
  includeRawTextOnFallback?: boolean
  /** Fallback used only when worker is unavailable/errors and file.size > 1 MB. */
  serverFallback?: (
    file: File,
    signal?: AbortSignal
  ) => Promise<ChapterImportResult>
  /** Custom worker factory for testing. */
  createWorker?: () => WorkerLike
  /** Minimum file size in bytes to offload to Web Worker (default 100 KB). */
  minWorkerBytes?: number
  /** Maximum file size in bytes allowed for main-thread fallback on worker error (default 1 MB). */
  maxDirectFallbackBytes?: number
}

export interface SplitChaptersFileOutcome {
  result: ChapterImportResult
  rawText?: string
  mode: "direct" | "worker" | "direct-fallback" | "server-fallback"
}

async function runDirectSplit(
  file: File,
  options: SplitChaptersWorkerOptions | undefined,
  includeRawTextOnFallback: boolean,
  signal?: AbortSignal
): Promise<SplitChaptersWorkerResult> {
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }
  const buffer = await file.arrayBuffer()
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }
  const text = decodeUtf8ArrayBuffer(buffer)
  const importResult = splitChapters(text, options)
  const needsRawText =
    includeRawTextOnFallback &&
    (importResult.truncated || importResult.chapters.length !== 1)

  return needsRawText
    ? { importResult, rawText: text.replace(/^\uFEFF/u, "") }
    : { importResult }
}

function createDefaultSplitChaptersWorker(): WorkerLike {
  if (typeof Worker === "undefined") {
    throw new WorkerUnavailableError("Web Worker is not supported")
  }
  return new Worker(new URL("./split-chapters.worker.ts", import.meta.url), {
    type: "module",
  })
}

export async function splitChaptersFile(
  file: File,
  options: SplitChaptersFileOptions = {}
): Promise<SplitChaptersFileOutcome> {
  const {
    maxChapters,
    maxCharsPerChapter,
    signal,
    timeoutMs = WORKER_TIMEOUT_MS,
    includeRawTextOnFallback = false,
    serverFallback,
    createWorker,
    minWorkerBytes = WORKER_MIN_BYTES,
    maxDirectFallbackBytes = LOCAL_DIRECT_FALLBACK_MAX_BYTES,
  } = options

  const splitOptions: SplitChaptersWorkerOptions | undefined =
    maxChapters !== undefined || maxCharsPerChapter !== undefined
      ? { maxChapters, maxCharsPerChapter }
      : undefined

  if (signal?.aborted) {
    throw new WorkerAbortError()
  }

  if (file.size < minWorkerBytes) {
    const direct = await runDirectSplit(
      file,
      splitOptions,
      includeRawTextOnFallback,
      signal
    )
    return {
      result: direct.importResult,
      rawText: direct.rawText,
      mode: "direct",
    }
  }

  const buffer = await file.arrayBuffer()
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }

  try {
    const workerResult = await runWorkerTask<
      SplitChaptersWorkerRequest,
      SplitChaptersWorkerResult
    >({
      createWorker: createWorker ?? createDefaultSplitChaptersWorker,
      payload: {
        buffer,
        options: splitOptions,
        includeRawTextOnFallback,
      },
      transfer: [buffer],
      timeoutMs,
      signal,
    })

    return {
      result: workerResult.importResult,
      rawText: workerResult.rawText,
      mode: "worker",
    }
  } catch (error) {
    if (isWorkerAbortError(error)) {
      throw error
    }
    if (error instanceof WorkerTimeoutError) {
      throw error
    }
    if (error instanceof WorkerTaskError && error.code === "INVALID_UTF8") {
      throw new InvalidUtf8Error(error.message)
    }

    if (signal?.aborted) {
      throw new WorkerAbortError()
    }

    if (file.size <= maxDirectFallbackBytes) {
      const fallback = await runDirectSplit(
        file,
        splitOptions,
        includeRawTextOnFallback,
        signal
      )
      return {
        result: fallback.importResult,
        rawText: fallback.rawText,
        mode: "direct-fallback",
      }
    }

    if (serverFallback) {
      const serverResult = await serverFallback(file, signal)
      if (signal?.aborted) {
        throw new WorkerAbortError()
      }
      return {
        result: serverResult,
        mode: "server-fallback",
      }
    }

    throw error
  }
}
