import {
  parseCsvPreview,
  type CsvPreviewResult,
} from "../../features/studio/glossary/csv-preview"
import {
  decodeUtf8ArrayBuffer,
  InvalidUtf8Error,
  type WorkerResponseMessage,
} from "./run-worker-task"

export interface CsvPreviewWorkerRequest {
  buffer: ArrayBuffer
}

export function handleCsvPreviewWorkerRequest(
  request: CsvPreviewWorkerRequest
): WorkerResponseMessage<CsvPreviewResult> {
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
      message: "Invalid UTF-8 CSV content",
    }
  }

  try {
    const result = parseCsvPreview(text)
    return { ok: true, result }
  } catch (error) {
    return {
      ok: false,
      code: "CSV_PREVIEW_FAILED",
      message:
        error instanceof Error ? error.message : "Failed to parse CSV preview",
    }
  }
}
