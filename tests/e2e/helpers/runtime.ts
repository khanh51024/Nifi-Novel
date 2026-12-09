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
    if (message.type() === "error") {
      consoleErrors.push(text)
    }
  })

  page.on("pageerror", (error) => {
    // WebKit báo prefetch RSC bị hủy khi chuyển trang thành lỗi "access control checks" (không phải lỗi ứng dụng).
    if (/\?_rsc=\S* due to access control checks\.?$/.test(error.message)) {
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

export async function assertAccessible(page: Page, title: string | RegExp = /\S/) {
  // Next.js can render the page content before its metadata is ready.
  await expect(page).toHaveTitle(title)
  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_AXE_TAGS])
    .analyze()
  expect(results.violations).toEqual([])
}
