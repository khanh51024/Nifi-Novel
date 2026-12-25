import { afterEach, describe, expect, it, vi } from "vitest"

import { isReaderChapterPath } from "@/components/layout/reader-route"
import { parseCsvPreview } from "@/features/studio/glossary/csv-preview"
import { splitChapters } from "@/lib/studio/split-chapters"
import { parseCsvPreviewFile } from "@/lib/workers/csv-preview-client"
import {
  handleCsvPreviewWorkerRequest,
  type CsvPreviewWorkerRequest,
} from "@/lib/workers/csv-preview-handler"
import {
  InvalidUtf8Error,
  isWorkerAbortError,
  WORKER_MIN_BYTES,
  WORKER_TIMEOUT_MS,
  WorkerAbortError,
  WorkerTimeoutError,
  type WorkerLike,
} from "@/lib/workers/run-worker-task"
import { splitChaptersFile } from "@/lib/workers/split-chapters-client"
import {
  handleSplitChaptersWorkerRequest,
  type SplitChaptersWorkerRequest,
} from "@/lib/workers/split-chapters-handler"

function makeTextFile(text: string, name: string, type = "text/plain"): File {
  return new File([text], name, { type })
}

function createDispatchingMockWorker<TReq, TRes>(
  handler: (req: TReq) => TRes,
  options: { delayMs?: number; onTerminate?: () => void } = {}
): WorkerLike {
  let terminated = false
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage(message: unknown) {
      if (terminated) return
      const payload = message as TReq
      const deliver = () => {
        if (terminated) return
        const response = handler(payload)
        worker.onmessage?.({ data: response } as MessageEvent)
      }
      if (options.delayMs && options.delayMs > 0) {
        setTimeout(deliver, options.delayMs)
      } else {
        queueMicrotask(deliver)
      }
    },
    terminate() {
      terminated = true
      options.onTerminate?.()
    },
  }
  return worker
}

function createHangingMockWorker(onTerminate?: () => void): WorkerLike {
  return {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage() {
      // Intentionally never responds to simulate timeout or abort.
    },
    terminate() {
      onTerminate?.()
    },
  }
}

function createErroringMockWorker(onTerminate?: () => void): WorkerLike {
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage() {
      queueMicrotask(() => {
        worker.onerror?.({ message: "Simulated worker crash" } as ErrorEvent)
      })
    },
    terminate() {
      onTerminate?.()
    },
  }
  return worker
}

afterEach(() => {
  vi.useRealTimers()
})

describe("splitChaptersFile (Web Worker & fallbacks)", () => {
  it("produces 100% identical output between worker and direct splitChapters for >= 100 KB files", async () => {
    const filler = "Đoạn văn bản dài tiếng Việt kiểm tra tách chương bằng Web Worker.\n\n".repeat(1500)
    const sample = [
      "\uFEFFGhi chú mở đầu sẽ bị bỏ qua",
      "Chương 1: Khởi hành",
      filler,
      "Chapter 2 - Qua sông",
      "Con đò lặng lẽ rời bến.\r\n\r\nSương phủ mặt sông.",
      "第 三 章：Bến mới",
      "",
      "第 四 章：" + "A".repeat(210),
      "Nội dung chương bốn sau tiêu đề dài.",
    ].join("\r\n")

    const file = makeTextFile(sample, "large-novel.txt")
    expect(file.size).toBeGreaterThanOrEqual(WORKER_MIN_BYTES)

    let workerCreated = 0
    let terminated = 0
    const outcome = await splitChaptersFile(file, {
      createWorker: () => {
        workerCreated += 1
        return createDispatchingMockWorker<
          SplitChaptersWorkerRequest,
          ReturnType<typeof handleSplitChaptersWorkerRequest>
        >(handleSplitChaptersWorkerRequest, {
          onTerminate: () => {
            terminated += 1
          },
        })
      },
    })

    const direct = splitChapters(sample)

    expect(outcome.mode).toBe("worker")
    expect(workerCreated).toBe(1)
    expect(terminated).toBe(1)
    expect(outcome.result).toEqual(direct)
  })

  it("runs directly on main thread without creating a Worker when file < 100 KB", async () => {
    const sample = "Chương 1: Ngắn\nNội dung ngắn gọn dưới 100 KB."
    const file = makeTextFile(sample, "small.txt")
    expect(file.size).toBeLessThan(WORKER_MIN_BYTES)

    const createWorker = vi.fn(() => createHangingMockWorker())
    const outcome = await splitChaptersFile(file, { createWorker })

    expect(outcome.mode).toBe("direct")
    expect(createWorker).not.toHaveBeenCalled()
    expect(outcome.result).toEqual(splitChapters(sample))
  })

  it("falls back to direct execution for 100 KB - 1 MB files when Worker fails or is missing", async () => {
    const sample = `Chương 1: Dự phòng\n${"Nội dung dự phòng.\n".repeat(7000)}`
    const file = makeTextFile(sample, "medium.txt")
    expect(file.size).toBeGreaterThanOrEqual(WORKER_MIN_BYTES)
    expect(file.size).toBeLessThanOrEqual(1 * 1024 * 1024)

    const serverFallback = vi.fn()
    const outcomeOnCrash = await splitChaptersFile(file, {
      createWorker: () => createErroringMockWorker(),
      serverFallback,
    })

    expect(outcomeOnCrash.mode).toBe("direct-fallback")
    expect(serverFallback).not.toHaveBeenCalled()
    expect(outcomeOnCrash.result).toEqual(splitChapters(sample))

    const outcomeOnMissing = await splitChaptersFile(file, {
      createWorker: () => {
        throw new Error("Worker unavailable")
      },
      serverFallback,
    })

    expect(outcomeOnMissing.mode).toBe("direct-fallback")
    expect(serverFallback).not.toHaveBeenCalled()
    expect(outcomeOnMissing.result).toEqual(splitChapters(sample))
  })

  it("falls back to serverFallback (not main-thread split) for > 1 MB files when Worker fails", async () => {
    const body = "a".repeat(1_050_000)
    const file = makeTextFile(`Chương 1: Rất lớn\n${body}`, "over-1mb.txt")
    expect(file.size).toBeGreaterThan(1 * 1024 * 1024)

    const expectedServerResult = {
      chapters: [
        {
          number: 1,
          title: "Từ máy chủ",
          label: null,
          volume: null,
          content: "Kết quả tách từ máy chủ",
        },
      ],
      truncated: false,
      warnings: [],
    }
    const serverFallback = vi.fn(async () => expectedServerResult)

    const outcome = await splitChaptersFile(file, {
      createWorker: () => createErroringMockWorker(),
      serverFallback,
    })

    expect(outcome.mode).toBe("server-fallback")
    expect(serverFallback).toHaveBeenCalledTimes(1)
    expect(outcome.result).toEqual(expectedServerResult)
  })

  it("throws InvalidUtf8Error without falling back to server on invalid UTF-8 bytes", async () => {
    const invalidBytes = new Uint8Array(WORKER_MIN_BYTES + 32)
    invalidBytes.fill(0x61)
    invalidBytes[10] = 0xff
    invalidBytes[11] = 0xfe
    const file = new File([invalidBytes], "bad-utf8.txt", {
      type: "text/plain",
    })

    const serverFallback = vi.fn()
    await expect(
      splitChaptersFile(file, {
        createWorker: () =>
          createDispatchingMockWorker(handleSplitChaptersWorkerRequest),
        serverFallback,
      })
    ).rejects.toBeInstanceOf(InvalidUtf8Error)
    expect(serverFallback).not.toHaveBeenCalled()
  })

  it("cancels and terminates the Worker immediately when AbortSignal fires", async () => {
    const file = makeTextFile("a".repeat(WORKER_MIN_BYTES + 16), "cancel.txt")
    const controller = new AbortController()
    let terminated = false
    let markPosted: (() => void) | null = null
    const posted = new Promise<void>((resolve) => {
      markPosted = resolve
    })

    const promise = splitChaptersFile(file, {
      signal: controller.signal,
      createWorker: () => ({
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage() {
          markPosted?.()
        },
        terminate() {
          terminated = true
        },
      }),
    })

    await posted
    controller.abort()

    await expect(promise).rejects.toBeInstanceOf(WorkerAbortError)
    expect(terminated).toBe(true)
    expect(isWorkerAbortError(new WorkerAbortError())).toBe(true)
  })

  it("rejects with WorkerTimeoutError after 15s, terminates Worker, and does NOT fallback", async () => {
    vi.useFakeTimers()
    const file = makeTextFile("a".repeat(WORKER_MIN_BYTES + 16), "slow.txt")
    let terminated = false
    const serverFallback = vi.fn()

    const promise = splitChaptersFile(file, {
      createWorker: () =>
        createHangingMockWorker(() => {
          terminated = true
        }),
      serverFallback,
    })

    const assertion = expect(promise).rejects.toBeInstanceOf(WorkerTimeoutError)
    await vi.advanceTimersByTimeAsync(WORKER_TIMEOUT_MS + 10)
    await assertion

    expect(terminated).toBe(true)
    expect(serverFallback).not.toHaveBeenCalled()
  })
})

describe("parseCsvPreviewFile (Web Worker & fallbacks)", () => {
  it("produces 100% identical output between worker and direct parseCsvPreview for >= 100 KB CSV", async () => {
    const lines = [
      "\uFEFFsource_term,target_term,term_type,aliases,priority,note",
      '"Mana, ""Core""",Lõi Mana,item,Mana Stone|Hạch Mana,80,"Ghi chú\ncó xuống dòng"',
      '"Malformed quote,broken,other,,50,lỗi',
    ]
    for (let i = 0; i < 2050; i += 1) {
      lines.push(
        `SourceTerm_${i},Bản dịch số ${i},other,AliasA_${i}|AliasB_${i},50,Ghi chú mẫu cho dòng số ${i}`
      )
    }
    const sample = lines.join("\r\n")
    const file = makeTextFile(sample, "glossary-large.csv", "text/csv")
    expect(file.size).toBeGreaterThanOrEqual(WORKER_MIN_BYTES)

    let workerCreated = 0
    const outcome = await parseCsvPreviewFile(file, {
      createWorker: () => {
        workerCreated += 1
        return createDispatchingMockWorker<
          CsvPreviewWorkerRequest,
          ReturnType<typeof handleCsvPreviewWorkerRequest>
        >(handleCsvPreviewWorkerRequest)
      },
    })

    const direct = parseCsvPreview(sample)

    expect(outcome.mode).toBe("worker")
    expect(workerCreated).toBe(1)
    expect(outcome.result).toEqual(direct)
    expect(outcome.result.tooManyRows).toBe(true)
    expect(outcome.result.previewRows).toHaveLength(10)
  })

  it("runs directly for < 100 KB CSV and falls back on Worker error for >= 100 KB CSV", async () => {
    const smallCsv =
      "source_term,target_term,term_type,aliases,priority,note\nSword,Kiếm,item,,50,\n"
    const smallFile = makeTextFile(smallCsv, "small.csv", "text/csv")
    const createWorker = vi.fn(() => createHangingMockWorker())

    const smallOutcome = await parseCsvPreviewFile(smallFile, { createWorker })
    expect(smallOutcome.mode).toBe("direct")
    expect(createWorker).not.toHaveBeenCalled()
    expect(smallOutcome.result).toEqual(parseCsvPreview(smallCsv))

    const largeCsv =
      "source_term,target_term,term_type,aliases,priority,note\n" +
      "LongTerm,Bản dịch dài,other,Alias1|Alias2,50,Ghi chú lặp lại để đủ 100 KB\n".repeat(
        1800
      )
    const largeFile = makeTextFile(largeCsv, "large.csv", "text/csv")
    expect(largeFile.size).toBeGreaterThanOrEqual(WORKER_MIN_BYTES)

    const fallbackOutcome = await parseCsvPreviewFile(largeFile, {
      createWorker: () => createErroringMockWorker(),
    })
    expect(fallbackOutcome.mode).toBe("direct-fallback")
    expect(fallbackOutcome.result).toEqual(parseCsvPreview(largeCsv))
  })

  it("rejects with WorkerTimeoutError after 15s without falling back", async () => {
    vi.useFakeTimers()
    const file = makeTextFile(
      "source_term,target_term,term_type,aliases,priority,note\n" +
        "A,B,other,,50,x\n".repeat(8000),
      "slow.csv",
      "text/csv"
    )
    expect(file.size).toBeGreaterThanOrEqual(WORKER_MIN_BYTES)

    let terminated = false
    const promise = parseCsvPreviewFile(file, {
      createWorker: () =>
        createHangingMockWorker(() => {
          terminated = true
        }),
    })

    const assertion = expect(promise).rejects.toBeInstanceOf(WorkerTimeoutError)
    await vi.advanceTimersByTimeAsync(WORKER_TIMEOUT_MS + 10)
    await assertion
    expect(terminated).toBe(true)
  })
})

describe("isReaderChapterPath", () => {
  it("matches only valid chapter reader routes", () => {
    expect(isReaderChapterPath("/truyen/tram-gio/chuong-1")).toBe(true)
    expect(isReaderChapterPath("/truyen/tram-gio/chuong-120/")).toBe(true)
    expect(isReaderChapterPath("/")).toBe(false)
    expect(isReaderChapterPath("/truyen/tram-gio")).toBe(false)
    expect(isReaderChapterPath("/truyen/tram-gio/chuong-0")).toBe(false)
    expect(isReaderChapterPath("/truyen/tram-gio/chuong-abc")).toBe(false)
    expect(isReaderChapterPath("/studio/truyen/123/chuong")).toBe(false)
    expect(isReaderChapterPath(null)).toBe(false)
  })
})
