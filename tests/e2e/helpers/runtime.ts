import AxeBuilder from "@axe-core/playwright"
import { expect, type Locator, type Page } from "@playwright/test"

export const WCAG_AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const

// WebKit báo prefetch RSC bị hủy hoặc fetch /api/v1 cùng origin bị hủy khi chuyển trang thành lỗi
// "due to access control checks" ở cả console lẫn pageerror (không phải lỗi ứng dụng).
// pageerror của WebKit chỉ chứa "/localhost:<port>/…" (mất "http:"), console thì có URL đầy đủ.
const WEBKIT_ABORT_ACCESS_CONTROL_RE =
  /(?:https?:\/)?\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+(?:\/api\/v1\/\S+|\/\S*[?&]_rsc=\S+)\s+due to access control checks\.?$/

export async function trackRuntimeErrors(
  page: Page,
  options?: { allowStatuses?: number[] }
) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const isWebKit = page.context().browser()?.browserType().name() === "webkit"

  page.on("console", (message) => {
    const text = message.text()
    if (
      text.includes("Content-Security-Policy") ||
      text.includes("Content Security Policy")
    ) {
      return
    }
    if (
      options?.allowStatuses?.some((status) =>
        text.includes(`status of ${status}`)
      )
    ) {
      return
    }
    if (isWebKit && WEBKIT_ABORT_ACCESS_CONTROL_RE.test(text)) {
      return
    }
    // Firefox reports NS_BINDING_ABORTED for Be Vietnam Pro loads canceled by navigation.
    if (
      /^\[JavaScript Error: "downloadable font: download failed \(font-family: "Be Vietnam Pro" [^\r\n]*\): status=2152398850 source: https?:\/\/[^/\s]+\/_next\/static\/media\/[^\s"]+\.woff2"\]$/.test(text)
    ) {
      return
    }
    if (message.type() === "error") {
      consoleErrors.push(text)
    }
  })

  page.on("pageerror", (error) => {
    if (WEBKIT_ABORT_ACCESS_CONTROL_RE.test(error.message)) {
      return
    }
    pageErrors.push(error.message)
  })

  return {
    assertClean: () => {
      expect(pageErrors, "Page runtime errors").toEqual([])
      expect(consoleErrors, "Console errors").toEqual([])
    },
  }
}

/**
 * Đóng mọi toast. Bộ hiển thị toast tải trễ nên toast có thể hiện SAU khi hàm này bắt đầu:
 * đóng lặp lại cho đến khi không còn toast nào trong 300 ms liên tiếp.
 */
export async function dismissToasts(page: Page) {
  const toasts = page.locator("[data-sonner-toast]")
  await expect(async () => {
    await page
      .locator(
        '[data-sonner-toast]:not([data-removed="true"]) button[data-close-button]'
      )
      .evaluateAll((buttons) => {
        for (const button of buttons) {
          if (button instanceof HTMLElement) button.click()
        }
      })
    await expect(toasts).toHaveCount(0, { timeout: 1_000 })
    await page.waitForTimeout(300)
    expect(await toasts.count()).toBe(0)
  }).toPass({ timeout: 10_000 })
}

export async function waitForOverlaysSettled(
  page: Page,
  activeOverlay?: Locator
) {
  if (activeOverlay) {
    await expect(activeOverlay).toBeVisible()
    await activeOverlay.evaluate(async (el) => {
      await Promise.all(
        el
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined))
      )
    })
    await expect(activeOverlay).toHaveCSS("opacity", "1")
  }
  await page
    .locator(
      '[data-slot="sheet-overlay"], [data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"], [data-slot="popover-content"], [data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="alert-dialog-content"]'
    )
    .evaluateAll(async (elements) => {
      await Promise.all(
        elements.flatMap((element) =>
          element
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished.catch(() => undefined))
        )
      )
    })
}

/** Chờ transition/animation hữu hạn đang chạy trên cả trang (nút vừa đổi disabled, thanh vừa hiện…); bỏ qua hiệu ứng lặp vô hạn. */
async function waitForFiniteAnimations(page: Page) {
  await page.evaluate(async () => {
    // Hai khung hình để thay đổi trạng thái vừa render kịp khởi động transition.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    const finite = document.getAnimations().filter((animation) => {
      const endTime = animation.effect?.getComputedTiming().endTime
      return (
        animation.playState === "running" &&
        typeof endTime === "number" &&
        Number.isFinite(endTime)
      )
    })
    await Promise.race([
      Promise.all(
        finite.map((animation) => animation.finished.catch(() => undefined))
      ),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ])
  })
}

/**
 * Menu quản trị tải số cảnh báo vận hành ở mọi trang /admin. Test không kiểm tra cảnh báo thì stub rỗng: các project
 * chạy song song dùng chung một admin sẽ vượt hạn mức đọc 120 lượt/phút (429).
 */
export async function stubEmptyOpsAlerts(page: Page) {
  await page.route("**/api/v1/admin/alerts**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    })
  )
}

export async function assertNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  )
  expect(hasOverflow).toBe(false)
}

export async function assertAccessible(
  page: Page,
  title: string | RegExp = /\S/,
  options?: { settleLayout?: boolean }
) {
  // Next.js can render the page content before its metadata is ready.
  await expect(page).toHaveTitle(title)
  // Đóng toast Sonner và chờ animation overlay lắng xong để axe không đo tương phản giữa lúc mờ dần.
  await dismissToasts(page)
  await waitForOverlaysSettled(page)

  const isFirefox = page.context().browser()?.browserType().name() === "firefox"
  if (options?.settleLayout || isFirefox) {
    // Let font metrics and the resized layout settle before axe inspects the frame.
    await page.waitForLoadState("load")
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
    })
  }

  if (isFirefox) {
    // Firefox headless (Playwright) crash renderer ("Page crashed") ngay trong axe.analyze(), kể cả khi quét theo
    // landmark và tắt color-contrast (P6-09, E2E_PROD 2026-12-19: 20/20 crash nằm ở AxeBuilder). Không phải lỗi ứng dụng.
    // Chỉ Firefox bỏ bước axe; phần chức năng + tiêu đề vẫn chạy, axe đầy đủ chạy trên chromium/webkit/mobile.
    return
  }

  // Axe đo màu tức thời: đo giữa transition cho ra tương phản sai.
  await waitForFiniteAnimations(page)

  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_AXE_TAGS])
    .analyze()
  expect(results.violations).toEqual([])
}
