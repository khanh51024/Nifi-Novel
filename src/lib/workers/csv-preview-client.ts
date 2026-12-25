import {
  parseCsvPreview,
  type CsvPreviewResult,
} from "../../features/studio/glossary/csv-preview"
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
import type { CsvPreviewWorkerRequest } from "./csv-preview-handler"

export interface CsvPreviewFileOptions {
  signal?: AbortSignal
  timeoutMs?: number
  /** Custom worker factory for testing. */
  createWorker?: () => WorkerLike
  /** Minimum file size in bytes to offload to Web Worker (default 100 KB). */
  minWorkerBytes?: number
}

export interface CsvPreviewFileOutcome {
  result: CsvPreviewResult
  mode: "direct" | "worker" | "direct-fallback"
}

async function runDirectCsvPreview(
  file: File,
  signal?: AbortSignal
): Promise<CsvPreviewResult> {
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }
  const buffer = await file.arrayBuffer()
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }
  const text = decodeUtf8ArrayBuffer(buffer)
  return parseCsvPreview(text)
}

function createDefaultCsvPreviewWorker(): WorkerLike {
  if (typeof Worker === "undefined") {
    throw new WorkerUnavailableError("Web Worker is not supported")
  }
  return new Worker(new URL("./csv-preview.worker.ts", import.meta.url), {
    type: "module",
  })
}

export async function parseCsvPreviewFile(
  file: File,
  options: CsvPreviewFileOptions = {}
): Promise<CsvPreviewFileOutcome> {
  const {
    signal,
    timeoutMs = WORKER_TIMEOUT_MS,
    createWorker,
    minWorkerBytes = WORKER_MIN_BYTES,
  } = options

  if (signal?.aborted) {
    throw new WorkerAbortError()
  }

  if (file.size < minWorkerBytes) {
    const result = await runDirectCsvPreview(file, signal)
    return { result, mode: "direct" }
  }

  const buffer = await file.arrayBuffer()
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }

  try {
    const result = await runWorkerTask<
      CsvPreviewWorkerRequest,
      CsvPreviewResult
    >({
      createWorker: createWorker ?? createDefaultCsvPreviewWorker,
      payload: { buffer },
      transfer: [buffer],
      timeoutMs,
      signal,
    })
    return { result, mode: "worker" }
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

    const result = await runDirectCsvPreview(file, signal)
    return { result, mode: "direct-fallback" }
  }
}
