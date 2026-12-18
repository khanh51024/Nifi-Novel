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
const WEBKIT_ABORT_ACCESS_CONTROL_RE =
  /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+(?:\/api\/v1\/\S+|\/\S*[?&]_rsc=\S+)\s+due to access control checks\.?$/

const FIREFOX_LANDMARK_SELECTORS = [
  'body > header:not([aria-hidden="true"])',
  'main#main-content:not([aria-hidden="true"])',
  'body > footer:not([aria-hidden="true"])',
  '[role="dialog"]',
  '[role="alertdialog"]',
] as const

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

export async function dismissToasts(page: Page) {
  await page
    .locator(
      '[data-sonner-toast]:not([data-removed="true"]) button[data-close-button]'
    )
    .evaluateAll((buttons) => {
      for (const button of buttons) {
        if (button instanceof HTMLElement) {
          button.click()
        }
      }
    })
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, {
    timeout: 10_000,
  })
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
    // Firefox headless dễ crash renderer ("Page crashed") khi axe quét color-contrast toàn trang lớn.
    // Tách quét theo từng landmark và tắt color-contrast chỉ riêng trên Firefox (đã phủ đủ ở Chromium/WebKit/Mobile).
    const activeLandmarks: string[] = []
    for (const selector of FIREFOX_LANDMARK_SELECTORS) {
      if ((await page.locator(`${selector}:visible`).count()) > 0) {
        activeLandmarks.push(selector)
      }
    }

    if (activeLandmarks.length > 0) {
      for (const selector of activeLandmarks) {
        const results = await new AxeBuilder({ page })
          .include(selector)
          .withTags([...WCAG_AXE_TAGS])
          .disableRules(["color-contrast"])
          .analyze()
        expect(results.violations, `Axe violations in ${selector}`).toEqual([])
      }
      return
    }

    const fallbackResults = await new AxeBuilder({ page })
      .withTags([...WCAG_AXE_TAGS])
      .disableRules(["color-contrast"])
      .analyze()
    expect(fallbackResults.violations).toEqual([])
    return
  }

  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_AXE_TAGS])
    .analyze()
  expect(results.violations).toEqual([])
}
