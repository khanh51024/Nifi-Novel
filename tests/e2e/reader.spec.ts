import { expect, test } from "@playwright/test"

import { GUEST_HISTORY_KEY } from "../../src/lib/history/guest-history"
import { progressInputSchema } from "../../src/lib/schemas/library"
import { READER_SETTINGS_STORAGE_KEY } from "../../src/features/reader/reader-settings-store"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { readerProgressEmail, SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  resolveBaseOrigin,
  waitForHydratedReader,
} from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
  waitForOverlaysSettled,
} from "./helpers/runtime"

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
    const reader1 = await waitForHydratedReader(page)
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
    const reader2 = await waitForHydratedReader(page)
    await expect(
      reader2.getByRole("heading", {
        level: 1,
        name: new RegExp(featuredNovel.secondChapter.title),
      })
    ).toBeVisible()
    await expect(reader2.getByText("Bản dịch của phiên bản cũ")).toBeVisible()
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
    const reader3 = await waitForHydratedReader(page)
    await expect(reader3.getByText("Chưa có bản dịch tiếng Việt")).toBeVisible()
    await expect(
      reader3.getByRole("link", { name: "Đăng nhập để dịch" })
    ).toBeVisible()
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
    await waitForHydratedReader(page)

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
    const readerVi = await waitForHydratedReader(page)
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

    const readerRoot = await waitForHydratedReader(page)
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
    const reloadedRoot = await waitForHydratedReader(page)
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

    // Proxy issues an HTTP 301 for old novel slugs to the canonical chapter URL.
    const redirectedPath = `/truyen/${novelLifecycle.redirectTargetSlug}/chuong-${novelLifecycle.redirectTargetFirstChapter.number}`
    await page.goto(
      `/truyen/${novelLifecycle.oldRedirectSlug}/chuong-${novelLifecycle.redirectTargetFirstChapter.number}`
    )
    await expect(page).toHaveURL((url) => url.pathname === redirectedPath, {
      timeout: 10_000,
    })
    const redirectedReader = await waitForHydratedReader(page)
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
    await waitForOverlaysSettled(page, bookmarkDialog)
    await expect(
      bookmarkDialog.getByRole("link", { name: "Đăng nhập để tiếp tục" })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(
        `/truyen/${novelLifecycle.redirectTargetSlug}/chuong-${novelLifecycle.redirectTargetFirstChapter.number}`
      )}`
    )
    await page.keyboard.press("Escape")
    await expect(bookmarkDialog).toBeHidden()
    await waitForOverlaysSettled(page)

    runtime.assertClean()
  })

  test("authenticated member sends progress POST body matching progressInputSchema", async ({
    browserName,
    page,
  }, testInfo) => {
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const credentials = {
      headers: { Origin: origin },
      data: {
        email: readerProgressEmail(testInfo.project.name),
        password: SEED_LOCAL_PASSWORD,
      },
    }
    let signInResponse = await page.request.post("/api/v1/auth/sign-in", credentials)
    if (signInResponse.status() === 401) {
      // Local Auth auto-confirms new accounts. Keep this spec separate from library's seeds.
      expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(origin).hostname)
      const signUpResponse = await page.request.post("/api/v1/auth/sign-up", credentials)
      expect(signUpResponse.ok()).toBe(true)
      signInResponse = await page.request.post("/api/v1/auth/sign-in", credentials)
    }
    expect(signInResponse.ok()).toBe(true)

    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA
    const progressPath = `/api/v1/me/progress/${featuredNovel.id}`
    const capturedBookmarks: Array<Record<string, unknown>> = []

    await page.route(`**${progressPath}`, async (route) => {
      await route.fulfill({ status: 204 })
    })
    const waitForProgress = () =>
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === progressPath &&
          response.request().method() === "POST"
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

    const [firstResponse] = await Promise.all([
      waitForProgress(),
      page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
      ),
    ])
    expect(firstResponse.status()).toBe(204)
    const first = firstResponse.request()
    expect(first.headers()["content-type"]).toContain("text/plain")
    const parsed = progressInputSchema.parse(first.postDataJSON())
    expect(parsed.chapterId).toBe(featuredNovel.firstChapter.id)
    expect(parsed.paragraphIndex).toBeGreaterThanOrEqual(0)
    expect(parsed.percent).toBeGreaterThanOrEqual(0)
    expect(parsed.percent).toBeLessThanOrEqual(1)

    // WebKit's interception does not expose the Blob body. Capture it at sendBeacon
    // while still sending the original beacon and waiting for its POST response.
    const [beaconResponse, beaconBody] = await Promise.all([
      waitForProgress(),
      page.evaluate((path) => {
        const sendBeacon = navigator.sendBeacon
        let body: Blob | undefined
        navigator.sendBeacon = (url, data) => {
          if (new URL(url, location.href).pathname === path && data instanceof Blob) {
            body = data
          }
          return sendBeacon.call(navigator, url, data)
        }
        try {
          window.dispatchEvent(new Event("pagehide"))
        } finally {
          navigator.sendBeacon = sendBeacon
        }
        return body?.text()
      }, progressPath),
    ])
    expect(beaconResponse.status()).toBe(204)
    const interceptedBody = beaconResponse.request().postData()
    const rawBeaconBody = interceptedBody || (browserName === "webkit" ? beaconBody : undefined)
    expect(rawBeaconBody).toBeTruthy()
    const beaconParsed = progressInputSchema.parse(
      JSON.parse(rawBeaconBody!)
    )
    expect(beaconParsed.chapterId).toBe(featuredNovel.firstChapter.id)

    // Member bookmark creation via B shortcut + note.
    const memberReader = await waitForHydratedReader(page)
    await memberReader
      .locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      .click()
    await page.keyboard.press("b")
    const bookmarkDialog = page.getByRole("dialog", {
      name: "Thêm dấu trang",
    })
    await waitForOverlaysSettled(page, bookmarkDialog)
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

    // Leave the authenticated page before revoking the session cookie so mounted header bells cannot race into 401.
    await page.goto("about:blank")
    await page.request.post("/api/v1/auth/sign-out", {
      headers: { Origin: origin },
    })

    runtime.assertClean()
  })

  test("P7-05: SSR HTML includes full paragraphs without hydration warnings, and non-prefetched / and /dang-nhap header links still navigate", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA
    const chapterUrl = `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`

    // Server HTML response must include full paragraph elements with expected attributes.
    const htmlRes = await page.request.get(chapterUrl)
    expect(htmlRes.ok()).toBe(true)
    const rawHtml = await htmlRes.text()
    expect(rawHtml).toContain('data-paragraph-index="0"')
    expect(rawHtml).toContain('data-reader-part="translation"')
    expect(rawHtml).toContain(featuredNovel.firstChapter.translatedParagraph0)

    // Visit reader and verify clicking / (Trang chủ) still navigates cleanly.
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(chapterUrl)
    await waitForHydratedReader(page)

    await page
      .getByRole("navigation", { name: "Điều hướng chính" })
      .getByRole("link", { name: "Trang chủ" })
      .click()
    await page.waitForURL((url) => url.pathname === "/")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    // Return to reader and verify clicking /dang-nhap (Đăng nhập) still navigates cleanly.
    await page.goto(chapterUrl)
    await waitForHydratedReader(page)

    await page
      .locator("header")
      .getByRole("link", { name: "Đăng nhập" })
      .click()
    await page.waitForURL((url) => url.pathname === "/dang-nhap")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    runtime.assertClean()
  })
})
