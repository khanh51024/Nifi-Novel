import { expect, test, type Page } from "@playwright/test"

import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { waitForHydratedReader } from "./helpers/reading-flow"
import { trackRuntimeErrors } from "./helpers/runtime"

async function trackCspViolations(page: Page) {
  const cspConsoleErrors: string[] = []
  await page.addInitScript(() => {
    const bag: Array<{
      directive: string
      blockedURI: string
      sourceFile: string
    }> = []
    ;(
      window as unknown as {
        __cspViolations?: Array<{
          directive: string
          blockedURI: string
          sourceFile: string
        }>
      }
    ).__cspViolations = bag
    document.addEventListener("securitypolicyviolation", (event) => {
      bag.push({
        directive: event.effectiveDirective || event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
      })
    })
  })
  page.on("console", (message) => {
    const text = message.text()
    if (
      (text.includes("Content-Security-Policy") ||
        text.includes("Content Security Policy")) &&
      !text.includes("'unsafe-inline'")
    ) {
      cspConsoleErrors.push(text)
    }
  })

  return {
    assertNoCspViolations: async () => {
      const rawViolations = await page.evaluate(
        () =>
          (
            window as unknown as {
              __cspViolations?: Array<{
                directive: string
                blockedURI: string
                sourceFile: string
              }>
            }
          ).__cspViolations ?? []
      )
      // In `next dev`, Next.js DevTools injects inline <style> tags into the overlay.
      // Any font-src violation, non-inline style-src violation, or any violation in E2E_PROD must fail.
      const relevant = rawViolations.filter((item) => {
        if (process.env.E2E_PROD) return true
        return !(
          item.directive === "style-src-elem" && item.blockedURI === "inline"
        )
      })
      expect(relevant, "DOM securitypolicyviolation events").toEqual([])
      expect(cspConsoleErrors, "Console CSP errors").toEqual([])
    },
  }
}

async function readCjkFontVars(page: Page) {
  return page.evaluate(() => {
    const style = window.getComputedStyle(document.documentElement)
    return {
      sans: style.getPropertyValue("--font-cjk-sans").trim(),
      serif: style.getPropertyValue("--font-cjk-serif").trim(),
      uiSans: style.getPropertyValue("--font-ui-sans").trim(),
    }
  })
}

async function hasNotoScStylesheetOrFont(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    // Check document.fonts for Noto Sans SC / Noto Serif SC declarations
    for (const face of document.fonts) {
      if (/noto\s+(sans|serif)\s+sc/i.test(face.family)) {
        return true
      }
    }
    // Check loaded CSS rules across accessible stylesheets
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (/--font-cjk-(sans|serif)\s*:|noto\s+(sans|serif)\s+sc/i.test(rule.cssText)) {
            return true
          }
        }
      } catch {
        // Ignore cross-origin sheets if any.
      }
    }
    return false
  })
}

test.describe("Lightweight reader & lazy CJK fonts (P7-07)", () => {
  test("has zero running idle animations on chapter page and still loads comments on scroll", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const csp = await trackCspViolations(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    await waitForHydratedReader(page)

    // Wait 3 seconds while idle at the top of the chapter.
    await page.waitForTimeout(3_000)

    const runningAnimations = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => animation.playState === "running")
        .map((animation) => ({
          id: animation.id,
          name:
            "animationName" in animation
              ? (animation as CSSAnimation).animationName
              : null,
        }))
    )
    expect(runningAnimations).toEqual([])

    // Comments placeholder should remain static without animate-pulse before scrolling.
    const pulsingPlaceholders = await page
      .locator("#comments-section .animate-pulse")
      .count()
    expect(pulsingPlaceholders).toBe(0)

    // Scroll to #comments-section and confirm comments load properly.
    const commentsSection = page.locator("#comments-section")
    await commentsSection.scrollIntoViewIfNeeded()
    await expect(
      commentsSection.getByRole("heading", { level: 2 })
    ).toBeVisible()
    // Once CommentsSection mounts, the sort toggle or guest prompt becomes visible.
    await expect(
      commentsSection.getByRole("button", { name: /Mới nhất|Nổi bật/i }).first()
    ).toBeVisible({ timeout: 15_000 })

    await csp.assertNoCspViolations()
    runtime.assertClean()
  })

  test("keeps ratings and comments skeletons static while idle on novel page", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const csp = await trackCspViolations(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`/truyen/${featuredNovel.slug}`)
    await expect(
      page.getByRole("heading", { level: 1, name: featuredNovel.title })
    ).toBeVisible()

    await page.waitForTimeout(3_000)

    const runningAnimations = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => animation.playState === "running")
        .map((animation) => animation.id)
    )
    expect(runningAnimations).toEqual([])
    expect(await page.locator("#ratings-section .animate-pulse").count()).toBe(0)
    expect(await page.locator("#comments-section .animate-pulse").count()).toBe(0)

    await csp.assertNoCspViolations()
    runtime.assertClean()
  })

  test("does not load Noto SC on non-CJK pages, and loads Noto SC dynamically on Chinese original chapter", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const csp = await trackCspViolations(page)
    const { vietnameseNovel } = CATALOG_E2E_DATA

    const requestedCssResponses: Array<{ url: string; body: string }> = []
    page.on("response", async (response) => {
      const url = response.url()
      if (url.includes("/_next/static/") && url.endsWith(".css")) {
        try {
          const body = await response.text()
          requestedCssResponses.push({ url, body })
        } catch {
          // Ignore aborted/empty responses.
        }
      }
    })

    await page.setViewportSize({ width: 1280, height: 720 })

    // 1. Home page: no Noto SC CSS/font loaded, --font-cjk-* unset.
    await page.goto("/")
    await page.waitForLoadState("load")
    await expect(page.getByRole("main")).toBeVisible()
    await page.waitForTimeout(500)
    const homeVars = await readCjkFontVars(page)
    expect(homeVars.sans).toBe("")
    expect(homeVars.serif).toBe("")
    expect(homeVars.uiSans).not.toBe("")
    expect(await hasNotoScStylesheetOrFont(page)).toBe(false)
    expect(
      requestedCssResponses.some((res) =>
        /Noto\s+(Sans|Serif)\s+SC|--font-cjk-(sans|serif)\s*:/i.test(res.body)
      )
    ).toBe(false)

    // 2. Vietnamese chapter: no Noto SC CSS/font loaded, --font-cjk-* unset.
    await page.goto(
      `/truyen/${vietnameseNovel.slug}/chuong-${vietnameseNovel.firstChapter.number}`
    )
    await waitForHydratedReader(page)
    await page.waitForTimeout(500)
    const viVars = await readCjkFontVars(page)
    expect(viVars.sans).toBe("")
    expect(viVars.serif).toBe("")
    expect(viVars.uiSans).not.toBe("")
    expect(await hasNotoScStylesheetOrFont(page)).toBe(false)

    // 3. Chinese chapter showing original text (p110-bridge/chuong-1, source_lang = zh):
    // Noto SC chunk loads dynamically and defines --font-cjk-sans & --font-cjk-serif.
    await page.goto("/truyen/p110-bridge/chuong-1")
    const zhReader = await waitForHydratedReader(page)
    await expect(zhReader.locator('[lang="zh"]').first()).toContainText("纸灯")

    await expect
      .poll(async () => {
        const vars = await readCjkFontVars(page)
        return Boolean(vars.sans) && Boolean(vars.serif)
      })
      .toBe(true)

    const zhVars = await readCjkFontVars(page)
    expect(zhVars.sans).not.toBe("")
    expect(zhVars.serif).not.toBe("")
    expect(zhVars.uiSans).not.toBe("")
    expect(await hasNotoScStylesheetOrFont(page)).toBe(true)

    await csp.assertNoCspViolations()
    runtime.assertClean()
  })
})
