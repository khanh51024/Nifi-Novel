import { expect, type Response, test } from "@playwright/test"

import { READER_SETTINGS_STORAGE_KEY } from "../../src/features/reader/reader-settings-store"
import { GUEST_HISTORY_KEY } from "../../src/lib/history/guest-history"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import {
  cleanupMemberReadingData,
  pickReadingFlowAccount,
  resolveBaseOrigin,
  visibleReader,
} from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

test.describe("Reading flow E2E (P2-08)", { tag: "@db" }, () => {
  test("guest discovers a seeded novel, reads ch.1, customizes display, reloads, reads ch.2, and sees continue reading", async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    // 1. Home page -> Explore / search.
    await page.goto("/")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await Promise.all([
      page.waitForURL((url) => url.pathname === "/tim-kiem"),
      page.getByRole("link", { name: "Khám phá & tìm kiếm" }).click(),
    ])

    await expect(
      page.getByRole("heading", { level: 1, name: "Tìm kiếm & lọc truyện" })
    ).toBeVisible()
    await expect(page).toHaveTitle(/Tìm kiếm/)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // 2. Search seeded novel -> open novel detail page.
    const searchInput = page.getByRole("searchbox", {
      name: "Tìm kiếm theo tên truyện hoặc tên gốc",
    })
    await searchInput.fill(featuredNovel.searchKeyword)
    await page.waitForURL(
      (url) => url.searchParams.get("q") === featuredNovel.searchKeyword
    )

    const novelLink = page
      .getByRole("link", { name: featuredNovel.title })
      .first()
    await expect(novelLink).toBeVisible()
    await Promise.all([
      page.waitForURL(
        (url) => url.pathname === `/truyen/${featuredNovel.slug}`
      ),
      novelLink.click(),
    ])

    await expect(
      page.getByRole("heading", { level: 1, name: featuredNovel.title })
    ).toBeVisible()
    await expect(page).toHaveTitle(new RegExp(featuredNovel.title))
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // 3. Read chapter 1 -> customize theme & font size -> reload persists.
    await Promise.all([
      page.waitForURL(
        (url) =>
          url.pathname ===
          `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
      ),
      page.getByRole("link", { name: "Đọc từ đầu" }).click(),
    ])

    const reader1 = visibleReader(page)
    await expect(
      reader1.getByRole("heading", {
        level: 1,
        name: new RegExp(featuredNovel.firstChapter.title),
      })
    ).toBeVisible()
    const ch1Paragraph0 = reader1.locator(
      '[data-paragraph-index="0"][data-reader-part="translation"]'
    )
    await expect(ch1Paragraph0).toContainText(
      featuredNovel.firstChapter.translatedParagraph0
    )

    await expect(page).toHaveTitle(new RegExp(featuredNovel.title))
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    const initialFontSizePx = await ch1Paragraph0.evaluate((el) =>
      parseFloat(window.getComputedStyle(el).fontSize)
    )

    await reader1.getByRole("button", { name: "Tùy chỉnh hiển thị" }).click()
    const settingsDialog = page.getByRole("dialog", {
      name: "Tùy chỉnh hiển thị",
    })
    await expect(settingsDialog).toBeVisible()

    await settingsDialog.getByRole("radio", { name: "Giấy cũ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()

    await expect(reader1).toHaveAttribute("data-reader-theme", "sepia")
    await expect
      .poll(() =>
        ch1Paragraph0.evaluate((el) =>
          parseFloat(window.getComputedStyle(el).fontSize)
        )
      )
      .toBeGreaterThan(initialFontSizePx)

    const increasedFontSizePx = await ch1Paragraph0.evaluate((el) =>
      parseFloat(window.getComputedStyle(el).fontSize)
    )

    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.localStorage.getItem(key),
          READER_SETTINGS_STORAGE_KEY
        )
      )
      .toContain('"theme":"sepia"')

    await page.keyboard.press("Escape")
    await expect(settingsDialog).toBeHidden()
    await assertAccessible(page)

    await page.reload()
    const reloadedReader = visibleReader(page)
    await expect(reloadedReader).toHaveAttribute("data-reader-theme", "sepia")
    const reloadedParagraph0 = reloadedReader.locator(
      '[data-paragraph-index="0"][data-reader-part="translation"]'
    )
    await expect
      .poll(() =>
        reloadedParagraph0.evaluate((el) =>
          parseFloat(window.getComputedStyle(el).fontSize)
        )
      )
      .toBe(increasedFontSizePx)

    // 4. Advance to chapter 2 -> wait for guest history -> return to novel page.
    await Promise.all([
      page.waitForURL(
        (url) =>
          url.pathname ===
          `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`
      ),
      reloadedReader.getByRole("link", { name: "Chương sau" }).first().click(),
    ])

    const reader2 = visibleReader(page)
    await expect(
      reader2.getByRole("heading", {
        level: 1,
        name: new RegExp(featuredNovel.secondChapter.title),
      })
    ).toBeVisible()
    await expect(
      reader2.locator(
        '[data-paragraph-index="0"][data-reader-part="translation"]'
      )
    ).toContainText(featuredNovel.secondChapter.translatedParagraph0)

    await expect
      .poll(() =>
        page.evaluate(
          ({ key, novelId, chapterId }) => {
            const raw = window.localStorage.getItem(key)
            if (!raw) return false
            const items = JSON.parse(raw) as Array<{
              novelId: string
              chapterId: string
            }>
            return items.some(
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

    await Promise.all([
      page.waitForURL(
        (url) => url.pathname === `/truyen/${featuredNovel.slug}`
      ),
      reader2.getByRole("link", { name: "Về trang truyện" }).click(),
    ])

    await expect(
      page.getByRole("link", {
        name: `Đọc tiếp · Chương ${featuredNovel.secondChapter.number}`,
      })
    ).toHaveAttribute(
      "href",
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`
    )

    runtime.assertClean()
  })

  test("member reads as guest, signs in with real history sync, favorites, bookmarks, verifies /me/*, and cleans up created items", async ({
    page,
    browserName,
  }, testInfo) => {
    test.fixme(
      browserName === "webkit",
      "WebKit drops Secure session cookies over http://localhost:3000 when NODE_ENV=production (E2E_PROD=1); POST /api/v1/me/history/sync sends no Cookie header (401) and /me/lich-su redirects to /dang-nhap."
    )
    test.setTimeout(60_000)
    const account = pickReadingFlowAccount(testInfo.project.name)
    const { featuredNovel } = CATALOG_E2E_DATA
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)

    // Pre-clean any leftover DB state for this project's account before starting guest steps.
    await cleanupMemberReadingData({
      baseURL: testInfo.project.use.baseURL,
      email: account.email,
      password: account.password,
      novelId: featuredNovel.id,
    })

    const runtime = await trackRuntimeErrors(page)
    const createdBookmarkIds: string[] = []
    const syncResponses: Array<{ ok: boolean; status: number }> = []
    const onSyncResponse = (response: Response) => {
      if (
        response.url().includes("/api/v1/me/history/sync") &&
        response.request().method() === "POST"
      ) {
        syncResponses.push({ ok: response.ok(), status: response.status() })
      }
    }
    page.on("response", onSyncResponse)

    try {
      // 1. Read chapter 1 as guest so real guest history exists in localStorage.
      await page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
      )
      const guestReader = visibleReader(page)
      await expect(
        guestReader.locator(
          '[data-paragraph-index="0"][data-reader-part="translation"]'
        )
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)

      await expect
        .poll(() =>
          page.evaluate(
            ({ key, novelId, chapterId }) => {
              const raw = window.localStorage.getItem(key)
              if (!raw) return false
              const items = JSON.parse(raw) as Array<{
                novelId: string
                chapterId: string
              }>
              return items.some(
                (item) =>
                  item.novelId === novelId && item.chapterId === chapterId
              )
            },
            {
              key: GUEST_HISTORY_KEY,
              novelId: featuredNovel.id,
              chapterId: featuredNovel.firstChapter.id,
            }
          )
        )
        .toBe(true)

      await Promise.all([
        page.waitForURL(
          (url) => url.pathname === `/truyen/${featuredNovel.slug}`
        ),
        guestReader.getByRole("link", { name: "Về trang truyện" }).click(),
      ])

      // 2. Guest Favorite CTA leads to /dang-nhap -> sign in via UI and sync guest history for real.
      await Promise.all([
        page.waitForURL((url) => url.pathname === "/dang-nhap"),
        page.getByRole("link", { name: /^Yêu thích/ }).click(),
      ])

      await page.getByLabel("Email", { exact: true }).fill(account.email)
      await page.getByLabel("Mật khẩu", { exact: true }).fill(account.password)

      const signInResponsePromise = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/auth/sign-in") &&
          response.request().method() === "POST"
      )
      const syncResponsePromise = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/me/history/sync") &&
          response.request().method() === "POST" &&
          response.ok()
      )

      await page.getByRole("button", { name: "Đăng nhập" }).click()
      const signInRes = await signInResponsePromise
      expect(signInRes.ok()).toBe(true)

      await page.waitForURL(
        (url) => url.pathname === `/truyen/${featuredNovel.slug}`
      )

      // 3. Verify synced history at /me/lich-su (primary or fallback sync, exactly once, guest storage cleared).
      const syncedBeforeMePage = syncResponses.some((item) => item.ok)
      await page.goto("/me/lich-su")

      const syncRes = await syncResponsePromise
      expect(syncRes.ok()).toBe(true)
      await expect
        .poll(() =>
          page.evaluate(
            (key) => window.localStorage.getItem(key),
            GUEST_HISTORY_KEY
          )
        )
        .toBeNull()

      if (!syncedBeforeMePage) {
        await page.reload()
      }

      await expect(
        page.getByRole("heading", { level: 1, name: "Lịch sử đọc" })
      ).toBeVisible()
      await expect(
        page.getByRole("link", { name: featuredNovel.title })
      ).toBeVisible()
      expect(syncResponses.filter((item) => item.ok)).toHaveLength(1)

      // 4. Open novel detail page -> favorite the novel.
      await Promise.all([
        page.waitForURL(
          (url) => url.pathname === `/truyen/${featuredNovel.slug}`
        ),
        page.getByRole("link", { name: featuredNovel.title }).click(),
      ])

      const favButton = page.getByRole("button", { name: /^Yêu thích/ })
      await expect(favButton).toBeVisible()
      const favPutPromise = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/v1/me/favorites/${featuredNovel.id}`) &&
          response.request().method() === "PUT"
      )
      await favButton.click()
      const favPutRes = await favPutPromise
      expect(favPutRes.ok()).toBe(true)
      await expect(
        page.getByRole("button", { name: /^Đã yêu thích/ })
      ).toHaveAttribute("aria-pressed", "true")

      // 5. Continue to chapter 1 -> wait for authenticated reader sync -> add bookmark with note.
      const progressPostPromise = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/v1/me/progress/${featuredNovel.id}`) &&
          response.request().method() === "POST"
      )
      await Promise.all([
        page.waitForURL(
          (url) =>
            url.pathname ===
            `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
        ),
        page
          .getByRole("link", {
            name: new RegExp(
              `Đọc tiếp.*Chương ${featuredNovel.firstChapter.number}`
            ),
          })
          .click(),
      ])

      const progressRes = await progressPostPromise
      expect(progressRes.ok()).toBe(true)

      const memberReader = visibleReader(page)
      await memberReader
        .getByRole("button", { name: "Đánh dấu đoạn" })
        .first()
        .click()

      const bookmarkDialog = page.getByRole("dialog", {
        name: "Thêm dấu trang",
      })
      await expect(bookmarkDialog).toBeVisible()
      const bookmarkNote = `Ghi chú E2E ${testInfo.project.name}`
      await bookmarkDialog.getByLabel(/Ghi chú/).fill(bookmarkNote)

      const bookmarkCreatePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/me/bookmarks") &&
          response.request().method() === "POST"
      )
      await bookmarkDialog
        .getByRole("button", { name: "Lưu dấu trang" })
        .click()
      const bmCreateRes = await bookmarkCreatePromise
      expect(bmCreateRes.ok()).toBe(true)

      const bmBody = (await bmCreateRes.json()) as { id?: string }
      expect(bmBody.id).toBeTruthy()
      const createdBookmarkId = bmBody.id!
      createdBookmarkIds.push(createdBookmarkId)

      await expect(bookmarkDialog).toBeHidden()

      // 6. Verify /me/yeu-thich displays novel -> delete ONLY this favorite via UI.
      await page.goto("/me/yeu-thich")
      await expect(
        page.getByRole("heading", { level: 1, name: "Truyện yêu thích" })
      ).toBeVisible()
      const favCard = page
        .locator("li")
        .filter({ hasText: featuredNovel.title })
      await expect(favCard).toBeVisible()

      const favDeletePromise = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/v1/me/favorites/${featuredNovel.id}`) &&
          response.request().method() === "DELETE"
      )
      await favCard.getByRole("button", { name: "Bỏ yêu thích" }).click()
      expect((await favDeletePromise).ok()).toBe(true)
      await expect(favCard).toHaveCount(0)

      // 7. Verify /me/dau-trang displays bookmark -> delete ONLY this bookmark via UI.
      await page.goto("/me/dau-trang")
      await expect(
        page.getByRole("heading", { level: 1, name: "Dấu trang của tôi" })
      ).toBeVisible()
      const bookmarkRow = page
        .locator('[data-slot="card-content"] > div')
        .filter({ hasText: bookmarkNote })
      await expect(bookmarkRow).toBeVisible()

      await bookmarkRow.getByRole("button", { name: "Xóa dấu trang" }).click()
      const confirmDeleteDialog = page.getByRole("alertdialog", {
        name: "Xóa dấu trang này?",
      })
      await expect(confirmDeleteDialog).toBeVisible()

      const bmDeletePromise = page.waitForResponse(
        (response) =>
          response
            .url()
            .includes(`/api/v1/me/bookmarks/${createdBookmarkId}`) &&
          response.request().method() === "DELETE"
      )
      await confirmDeleteDialog
        .getByRole("button", { name: "Xóa dấu trang" })
        .click()
      expect((await bmDeletePromise).ok()).toBe(true)
      await expect(bookmarkRow).toHaveCount(0)

      // 8. Delete ONLY this novel's history item on /me/lich-su (not "Xóa tất cả").
      await page.goto("/me/lich-su")
      await expect(
        page.getByRole("link", { name: featuredNovel.title })
      ).toBeVisible()

      const historyDeletePromise = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/v1/me/history/${featuredNovel.id}`) &&
          response.request().method() === "DELETE"
      )
      await page
        .getByRole("button", {
          name: `Xóa lịch sử đọc của truyện ${featuredNovel.title}`,
        })
        .click()
      expect((await historyDeletePromise).ok()).toBe(true)
      await expect(
        page.getByRole("link", { name: featuredNovel.title })
      ).toHaveCount(0)
    } finally {
      page.off("response", onSyncResponse)
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
      await cleanupMemberReadingData({
        baseURL: testInfo.project.use.baseURL,
        email: account.email,
        password: account.password,
        novelId: featuredNovel.id,
        bookmarkIds: createdBookmarkIds,
      }).catch(() => {})
    }

    runtime.assertClean()
  })
})
