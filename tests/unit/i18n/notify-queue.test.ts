import { afterEach, describe, expect, it, vi } from "vitest"

import {
  notify,
  registerMountedToaster,
  resetNotifyQueueForTest,
  subscribeToasterWake,
  type SonnerToastAdapter,
} from "@/components/common/notify"

function createMockAdapter() {
  const calls: Array<{
    kind: string
    message: string
    id?: string
    duration?: number
  }> = []
  const adapter: SonnerToastAdapter = {
    success: (message, options) => {
      calls.push({ kind: "success", message, id: options?.id, duration: options?.duration })
      return options?.id ?? "s"
    },
    info: (message, options) => {
      calls.push({ kind: "info", message, id: options?.id, duration: options?.duration })
      return options?.id ?? "i"
    },
    warning: (message, options) => {
      calls.push({ kind: "warning", message, id: options?.id, duration: options?.duration })
      return options?.id ?? "w"
    },
    error: (message, options) => {
      calls.push({ kind: "error", message, id: options?.id, duration: options?.duration })
      return options?.id ?? "e"
    },
  }
  return { adapter, calls }
}

describe("notify queue & lazy Toaster mount ordering", () => {
  afterEach(() => {
    resetNotifyQueueForTest()
  })

  it("wakes lazy Toaster and flushes early toasts in exact FIFO order after mount", () => {
    const wake = vi.fn()
    const unsub = subscribeToasterWake(wake)

    const id1 = notify.info("Thong bao 1", { id: "first" })
    const id2 = notify.success("Thong bao 2")
    const id3 = notify.error("Loi 3", { requestId: "req-99" })

    expect(id1).toBe("first")
    expect(typeof id2).toBe("string")
    expect(typeof id3).toBe("string")
    expect(wake).toHaveBeenCalledTimes(3)

    const { adapter, calls } = createMockAdapter()
    const cleanup = registerMountedToaster(adapter)

    expect(calls.map((c) => `${c.kind}:${c.message}`)).toEqual([
      "info:Thong bao 1",
      "success:Thong bao 2",
      "error:Loi 3 (Mã yêu cầu: req-99)",
    ])

    // Subsequent toast dispatches synchronously once Toaster is ready.
    notify.warning("Canh bao 4")
    expect(calls).toHaveLength(4)
    expect(calls[3]?.kind).toBe("warning")

    cleanup()
    unsub()
  })

  it("wakes subscriber immediately if early toasts were already queued before mount", () => {
    notify.success("Som hon subscriber")
    const wake = vi.fn()
    const unsub = subscribeToasterWake(wake)
    expect(wake).toHaveBeenCalledTimes(1)
    unsub()
  })
})
