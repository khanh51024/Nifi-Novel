import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"

export const WCAG_AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const

export async function trackRuntimeErrors(
  page: Page,
  options?: { allowStatuses?: number[] }
) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []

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
    // WebKit báo prefetch RSC bị hủy khi chuyển trang thành lỗi "access control checks" (không phải lỗi ứng dụng).
    // Tương tự với fetch /api/v1 cùng origin bị hủy khi chuyển trang (mã ứng dụng đã catch + AbortController).
    if (/([?&]_rsc=|\/localhost:\d+\/api\/v1\/)\S* due to access control checks\.?$/.test(error.message)) {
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
  // Toast đang hiện/mờ dần (opacity giữa chừng) làm axe đo sai độ tương phản: chờ hiệu ứng của toast chạy xong.
  await page.locator("[data-sonner-toast]").evaluateAll((toasts) =>
    Promise.all(toasts.flatMap((toast) => toast.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))))
  )
  await expect(page.locator('[data-sonner-toast][data-removed="true"]')).toHaveCount(0, { timeout: 10_000 })
  if (options?.settleLayout) {
    // Let font metrics and the resized layout settle before axe inspects the frame.
    await page.waitForLoadState("load")
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
    })
  }
  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_AXE_TAGS])
    .analyze()
  expect(results.violations).toEqual([])
}
