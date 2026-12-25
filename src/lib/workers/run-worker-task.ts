export const WORKER_MIN_BYTES = 100 * 1024
export const WORKER_TIMEOUT_MS = 15_000

export type WorkerResponseMessage<TResult> =
  | { ok: true; result: TResult }
  | { ok: false; code: string; message: string }

export class WorkerTimeoutError extends Error {
  readonly timeoutMs: number

  constructor(timeoutMs = WORKER_TIMEOUT_MS) {
    super(`Worker task timed out after ${timeoutMs}ms`)
    this.name = "WorkerTimeoutError"
    this.timeoutMs = timeoutMs
  }
}

export class WorkerAbortError extends Error {
  constructor(message = "Worker task was aborted") {
    super(message)
    this.name = "WorkerAbortError"
  }
}

export class WorkerUnavailableError extends Error {
  constructor(message = "Web Worker is unavailable", options?: ErrorOptions) {
    super(message, options)
    this.name = "WorkerUnavailableError"
  }
}

export class WorkerTaskError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "WorkerTaskError"
    this.code = code
  }
}

export class InvalidUtf8Error extends Error {
  constructor(message = "Invalid UTF-8 text content") {
    super(message)
    this.name = "InvalidUtf8Error"
  }
}

export function isWorkerAbortError(error: unknown): boolean {
  if (error instanceof WorkerAbortError) return true
  if (error instanceof DOMException && error.name === "AbortError") return true
  if (error instanceof Error && error.name === "AbortError") return true
  return false
}

export interface WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
  postMessage(message: unknown): void
  terminate: () => void
}

export interface RunWorkerTaskOptions<TRequest> {
  createWorker: () => WorkerLike
  payload: TRequest
  transfer?: Transferable[]
  timeoutMs?: number
  signal?: AbortSignal
}

export function decodeUtf8ArrayBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer)
  } catch {
    throw new InvalidUtf8Error()
  }
}

export async function runWorkerTask<TRequest, TResult>({
  createWorker,
  payload,
  transfer,
  timeoutMs = WORKER_TIMEOUT_MS,
  signal,
}: RunWorkerTaskOptions<TRequest>): Promise<TResult> {
  if (signal?.aborted) {
    throw new WorkerAbortError()
  }

  let worker: WorkerLike
  try {
    worker = createWorker()
  } catch (error) {
    throw new WorkerUnavailableError("Failed to initialize Web Worker", {
      cause: error,
    })
  }

  return await new Promise<TResult>((resolve, reject) => {
    let settled = false

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      if (signal) {
        signal.removeEventListener("abort", handleAbort)
      }
      worker.onmessage = null
      worker.onerror = null
      worker.onmessageerror = null
    }

    const finish = (cb: () => void) => {
      if (settled) return
      settled = true
      cleanup()
      try {
        worker.terminate()
      } catch {
        // Ignore terminate errors on already closed workers.
      }
      cb()
    }

    const handleAbort = () => {
      finish(() => reject(new WorkerAbortError()))
    }

    let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      finish(() => reject(new WorkerTimeoutError(timeoutMs)))
    }, timeoutMs)

    if (signal) {
      signal.addEventListener("abort", handleAbort, { once: true })
    }

    worker.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as WorkerResponseMessage<TResult> | null | undefined
      if (data && typeof data === "object" && data.ok === true) {
        finish(() => resolve(data.result))
        return
      }
      if (data && typeof data === "object" && data.ok === false) {
        finish(() =>
          reject(
            new WorkerTaskError(
              typeof data.code === "string" ? data.code : "TASK_FAILED",
              typeof data.message === "string"
                ? data.message
                : "Worker task failed"
            )
          )
        )
        return
      }
      finish(() =>
        reject(new WorkerUnavailableError("Malformed worker response"))
      )
    }

    worker.onerror = (event: ErrorEvent) => {
      finish(() =>
        reject(
          new WorkerUnavailableError(
            event?.message || "Web Worker runtime error"
          )
        )
      )
    }

    worker.onmessageerror = () => {
      finish(() =>
        reject(new WorkerUnavailableError("Web Worker message serialization error"))
      )
    }

    try {
      if (transfer && transfer.length > 0) {
        worker.postMessage(payload, transfer)
      } else {
        worker.postMessage(payload)
      }
    } catch (error) {
      finish(() =>
        reject(
          new WorkerUnavailableError("Failed to post message to Web Worker", {
            cause: error,
          })
        )
      )
    }
  })
}
