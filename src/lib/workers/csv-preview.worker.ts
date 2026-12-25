import type { CsvPreviewResult } from "../../features/studio/glossary/csv-preview"
import type { WorkerResponseMessage } from "./run-worker-task"
import {
  handleCsvPreviewWorkerRequest,
  type CsvPreviewWorkerRequest,
} from "./csv-preview-handler"

interface CsvPreviewWorkerScope {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<CsvPreviewWorkerRequest>) => void
  ) => void
  postMessage: (message: WorkerResponseMessage<CsvPreviewResult>) => void
}

const workerScope = self as unknown as CsvPreviewWorkerScope

workerScope.addEventListener("message", (event) => {
  const response = handleCsvPreviewWorkerRequest(event.data)
  workerScope.postMessage(response)
})
