import type { ChapterImportResult } from "../contracts/studio"
import { splitChapters } from "../studio/split-chapters"
import {
  decodeUtf8ArrayBuffer,
  InvalidUtf8Error,
  type WorkerResponseMessage,
} from "./run-worker-task"

export interface SplitChaptersWorkerOptions {
  maxChapters?: number
  maxCharsPerChapter?: number
}

export interface SplitChaptersWorkerRequest {
  buffer: ArrayBuffer
  options?: SplitChaptersWorkerOptions
  includeRawTextOnFallback?: boolean
}

export interface SplitChaptersWorkerResult {
  importResult: ChapterImportResult
  rawText?: string
}

export function handleSplitChaptersWorkerRequest(
  request: SplitChaptersWorkerRequest
): WorkerResponseMessage<SplitChaptersWorkerResult> {
  let text: string
  try {
    text = decodeUtf8ArrayBuffer(request.buffer)
  } catch (error) {
    if (error instanceof InvalidUtf8Error) {
      return {
        ok: false,
        code: "INVALID_UTF8",
        message: error.message,
      }
    }
    return {
      ok: false,
      code: "INVALID_UTF8",
      message: "Invalid UTF-8 text content",
    }
  }

  try {
    const importResult = splitChapters(text, request.options)
    const needsRawText =
      request.includeRawTextOnFallback === true &&
      (importResult.truncated || importResult.chapters.length !== 1)

    return {
      ok: true,
      result: needsRawText
        ? { importResult, rawText: text.replace(/^\uFEFF/u, "") }
        : { importResult },
    }
  } catch (error) {
    return {
      ok: false,
      code: "SPLIT_FAILED",
      message:
        error instanceof Error ? error.message : "Failed to split chapters",
    }
  }
}
