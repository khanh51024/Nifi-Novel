import type { WorkerResponseMessage } from "./run-worker-task"
import {
  handleSplitChaptersWorkerRequest,
  type SplitChaptersWorkerRequest,
  type SplitChaptersWorkerResult,
} from "./split-chapters-handler"

interface SplitChaptersWorkerScope {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<SplitChaptersWorkerRequest>) => void
  ) => void
  postMessage: (
    message: WorkerResponseMessage<SplitChaptersWorkerResult>
  ) => void
}

const workerScope = self as unknown as SplitChaptersWorkerScope

workerScope.addEventListener("message", (event) => {
  const response = handleSplitChaptersWorkerRequest(event.data)
  workerScope.postMessage(response)
})
