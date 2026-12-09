import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"

import { GUEST_HISTORY_KEY } from "../../src/lib/history/guest-history"
import { progressInputSchema } from "../../src/lib/schemas/library"
import { READER_SETTINGS_STORAGE_KEY } from "../../src/features/reader/reader-settings-store"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"

async function trackRuntimeErrors(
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
    pageErrors.push(error.message)
  })

  return {
    assertClean: () => {
      expect(pageErrors, "Page runtime errors").toEqual([])
      expect(consoleErrors, "Console errors").toEqual([])
    },
  }
}

async function assertNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  )
  expect(hasOverflow).toBe(false)
}

async function assertAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze()
  expect(results.violations).toEqual([])
}

function visibleReader(page: Page) {
  return page.locator('[data-reader-root="true"]:visible')
}

test.describe("Chapter reader UI (P2-05)", () => {
  test("reads translated/untranslated/partial/vi chapters, switches via buttons and keyboard, and saves guest history", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel, vietnameseNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    // Chapter 1: AI translation done.
    const reader1 = visibleReader(page)
    await expect(
      reader1.getByRole("heading", {
        level: 1,
        name: new RegExp(featuredNovel.firstChapter.title),
      })
    ).toBeVisible()
    await expect(reader1.getByText("Bản dịch AI")).toBeVisible()
    await expect(
      reader1.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
    ).toContainText(featuredNovel.firstChapter.translatedParagraph0)
    await expect(
      reader1.locator('[data-paragraph-index="0"][data-reader-part="original"]')
    ).toBeHidden()

    // Space must NOT trigger chapter navigation (also verifies hydration settled on interactive button).
    await expect(
      reader1.getByRole("button", { name: "Tùy chỉnh hiển thị" })
    ).toBeEnabled()
    await reader1
      .locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      .click()
    await page.keyboard.press("Space")
    expect(new URL(page.url()).pathname).toBe(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    // ArrowRight goes to chapter 2 (stale translation after original edit).
    await page.keyboard.press("ArrowRight")
    await page.waitForURL(
      (url) =>
        url.pathname ===
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`
    )
    const reader2 = visibleReader(page)
    await expect(
      reader2.getByRole("heading", {
        level: 1,
        name: new RegExp(featuredNovel.secondChapter.title),
      })
    ).toBeVisible()
    await expect(reader2.getByText("Có thể cập nhật thuật ngữ")).toBeVisible()
    await expect(
      reader2.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
    ).toContainText(featuredNovel.secondChapter.translatedParagraph0)

    // Next chapter link goes to chapter 3 (untranslated EN original).
    await reader2.getByRole("link", { name: "Chương sau" }).first().click()
    await page.waitForURL(
      (url) =>
        url.pathname ===
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.thirdChapter.number}`
    )
    const reader3 = visibleReader(page)
    await expect(reader3.getByText("Chưa có bản dịch tiếng Việt")).toBeVisible()
    await expect(
      reader3.getByRole("button", { name: "Dịch sang tiếng Việt (sắp có)" })
    ).toBeDisabled()
    await expect(
      reader3.locator('[data-paragraph-index="0"][lang="en"]')
    ).toContainText(featuredNovel.thirdChapter.originalParagraph0)
    await expect(
      reader3.locator('[data-paragraph-index="1"][lang="en"]')
    ).toContainText(featuredNovel.thirdChapter.originalParagraph1)

    // ArrowLeft goes back to chapter 2.
    await page.keyboard.press("ArrowLeft")
    await page.waitForURL(
      (url) =>
        url.pathname ===
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`
    )

    // Guest reading history persisted in localStorage.
    await expect
      .poll(async () =>
        page.evaluate(
          ({ key, novelId, chapterId }) => {
            const raw = window.localStorage.getItem(key)
            if (!raw) return false
            const parsed = JSON.parse(raw) as Array<{
              novelId: string
              chapterId: string
            }>
            return parsed.some(
              (item) => item.novelId === novelId && item.chapterId === chapterId
            )
          },
          {
            key: GUEST_HISTORY_KEY,
            novelId: featuredNovel.id,
            chapterId: featuredNovel.secondChapter.id,
          }
        )
      )
      .toBe(true)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // Vietnamese source novel hides display language option.
    await page.goto(
      `/truyen/${vietnameseNovel.slug}/chuong-${vietnameseNovel.firstChapter.number}`
    )
    const readerVi = visibleReader(page)
    await expect(
      readerVi.locator('[data-paragraph-index="0"][lang="vi"]')
    ).toContainText(vietnameseNovel.firstChapter.paragraph0)
    await readerVi.getByRole("button", { name: "Tùy chỉnh hiển thị" }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await expect(page.getByText("Ngôn ngữ hiển thị")).toBeHidden()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()

    // Mobile 375px check.
    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    runtime.assertClean()
  })

  test("applies display settings instantly, warns on low contrast, and persists after reload without flash", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    const readerRoot = visibleReader(page)
    await readerRoot.getByRole("button", { name: "Tùy chỉnh hiển thị" }).click()
    const settingsDialog = page.getByRole("dialog", {
      name: "Tùy chỉnh hiển thị",
    })
    await expect(settingsDialog).toBeVisible()

    // Switch to sepia theme + increase font size + bilingual mode.
    await settingsDialog.getByRole("radio", { name: "Giấy cũ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()
    await settingsDialog.getByText("Song ngữ").click()

    await expect(readerRoot).toHaveAttribute("data-reader-theme", "sepia")
    await expect(readerRoot).toHaveAttribute("data-display-lang", "bilingual")
    await expect
      .poll(() =>
        readerRoot.evaluate((el) =>
          el.style.getPropertyValue("--reader-font-size")
        )
      )
      .toBe("1.25rem")

    // Both original and translated paragraphs are visible in bilingual mode.
    await expect(
      readerRoot.locator('[data-paragraph-index="0"][data-reader-part="original"]')
    ).toBeVisible()
    await expect(
      readerRoot.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
    ).toBeVisible()

    // Verify WCAG accessibility on sepia + open settings sheet.
    await assertAccessible(page)

    // Custom low-contrast color triggers < 4.5:1 warning.
    await settingsDialog.getByRole("radio", { name: "Tùy chỉnh" }).click()
    await settingsDialog.locator("#reader-custom-bg").fill("#ffffff")
    await settingsDialog.locator("#reader-custom-fg").fill("#cccccc")
    await expect(settingsDialog.getByText(/Độ tương phản thấp/)).toBeVisible()

    // Reset defaults, then apply sepia + 19px before reload.
    await settingsDialog.getByRole("button", { name: "Khôi phục mặc định" }).click()
    await expect(readerRoot).toHaveAttribute("data-reader-theme", "system")

    await settingsDialog.getByRole("radio", { name: "Giấy cũ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()
    await page.keyboard.press("Escape")
    await expect(settingsDialog).toBeHidden()

    await expect
      .poll(async () =>
        page.evaluate(
          (key) => window.localStorage.getItem(key),
          READER_SETTINGS_STORAGE_KEY
        )
      )
      .toContain('"theme":"sepia"')

    // Install pre-hydration observer before reload to ensure no visible flash to default theme.
    await page.addInitScript(() => {
      const seenThemes: string[] = []
      ;(window as unknown as { __readerThemesSeen?: string[] }).__readerThemesSeen =
        seenThemes
      const recordVisibleTheme = () => {
        const root = document.querySelector('[data-reader-root="true"]')
        if (!root || root.closest("[hidden]")) return
        if (window.getComputedStyle(root).display === "none") return
        const theme = root.getAttribute("data-reader-theme")
        if (theme && seenThemes.at(-1) !== theme) {
          seenThemes.push(theme)
        }
      }
      const observer = new MutationObserver(recordVisibleTheme)
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-reader-theme", "hidden"],
      })
    })

    await page.reload()
    const reloadedRoot = visibleReader(page)
    await expect(reloadedRoot).toHaveAttribute("data-reader-theme", "sepia")
    await expect
      .poll(() =>
        reloadedRoot.evaluate((el) =>
          el.style.getPropertyValue("--reader-font-size")
        )
      )
      .toBe("1.1875rem")

    const themesObserved = await page.evaluate(
      () =>
        (window as unknown as { __readerThemesSeen?: string[] })
          .__readerThemesSeen ?? []
    )
    expect(themesObserved).not.toContain("system")
    await assertAccessible(page)

    runtime.assertClean()
  })

  test("handles 18+ MatureGate returnTo, guest bookmark prompt, redirect, and 404 chapters", async ({
    page,
  }) => {
    // `chuong-abc` returns a real HTTP 404 document, which the browser logs as a failed resource.
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [404] })
    const { featuredNovel, novelLifecycle } = CATALOG_E2E_DATA

    // 18+ mature novel chapter redirects guest sign-in back to chapter URL.
    const matureChapterPath = `/truyen/${novelLifecycle.matureSlug}/chuong-${novelLifecycle.matureFirstChapterNumber}`
    await page.goto(matureChapterPath)
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Nội dung dành cho độc giả đủ 18 tuổi",
      })
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: "Đăng nhập để xem" })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(matureChapterPath)}`
    )
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)
    await assertAccessible(page)

    // Invalid & missing chapter segments render 404 UI + noindex.
    await page.goto(
      `/truyen/${featuredNovel.slug}/${novelLifecycle.invalidChapterSegment}`
    )
    await expect(
      page.getByRole("heading", { level: 1, name: "Không tìm thấy chương này" })
    ).toBeVisible()
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)

    await page.goto(
      `/truyen/${featuredNovel.slug}/${novelLifecycle.missingChapterSegment}`
    )
    await expect(
      page.getByRole("heading", { level: 1, name: "Không tìm thấy chương này" })
    ).toBeVisible()

    // Old slug redirects permanently to canonical slug chapter.
    await page.goto(
      `/truyen/${novelLifecycle.oldRedirectSlug}/chuong-${novelLifecycle.redirectTargetFirstChapter.number}`
    )
    await page.waitForURL(
      (url) =>
        url.pathname ===
        `/truyen/${novelLifecycle.redirectTargetSlug}/chuong-${novelLifecycle.redirectTargetFirstChapter.number}`
    )
    const redirectedReader = visibleReader(page)
    await expect(
      redirectedReader.getByRole("heading", {
        level: 1,
        name: new RegExp(novelLifecycle.redirectTargetFirstChapter.title),
      })
    ).toBeVisible()
    await expect(
      redirectedReader.getByRole("button", { name: "Đánh dấu đoạn" }).first()
    ).toBeVisible()

    // Ensure reader shell is focused/hydrated and press B to open guest bookmark invitation.
    await redirectedReader
      .locator('[data-paragraph-index="0"][lang="vi"]')
      .click()
    await page.keyboard.press("b")
    const bookmarkDialog = page.getByRole("dialog", {
      name: "Đăng nhập để lưu dấu trang",
    })
    await expect(bookmarkDialog).toBeVisible()
    await expect(
      bookmarkDialog.getByRole("link", { name: "Đăng nhập để tiếp tục" })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(
        `/truyen/${novelLifecycle.redirectTargetSlug}/chuong-${novelLifecycle.redirectTargetFirstChapter.number}`
      )}`
    )
    await page.keyboard.press("Escape")

    runtime.assertClean()
  })

  test("authenticated member sends progress POST body matching progressInputSchema", async ({
    page,
  }) => {
    const signInResponse = await page.request.post("/api/v1/auth/sign-in", {
      headers: { Origin: "http://localhost:3000" },
      data: {
        email: "seed-author@example.test",
        password: "NifiSeed-local-2026!",
      },
    })
    test.skip(
      !signInResponse.ok(),
      "Local Supabase auth is not running/seeded for authenticated E2E test"
    )

    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA
    const capturedBodies: Array<{ contentType: string; rawBody: string }> = []
    const capturedBookmarks: Array<Record<string, unknown>> = []

    await page.route(
      `**/api/v1/me/progress/${featuredNovel.id}`,
      async (route) => {
        const request = route.request()
        capturedBodies.push({
          contentType: request.headers()["content-type"] ?? "",
          rawBody: request.postData() ?? "",
        })
        await route.fulfill({ status: 204, body: "" })
      }
    )

    await page.route("**/api/v1/me/bookmarks", async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as Record<string, unknown>
        capturedBookmarks.push(body)
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            id: "20000000-0000-4003-8000-000000000099",
            novelId: featuredNovel.id,
            chapterId: featuredNovel.firstChapter.id,
            novel: {
              id: featuredNovel.id,
              slug: featuredNovel.slug,
              title: featuredNovel.title,
              coverUrl: null,
            },
            chapter: {
              number: featuredNovel.firstChapter.number,
              title: featuredNovel.firstChapter.title,
            },
            paragraphIndex: body.paragraphIndex,
            excerpt: body.excerpt,
            note: body.note ?? null,
            createdAt: "2026-12-09T10:00:00Z",
          }),
        })
        return
      }
      await route.continue()
    })

    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    await expect.poll(() => capturedBodies.length).toBeGreaterThan(0)
    const first = capturedBodies[0]
    expect(first.contentType).toContain("text/plain")
    const parsed = progressInputSchema.parse(JSON.parse(first.rawBody))
    expect(parsed.chapterId).toBe(featuredNovel.firstChapter.id)
    expect(parsed.paragraphIndex).toBeGreaterThanOrEqual(0)
    expect(parsed.percent).toBeGreaterThanOrEqual(0)
    expect(parsed.percent).toBeLessThanOrEqual(1)

    // Trigger pagehide to exercise sendBeacon progress flush.
    const countBeforeLeave = capturedBodies.length
    await page.evaluate(() => {
      window.dispatchEvent(new Event("pagehide"))
    })
    await expect
      .poll(() => capturedBodies.length)
      .toBeGreaterThan(countBeforeLeave)
    const beaconParsed = progressInputSchema.parse(
      JSON.parse(capturedBodies.at(-1)!.rawBody)
    )
    expect(beaconParsed.chapterId).toBe(featuredNovel.firstChapter.id)

    // Member bookmark creation via B shortcut + note.
    const readerRoot = visibleReader(page)
    await readerRoot
      .locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      .click()
    await page.keyboard.press("b")
    const bookmarkDialog = page.getByRole("dialog", {
      name: "Thêm dấu trang",
    })
    await expect(bookmarkDialog).toBeVisible()
    await bookmarkDialog
      .getByLabel(/Ghi chú/)
      .fill("Đánh dấu đoạn mở đầu")
    await bookmarkDialog.getByRole("button", { name: "Lưu dấu trang" }).click()
    await expect.poll(() => capturedBookmarks.length).toBeGreaterThan(0)
    const sentBookmark = capturedBookmarks[0]
    expect(sentBookmark.chapterId).toBe(featuredNovel.firstChapter.id)
    expect(sentBookmark.paragraphIndex).toBe(0)
    expect(String(sentBookmark.excerpt ?? "").length).toBeLessThanOrEqual(80)
    expect(sentBookmark.note).toBe("Đánh dấu đoạn mở đầu")

    // Clean up session cookie so other tests stay guest.
    await page.request.post("/api/v1/auth/sign-out", {
      headers: { Origin: "http://localhost:3000" },
    })

    runtime.assertClean()
  })
})
