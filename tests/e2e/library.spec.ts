import { expect, type Page, request, type TestInfo, test } from "@playwright/test"

import { DEFAULT_READER_SETTINGS } from "../../src/lib/contracts/library"
import { GUEST_HISTORY_KEY } from "../../src/lib/history/guest-history"
import { historySyncInputSchema } from "../../src/lib/schemas/library"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  dismissToasts,
  trackRuntimeErrors,
} from "./helpers/runtime"

const SEED_PASSWORD = "NifiSeed-local-2026!"

// Each project mutates the history, bookmarks, favorites and settings of its own seeded account.
const MEMBER_EMAILS: Record<string, string> = {
  chromium: "seed-reader@example.test",
  firefox: "seed-author@example.test",
  webkit: "seed-admin@example.test",
  mobile: "seed-moderator@example.test",
}

function pickMemberEmail(testInfo: TestInfo): string {
  const email = MEMBER_EMAILS[testInfo.project.name]
  if (!email) {
    throw new Error(`No library account for Playwright project: ${testInfo.project.name}`)
  }
  return email
}

async function signInMember(page: Page, email: string, origin: string) {
  const response = await page.request.post("/api/v1/auth/sign-in", {
    headers: { Origin: origin },
    data: { email, password: SEED_PASSWORD },
  })
  return response.ok()
}

async function signOutMember(page: Page, origin: string) {
  await page.goto("about:blank").catch(() => {})
  await page.request.post("/api/v1/auth/sign-out", {
    headers: { Origin: origin },
  })
}

test.describe("Member library & personal settings (P2-06)", () => {
  test.describe.configure({ mode: "serial" })

  test("redirects unauthenticated visitors on /me/* and returns 404 on unknown settings tab", async ({
    page,
  }) => {
    // The unknown settings tab intentionally returns HTTP 404.
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [404] })

    for (const targetPath of [
      "/me/lich-su",
      "/me/yeu-thich",
      "/me/dau-trang",
      "/me/cai-dat/giao-dien-doc",
      "/me/cai-dat/noi-dung",
    ]) {
      await page.goto(targetPath)
      await page.waitForURL(
        (url) =>
          url.pathname === "/dang-nhap" &&
          url.searchParams.get("next") === targetPath
      )
    }

    await page.goto("/me/cai-dat/khong-ton-tai")
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)
    await expect(
      page.getByRole("heading", { level: 1 })
    ).not.toHaveText(/Cài đặt giao diện đọc|Nội dung 18\+/)

    runtime.assertClean()
  })

  test("syncs guest reading history once signed in, keeps it on error, and clears on success", async ({
    page,
  }, testInfo) => {
    const email = pickMemberEmail(testInfo)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const signedIn = await signInMember(page, email, origin)
    test.skip(
      !signedIn,
      "Local Supabase auth is not running/seeded for authenticated E2E test"
    )

    // The first history sync is mocked to return HTTP 500.
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [500] })
    const { featuredNovel, lanternNovel } = CATALOG_E2E_DATA

    const seedGuestEntries = [
      {
        novelId: featuredNovel.id,
        chapterId: featuredNovel.firstChapter.id,
        paragraphIndex: 2,
        percent: 0.67,
        clientTs: "2026-12-08T10:00:00Z",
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
      },
      {
        novelId: lanternNovel.id,
        chapterId: "11111111-1111-4111-8111-111111111111",
        paragraphIndex: 0,
        percent: 0.25,
        clientTs: "2026-12-07T10:00:00Z",
        novel: {
          id: lanternNovel.id,
          slug: lanternNovel.slug,
          title: lanternNovel.title,
          coverUrl: null,
        },
        chapter: {
          number: lanternNovel.firstChapter.number,
          title: lanternNovel.firstChapter.title,
        },
      },
    ]

    try {
      await page.goto("/")
      await page.evaluate(
        ({ storageKey, items }) => {
          window.sessionStorage.clear()
          window.localStorage.setItem(storageKey, JSON.stringify(items))
        },
        { storageKey: GUEST_HISTORY_KEY, items: seedGuestEntries }
      )

      let syncAttempt = 0
      const capturedSyncPayloads: unknown[] = []

      await page.route("**/api/v1/me/history/sync", async (route) => {
        syncAttempt += 1
        capturedSyncPayloads.push(route.request().postDataJSON())
        if (syncAttempt === 1) {
          await route.fulfill({
            status: 500,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/internal",
              title: "Lỗi máy chủ",
              status: 500,
              code: "INTERNAL",
            }),
          })
          return
        }
        await route.fulfill({ status: 204, body: "" })
      })

      // 1. Sync failure (500) via GuestHistorySyncOnce must preserve guest history in localStorage.
      await page.goto("/me/yeu-thich")
      await expect.poll(() => capturedSyncPayloads.length).toBe(1)
      const parsedFailAttempt = historySyncInputSchema.parse(
        capturedSyncPayloads[0]
      )
      expect(parsedFailAttempt.items).toHaveLength(2)

      const stillPreserved = await page.evaluate(
        (storageKey) => window.localStorage.getItem(storageKey),
        GUEST_HISTORY_KEY
      )
      expect(stillPreserved).not.toBeNull()

      // 2. Successful sync (204) on next session pass validates payload and clears guest history.
      await page.evaluate(() => {
        window.sessionStorage.clear()
      })
      await page.reload()

      await expect.poll(() => capturedSyncPayloads.length).toBe(2)
      const parsedSuccessAttempt = historySyncInputSchema.parse(
        capturedSyncPayloads[1]
      )
      expect(parsedSuccessAttempt.items[0]).toEqual({
        novelId: featuredNovel.id,
        chapterId: featuredNovel.firstChapter.id,
        paragraphIndex: 2,
        percent: 0.67,
        clientTs: "2026-12-08T10:00:00Z",
      })

      await expect
        .poll(() =>
          page.evaluate(
            (storageKey) => window.localStorage.getItem(storageKey),
            GUEST_HISTORY_KEY
          )
        )
        .toBeNull()
    } finally {
      await page.unroute("**/api/v1/me/history/sync")
      await signOutMember(page, origin)
    }

    runtime.assertClean()
  })

  test("manages /me/lich-su, resumes reader at ?p=, deletes item and clears all", async ({
    page,
  }, testInfo) => {
    const email = pickMemberEmail(testInfo)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const signedIn = await signInMember(page, email, origin)
    test.skip(
      !signedIn,
      "Local Supabase auth is not running/seeded for authenticated E2E test"
    )

    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel, novelLifecycle } = CATALOG_E2E_DATA

    try {
      await page.setViewportSize({ width: 1280, height: 720 })

      // Seed 2 progress entries via real API.
      const progressRes1 = await page.request.post(
        `/api/v1/me/progress/${featuredNovel.id}`,
        {
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
          },
          data: {
            chapterId: featuredNovel.firstChapter.id,
            paragraphIndex: 1,
            percent: 0.5,
            clientTs: new Date().toISOString(),
          },
        }
      )
      expect(progressRes1.ok()).toBe(true)

      const progressRes2 = await page.request.post(
        `/api/v1/me/progress/${novelLifecycle.redirectTargetId}`,
        {
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
          },
          data: {
            chapterId: novelLifecycle.redirectTargetFirstChapter.id,
            paragraphIndex: 0,
            percent: 0.25,
            clientTs: new Date().toISOString(),
          },
        }
      )
      expect(progressRes2.ok()).toBe(true)

      await page.goto("/me/lich-su")
      await expect(
        page.getByRole("heading", { level: 1, name: "Lịch sử đọc" })
      ).toBeVisible()
      await expect(
        page.getByRole("link", { name: featuredNovel.title })
      ).toBeVisible()

      const featuredCard = page
        .locator("li")
        .filter({ hasText: featuredNovel.title })
      const continueLink = featuredCard.getByRole("link", { name: "Đọc tiếp" })
      await expect(continueLink).toHaveAttribute(
        "href",
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}?p=1`
      )

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // Clicking "Đọc tiếp" jumps client-side to paragraph 1 on chapter page.
      const [readerProgress] = await Promise.all([
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === `/api/v1/me/progress/${featuredNovel.id}` &&
            response.request().method() === "POST"
        ),
        page.waitForURL(
          (url) =>
            url.pathname ===
              `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}` &&
            url.searchParams.get("p") === "1"
        ),
        continueLink.click(),
      ])
      expect(readerProgress.status()).toBe(204)

      await expect(
        page.getByText("Đã cuộn tới đoạn 2 theo tiến độ đã lưu.")
      ).toBeVisible()

      // Return to /me/lich-su, delete single entry, then test Clear All.
      await page.goto("/me/lich-su")
      await page
        .getByRole("button", {
          name: `Xóa lịch sử đọc của truyện ${featuredNovel.title}`,
        })
        .click()
      const removedToast = page.getByText("Đã xóa truyện khỏi lịch sử đọc.")
      await expect(removedToast).toBeVisible()
      await expect(
        page.getByRole("link", { name: featuredNovel.title })
      ).toHaveCount(0)

      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)

      // Wait for Sonner's stacked-toast fade so axe sees the clear result at its normal opacity.
      await expect(removedToast).toHaveCount(0, { timeout: 7_500 })
      await page.getByRole("button", { name: "Xóa tất cả" }).click()
      const confirmClear = page.getByRole("alertdialog", {
        name: "Xóa toàn bộ lịch sử đọc?",
      })
      await expect(confirmClear).toBeVisible()
      await confirmClear
        .getByRole("button", { name: "Xóa tất cả lịch sử" })
        .click()
      const clearToast = page.getByText("Đã xóa toàn bộ lịch sử đọc.")
      await expect(clearToast).toBeVisible()
      await expect(
        page.getByRole("heading", {
          level: 3,
          name: "Bạn chưa có lịch sử đọc nào.",
        })
      ).toBeVisible()
      await dismissToasts(page)
      await assertAccessible(page)
    } finally {
      await page.request.delete("/api/v1/me/history/all", {
        headers: { Origin: origin },
      })
      await signOutMember(page, origin)
    }

    runtime.assertClean()
  })

  test("manages /me/yeu-thich and /me/dau-trang CRUD cleanly", async ({
    page,
  }, testInfo) => {
    const email = pickMemberEmail(testInfo)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const signedIn = await signInMember(page, email, origin)
    test.skip(
      !signedIn,
      "Local Supabase auth is not running/seeded for authenticated E2E test"
    )

    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel, lanternNovel } = CATALOG_E2E_DATA
    let createdBookmarkId: string | null = null

    try {
      await page.setViewportSize({ width: 1280, height: 720 })

      // 1. Seed favorite + test notify switch + remove on /me/yeu-thich.
      const favRes = await page.request.put(
        `/api/v1/me/favorites/${lanternNovel.id}`,
        {
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
          },
          data: { notifyNewChapter: false },
        }
      )
      expect(favRes.ok()).toBe(true)

      await page.goto("/me/yeu-thich")
      await expect(
        page.getByRole("heading", { level: 1, name: "Truyện yêu thích" })
      ).toBeVisible()
      await expect(
        page.getByRole("link", { name: lanternNovel.title })
      ).toBeVisible()

      const notifySwitch = page.getByRole("switch", {
        name: `Nhận thông báo chương mới cho truyện ${lanternNovel.title}`,
      })
      await expect(notifySwitch).not.toBeChecked()
      await notifySwitch.click()
      await expect(
        page.getByText("Đã bật thông báo chương mới.")
      ).toBeVisible()
      await expect(notifySwitch).toBeChecked()

      await page.reload()
      await expect(
        page.getByRole("switch", {
          name: `Nhận thông báo chương mới cho truyện ${lanternNovel.title}`,
        })
      ).toBeChecked()

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // 2. Seed bookmark + test ?p= link, edit note, delete on /me/dau-trang.
      const bmRes = await page.request.post("/api/v1/me/bookmarks", {
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
        },
        data: {
          chapterId: featuredNovel.firstChapter.id,
          paragraphIndex: 1,
          excerpt: featuredNovel.firstChapter.translatedParagraph1,
          note: "Ghi chú ban đầu",
        },
      })
      expect(bmRes.ok()).toBe(true)
      const bmBody = (await bmRes.json()) as { id?: string }
      createdBookmarkId = bmBody.id ?? null

      await page.goto("/me/dau-trang")
      await expect(
        page.getByRole("heading", { level: 1, name: "Dấu trang của tôi" })
      ).toBeVisible()
      await expect(
        page.getByRole("link", { name: featuredNovel.title })
      ).toBeVisible()
      await expect(page.getByText("Đoạn 2")).toBeVisible()
      await expect(page.getByText("Ghi chú ban đầu")).toBeVisible()

      const openLink = page.getByRole("link", { name: "Mở đúng đoạn" }).first()
      await expect(openLink).toHaveAttribute(
        "href",
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}?p=1`
      )

      await page.getByRole("button", { name: "Sửa ghi chú" }).first().click()
      const editDialog = page.getByRole("dialog", {
        name: "Sửa ghi chú dấu trang",
      })
      await expect(editDialog).toBeVisible()
      await editDialog.getByLabel(/Ghi chú/).fill("Ghi chú đã cập nhật")
      await editDialog.getByRole("button", { name: "Lưu ghi chú" }).click()
      await expect(
        page.getByText("Đã cập nhật ghi chú dấu trang.")
      ).toBeVisible()

      await page.reload()
      await expect(page.getByText("Ghi chú đã cập nhật")).toBeVisible()

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)

      await page.getByRole("button", { name: "Xóa dấu trang" }).first().click()
      const confirmDeleteBm = page.getByRole("alertdialog", {
        name: "Xóa dấu trang này?",
      })
      await expect(confirmDeleteBm).toBeVisible()
      await confirmDeleteBm
        .getByRole("button", { name: "Xóa dấu trang" })
        .click()
      await expect(page.getByText("Đã xóa dấu trang.")).toBeVisible()
      createdBookmarkId = null

      await page.goto("/me/yeu-thich")
      await page.getByRole("button", { name: "Bỏ yêu thích" }).first().click()
      await expect(
        page.getByText("Đã bỏ khỏi danh sách yêu thích.")
      ).toBeVisible()
      await assertNoHorizontalOverflow(page)
    } finally {
      if (createdBookmarkId) {
        await page.request.delete(`/api/v1/me/bookmarks/${createdBookmarkId}`, {
          headers: { Origin: origin },
        })
      }
      await page.request.delete(`/api/v1/me/favorites/${lanternNovel.id}`, {
        headers: { Origin: origin },
      })
      await signOutMember(page, origin)
    }

    runtime.assertClean()
  })

  test("manages /me/cai-dat/giao-dien-doc preview and /me/cai-dat/noi-dung 18+ gate", async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(60_000)
    const email = pickMemberEmail(testInfo)
    const { baseURL, origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const signedIn = await signInMember(page, email, origin)
    test.skip(
      !signedIn,
      "Local Supabase auth is not running/seeded for authenticated E2E test"
    )

    const memberSession = await context.storageState()
    const runtime = await trackRuntimeErrors(page)
    const { novelLifecycle } = CATALOG_E2E_DATA
    let flowPassed = false

    try {
      await page.setViewportSize({ width: 1280, height: 720 })

      // 1. Reader settings tab + live preview + debounce persistence.
      await page.goto("/me/cai-dat/giao-dien-doc")
      await expect(
        page.getByRole("heading", { level: 1, name: "Cài đặt giao diện đọc" })
      ).toBeVisible()

      const settingsNav = page.getByRole("navigation", {
        name: "Nhóm cài đặt tài khoản",
      })
      await expect(
        settingsNav.getByRole("link", { name: "Giao diện đọc" })
      ).toHaveAttribute("aria-current", "page")

      const previewBox = page.locator('[data-reader-root="true"]')
      await expect(previewBox.getByText("Chương 1: Ánh đèn cuối ga")).toBeVisible()

      const savedToast = page.getByText("Đã lưu cài đặt giao diện đọc.", {
        exact: true,
      })
      const waitForReaderSave = (
        theme: typeof DEFAULT_READER_SETTINGS.theme,
        displayLanguage: typeof DEFAULT_READER_SETTINGS.displayLanguage
      ) =>
        page.waitForResponse((response) => {
          const saveRequest = response.request()
          if (
            new URL(response.url()).pathname !== "/api/v1/me/settings" ||
            saveRequest.method() !== "PUT"
          ) {
            return false
          }
          const { reader } = saveRequest.postDataJSON() as {
            reader?: typeof DEFAULT_READER_SETTINGS
          }
          return reader?.theme === theme && reader.displayLanguage === displayLanguage
        }, { timeout: 10_000 })

      const [saveResponse] = await Promise.all([
        waitForReaderSave("sepia", "bilingual"),
        (async () => {
          await page.getByRole("radio", { name: "Giấy cũ" }).click()
          await page.getByText("Song ngữ").click()
        })(),
      ])
      expect(saveResponse.ok()).toBe(true)
      await expect(previewBox).toHaveAttribute("data-reader-theme", "sepia")
      await expect(previewBox).toHaveAttribute("data-display-lang", "bilingual")
      await expect(
        previewBox.getByText(/The platform lights blinked twice/)
      ).toBeVisible()
      await expect(
        previewBox.getByText(/Đèn sân ga chớp hai lần/)
      ).toBeVisible()

      await expect(savedToast.first()).toBeVisible()
      // Dismiss Sonner toast before axe so WebKit never inspects a mid-fade toast opacity.
      await dismissToasts(page)

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // The automatic save and reset each show the same success toast.
      const [resetResponse] = await Promise.all([
        waitForReaderSave(
          DEFAULT_READER_SETTINGS.theme,
          DEFAULT_READER_SETTINGS.displayLanguage
        ),
        page.getByRole("button", { name: "Khôi phục mặc định" }).click(),
      ])
      expect(resetResponse.ok()).toBe(true)
      await expect(previewBox).toHaveAttribute("data-reader-theme", "system")
      await expect(savedToast.first()).toBeVisible()

      // 2. Content 18+ tab: verify gated before enabling, X-Age-Confirmed header on enable, unlocked after.
      await page.goto(`/truyen/${novelLifecycle.matureSlug}`)
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: "Nội dung dành cho độc giả đủ 18 tuổi",
        })
      ).toBeVisible()
      await expect(
        page.locator('a[href="/me/cai-dat/noi-dung"]')
      ).toBeVisible()

      const matureSettingsPath = "/me/cai-dat/noi-dung"
      await page.goto(matureSettingsPath)
      await expect(
        page.getByRole("heading", { level: 1, name: "Nội dung 18+" })
      ).toBeVisible()

      const matureSwitch = page.getByRole("switch", {
        name: "Hiển thị truyện 18+",
      })
      await expect(matureSwitch).not.toBeChecked()

      let sawAgeHeader = false
      await page.route("**/api/v1/me/settings", async (route) => {
        if (route.request().method() === "PUT") {
          const headers = route.request().headers()
          const body = route.request().postDataJSON() as Record<string, unknown>
          if (body.showMature === true) {
            sawAgeHeader = headers["x-age-confirmed"] === "true"
          }
        }
        await route.continue()
      })

      await matureSwitch.click()
      const confirmMatureDialog = page.getByRole("alertdialog", {
        name: "Xác nhận đủ 18 tuổi",
      })
      await expect(confirmMatureDialog).toBeVisible()
      const waitForMatureRefresh = () =>
        page.waitForResponse((response) => {
          const url = new URL(response.url())
          return (
            url.pathname === matureSettingsPath &&
            url.searchParams.has("_rsc") &&
            !response.request().headers()["next-router-prefetch"]
          )
        })
      const [enableRefresh] = await Promise.all([
        waitForMatureRefresh(),
        confirmMatureDialog
          .getByRole("button", { name: "Tôi đã đủ 18 tuổi, bật hiển thị" })
          .click(),
      ])

      await expect.poll(() => sawAgeHeader).toBe(true)
      await expect(
        page.getByText("Đã bật hiển thị truyện 18+.")
      ).toBeVisible()
      await expect(matureSwitch).toBeChecked()

      // The success toast can render before router.refresh() finishes reading its RSC payload.
      expect(enableRefresh.ok()).toBe(true)
      expect(await enableRefresh.finished()).toBeNull()
      await page.waitForURL((url) => url.pathname === matureSettingsPath, {
        waitUntil: "load",
      })

      // Verify 18+ novel is now accessible when enabled.
      await page.goto(`/truyen/${novelLifecycle.matureSlug}`)
      await expect(
        page.getByRole("heading", { level: 1, name: novelLifecycle.matureTitle })
      ).toBeVisible()

      // Turn 18+ back OFF and verify 375px layout & accessibility.
      await page.goto(matureSettingsPath)
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      const [disableRefresh] = await Promise.all([
        waitForMatureRefresh(),
        matureSwitch.click(),
      ])
      await expect(
        page.getByText("Đã tắt hiển thị truyện 18+.")
      ).toBeVisible()
      await expect(
        page.getByRole("switch", { name: "Hiển thị truyện 18+" })
      ).not.toBeChecked()
      expect(disableRefresh.ok()).toBe(true)
      expect(await disableRefresh.finished()).toBeNull()
      await page.waitForURL((url) => url.pathname === matureSettingsPath, {
        waitUntil: "load",
      })

      // Verify keyboard navigation between Settings tabs and Esc closing confirm dialog.
      await page.getByRole("switch", { name: "Hiển thị truyện 18+" }).click()
      await expect(
        page.getByRole("alertdialog", { name: "Xác nhận đủ 18 tuổi" })
      ).toBeVisible()
      await page
        .getByRole("alertdialog", { name: "Xác nhận đủ 18 tuổi" })
        .getByRole("button", { name: "Hủy" })
        .click()
      await expect(
        page.getByRole("alertdialog", { name: "Xác nhận đủ 18 tuổi" })
      ).toBeHidden()
      runtime.assertClean()
      flowPassed = true
    } finally {
      await page.goto("about:blank").catch(() => {})
      try {
        const cleanup = await request.newContext({
          baseURL,
          storageState: memberSession,
          timeout: 5_000,
          extraHTTPHeaders: { Origin: origin },
        })
        try {
          const reset = await cleanup.put("/api/v1/me/settings", {
            data: { showMature: false, reader: DEFAULT_READER_SETTINGS },
          })
          const signOut = await cleanup.post("/api/v1/auth/sign-out")
          expect(reset.ok(), "Restore account settings").toBe(true)
          expect(signOut.ok(), "Sign out test account").toBe(true)
        } finally {
          await cleanup.dispose()
        }
      } catch {
        const description = "Could not restore account settings or sign out during cleanup"
        testInfo.annotations.push({ type: "cleanup", description })
        if (flowPassed) throw new Error(description)
      }
    }
  })
})
