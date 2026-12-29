import { expect, request, test, type Page } from "@playwright/test"

import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  resolveBaseOrigin,
  waitForHydratedReader,
} from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  dismissToasts,
  trackRuntimeErrors,
  waitForOverlaysSettled,
} from "./helpers/runtime"

function accountEmail(role: "a" | "b", projectName: string): string {
  return `e2e-p706-${role}-${projectName}@example.test`
}

async function signInOrRegister(
  page: Page,
  origin: string,
  email: string
): Promise<void> {
  const payload = {
    headers: { Origin: origin },
    data: {
      email,
      password: SEED_LOCAL_PASSWORD,
    },
  }
  let res = await page.request.post("/api/v1/auth/sign-in", payload)
  if (res.status() === 401) {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
      new URL(origin).hostname
    )
    const signUp = await page.request.post("/api/v1/auth/sign-up", payload)
    expect(signUp.ok()).toBe(true)
    res = await page.request.post("/api/v1/auth/sign-in", payload)
  }
  expect(res.ok()).toBe(true)
}

async function signOutPage(page: Page, origin: string): Promise<void> {
  await page.goto("about:blank")
  await page.request.post("/api/v1/auth/sign-out", {
    headers: { Origin: origin },
  })
}

async function cleanupPrivateTranslationData(options: {
  baseURL: string | undefined
  email: string
  novelId: string
  chapterIds: readonly string[]
}): Promise<void> {
  const { baseURL, origin } = resolveBaseOrigin(options.baseURL)
  const api = await request.newContext({ baseURL })
  try {
    const signInRes = await api.post("/api/v1/auth/sign-in", {
      headers: { Origin: origin },
      data: {
        email: options.email,
        password: SEED_LOCAL_PASSWORD,
      },
    })
    if (!signInRes.ok()) return

    for (const chapterId of options.chapterIds) {
      await api.delete(
        `/api/v1/me/private-translations/${encodeURIComponent(chapterId)}`,
        { headers: { Origin: origin } }
      )
    }

    await api.delete(
      `/api/v1/me/translation-profiles/${encodeURIComponent(options.novelId)}`,
      { headers: { Origin: origin } }
    )

    await api.post("/api/v1/auth/sign-out", {
      headers: { Origin: origin },
    })
  } finally {
    await api.dispose()
  }
}

test.describe.serial("Private AI translation profile & reader switcher (P7-06)", () => {
  const { featuredNovel } = CATALOG_E2E_DATA
  const chapter1Url = `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`

  test("sets terms/context, translates privately with AI_MOCK=1, switches variants, isolates from other users/guests/SSR/localStorage, and manages on /me/ho-so-dich", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000)

    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const emailA = accountEmail("a", testInfo.project.name)
    const emailB = accountEmail("b", testInfo.project.name)

    await cleanupPrivateTranslationData({
      baseURL: testInfo.project.use.baseURL,
      email: emailA,
      novelId: featuredNovel.id,
      chapterIds: [featuredNovel.firstChapter.id],
    })

    const runtime = await trackRuntimeErrors(page)

    try {
      await signInOrRegister(page, origin, emailA)

      await page.goto(chapter1Url)
      const reader = await waitForHydratedReader(page)

      // Default view is shared translation.
      await expect(
        reader.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)

      // Open dynamically loaded profile dialog.
      const profileBtn = reader.getByRole("button", {
        name: "Thuật ngữ và ngữ cảnh của tôi",
      })
      await expect(profileBtn).toBeVisible()
      await profileBtn.click()

      const dialog = page.getByRole("dialog", {
        name: "Thuật ngữ và ngữ cảnh của tôi",
      })
      await waitForOverlaysSettled(page, dialog)

      // Quota & estimated chapter chars are shown BEFORE clicking translate.
      await expect(dialog.getByText("Hạn mức dịch hôm nay")).toBeVisible()
      await expect(dialog.getByText(/Ký tự còn lại:/)).toBeVisible()
      await expect(dialog.getByText(/Ước tính chương này dùng khoảng/)).toBeVisible()
      await expect(dialog.getByText(/Làm mới hạn mức lúc/)).toBeVisible()

      // Fill context and verify live character counter updates.
      const contextInput = dialog.getByLabel(/Ngữ cảnh dịch/)
      const contextText = "Xưng hô trang trọng, dùng từ cổ."
      await contextInput.fill(contextText)
      await expect(
        dialog.getByText(`${contextText.length} / 2.000 ký tự`)
      ).toBeVisible()

      // Add custom term that matches "The keeper logged the weather for day 1."
      await dialog.getByRole("button", { name: "Thêm thuật ngữ" }).click()
      // Dòng mới còn trống chưa báo lỗi; rời ô gốc sang ô dịch khi còn trống thì mới báo.
      const termSource = dialog.getByLabel("Từ gốc")
      const termTarget = dialog.getByLabel("Bản dịch riêng")
      await expect(termSource).toHaveAttribute("aria-invalid", "false")
      await expect(termTarget).toHaveAttribute("aria-invalid", "false")
      await termSource.focus()
      await termTarget.focus()
      await expect(termSource).toHaveAttribute("aria-invalid", "true")
      await expect(termTarget).toHaveAttribute("aria-invalid", "false")
      // Bấm Lưu báo mọi ô còn thiếu và không gửi đi.
      await dialog.getByRole("button", { name: "Lưu hồ sơ" }).click()
      await expect(termTarget).toHaveAttribute("aria-invalid", "true")
      await expect(dialog.getByRole("button", { name: "Xóa hồ sơ" })).toHaveCount(0)
      await dialog.getByLabel("Từ gốc").fill("keeper")
      await dialog.getByLabel("Bản dịch riêng").fill("Thủ Đăng Nhân")

      // Save profile first, then translate from reader button.
      await dialog.getByRole("button", { name: "Lưu hồ sơ" }).click()
      await expect(dialog.getByRole("button", { name: "Xóa hồ sơ" })).toBeVisible()

      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await waitForOverlaysSettled(page)

      // Translate privately using real API (AI_MOCK=1).
      const translatePrivateBtn = reader.getByRole("button", {
        name: "Dịch bản của tôi",
      })
      await expect(translatePrivateBtn).toBeVisible()
      await translatePrivateBtn.click()

      // Wait for private translation to complete with custom term.
      const translatedP0 = reader.locator(
        '[data-paragraph-index="0"][data-reader-part="translation"]'
      )
      await expect(translatedP0).toContainText("Thủ Đăng Nhân", {
        timeout: 20_000,
      })

      // Active badge reflects "Bản của tôi" and feedback button is hidden in private view.
      await expect(
        reader.locator('[data-active-variant="private"]')
      ).toContainText("Bản của tôi")
      await expect(
        reader.getByRole("button", { name: "Báo lỗi đoạn dịch" })
      ).toHaveCount(0)

      // Switch between Bản gốc, Bản dịch chung, and Bản của tôi.
      const switcher = reader.getByRole("group", { name: "Chọn bản hiển thị" })
      await switcher.getByRole("button", { name: "Bản gốc" }).click()
      await expect(
        switcher.getByRole("button", { name: "Bản gốc" })
      ).toHaveAttribute("aria-pressed", "true")
      await expect(
        reader.locator('[data-paragraph-index="0"][data-reader-part="original"]')
      ).toBeVisible()

      await switcher.getByRole("button", { name: "Bản dịch chung" }).click()
      await expect(
        switcher.getByRole("button", { name: "Bản dịch chung" })
      ).toHaveAttribute("aria-pressed", "true")
      await expect(translatedP0).toContainText(
        featuredNovel.firstChapter.translatedParagraph0
      )
      await expect(translatedP0).not.toContainText("Thủ Đăng Nhân")

      await switcher.getByRole("button", { name: "Bản của tôi" }).click()
      await expect(
        switcher.getByRole("button", { name: "Bản của tôi" })
      ).toHaveAttribute("aria-pressed", "true")
      await expect(translatedP0).toContainText("Thủ Đăng Nhân")

      // Verify private translation never leaks to localStorage or SSR HTML.
      const leakedInLocalStorage = await page.evaluate(() => {
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i)
          if (!key) continue
          const val = window.localStorage.getItem(key) ?? ""
          if (val.includes("Thủ Đăng Nhân")) return true
        }
        return false
      })
      expect(leakedInLocalStorage).toBe(false)

      // Tải lại giữa chương: trình duyệt khôi phục vị trí cuộn, lựa chọn "Bản của tôi" vẫn giữ.
      await page.evaluate(() => window.scrollTo(0, 300))
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(24)
      await page.reload()
      await waitForHydratedReader(page)
      await expect(reader.locator('[data-active-variant="private"]')).toBeVisible()
      await expect(translatedP0).toContainText("Thủ Đăng Nhân")

      // Chọn lại bản dịch chung thì lần tải sau cũng nhớ.
      await switcher.getByRole("button", { name: "Bản dịch chung" }).click()
      await page.reload()
      await waitForHydratedReader(page)
      await expect(
        switcher.getByRole("button", { name: "Bản của tôi" })
      ).toHaveAttribute("aria-pressed", "false")
      await switcher.getByRole("button", { name: "Bản của tôi" }).click()
      await expect(translatedP0).toContainText("Thủ Đăng Nhân")

      const ssrRes = await page.request.get(chapter1Url)
      expect(ssrRes.ok()).toBe(true)
      const ssrHtml = await ssrRes.text()
      expect(ssrHtml).not.toContain("Thủ Đăng Nhân")

      // Accessibility & overflow checks on reader (desktop / current viewport).
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // Edit profile term -> private translation becomes stale without auto-retranslating.
      await profileBtn.click()
      await waitForOverlaysSettled(page, dialog)
      await dialog.getByLabel("Bản dịch riêng").fill("Người Canh Đăng")
      await dialog.getByRole("button", { name: "Lưu hồ sơ" }).click()
      await dismissToasts(page)
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await waitForOverlaysSettled(page)

      await expect(reader.getByText("Bản của tôi đã cũ")).toBeVisible()
      await expect(translatedP0).toContainText("Thủ Đăng Nhân")

      // Retranslate private requires confirmation mentioning estimated character count.
      await reader
        .getByRole("button", { name: "Dịch lại bản của tôi" })
        .click()
      const confirmRetranslate = page.getByRole("alertdialog", {
        name: "Dịch lại bản của tôi?",
      })
      await waitForOverlaysSettled(page, confirmRetranslate)
      await expect(confirmRetranslate).toContainText(/ước tính .* ký tự/)
      await confirmRetranslate
        .getByRole("button", { name: "Xác nhận dịch lại" })
        .click()
      await expect(translatedP0).toContainText("Người Canh Đăng", {
        timeout: 20_000,
      })

      // Manage profiles on /me/ho-so-dich.
      await page.goto("/me/ho-so-dich")
      await expect(
        page.getByRole("heading", { level: 1, name: "Hồ sơ dịch AI của tôi" })
      ).toBeVisible()
      await expect(page.getByText(featuredNovel.title)).toBeVisible()
      await expect(page.getByText("1 thuật ngữ")).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // 375px mobile viewport check on /me/ho-so-dich (fresh load at 375px).
      if (testInfo.project.name === "chromium") {
        await page.setViewportSize({ width: 375, height: 812 })
        await page.reload()
        await expect(
          page.getByRole("heading", { level: 1, name: "Hồ sơ dịch AI của tôi" })
        ).toBeVisible()
        await assertNoHorizontalOverflow(page)
        await assertAccessible(page)
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      // Edit from /me/ho-so-dich via dynamically loaded dialog.
      await page.getByRole("button", { name: "Chỉnh sửa" }).click()
      const meDialog = page.getByRole("dialog", {
        name: "Thuật ngữ và ngữ cảnh của tôi",
      })
      await waitForOverlaysSettled(page, meDialog)
      await meDialog
        .getByLabel(/Ngữ cảnh dịch/)
        .fill("Văn phong ngắn gọn, rõ ràng.")
      await meDialog.getByRole("button", { name: "Lưu hồ sơ" }).click()
      await dismissToasts(page)
      await page.keyboard.press("Escape")
      await expect(meDialog).toBeHidden()
      await expect(page.getByText("Văn phong ngắn gọn, rõ ràng.")).toBeVisible()

      // Isolation: Account B sees only shared translation.
      await signOutPage(page, origin)
      await signInOrRegister(page, origin, emailB)
      await page.goto(chapter1Url)
      const readerB = await waitForHydratedReader(page)
      await expect(
        readerB.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)
      await expect(
        readerB.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).not.toContainText("Người Canh Đăng")
      await expect(
        readerB.getByRole("button", { name: "Bản của tôi" })
      ).toHaveCount(0)

      // Isolation: Guest sees only shared translation and no profile button (+ 375px reader check on chromium).
      await signOutPage(page, origin)
      if (testInfo.project.name === "chromium") {
        await page.setViewportSize({ width: 375, height: 812 })
      }
      await page.goto(chapter1Url)
      const readerGuest = await waitForHydratedReader(page)
      await expect(
        readerGuest.locator(
          '[data-paragraph-index="0"][data-reader-part="translation"]'
        )
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)
      await expect(
        readerGuest.getByRole("button", {
          name: "Thuật ngữ và ngữ cảnh của tôi",
        })
      ).toHaveCount(0)
      if (testInfo.project.name === "chromium") {
        await assertNoHorizontalOverflow(page)
        await assertAccessible(page)
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      // Delete profile from /me/ho-so-dich as Account A and confirm EmptyState.
      await signInOrRegister(page, origin, emailA)
      await page.goto("/me/ho-so-dich")
      await page.getByRole("button", { name: "Xóa hồ sơ" }).click()
      const confirmDelete = page.getByRole("alertdialog", {
        name: "Xóa hồ sơ dịch cho truyện này?",
      })
      await waitForOverlaysSettled(page, confirmDelete)
      await confirmDelete.getByRole("button", { name: "Xóa hồ sơ" }).click()
      await expect(
        page.getByText("Bạn chưa tạo hồ sơ dịch AI nào")
      ).toBeVisible()

      await signOutPage(page, origin)
      runtime.assertClean()
    } finally {
      await cleanupPrivateTranslationData({
        baseURL: testInfo.project.use.baseURL,
        email: emailA,
        novelId: featuredNovel.id,
        chapterIds: [featuredNovel.firstChapter.id],
      })
    }
  })

  test("handles 409 version conflict keeping draft, quota exhausted lock, and feature disabled notice", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)

    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const emailA = accountEmail("a", testInfo.project.name)

    await cleanupPrivateTranslationData({
      baseURL: testInfo.project.use.baseURL,
      email: emailA,
      novelId: featuredNovel.id,
      chapterIds: [featuredNovel.firstChapter.id],
    })

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 409],
    })

    try {
      await signInOrRegister(page, origin, emailA)

      // 1) Stub 409 on first PUT, allow subsequent PUT through to real API.
      let conflictInjected = false
      await page.route(
        `**/api/v1/me/translation-profiles/${featuredNovel.id}`,
        async (route) => {
          if (route.request().method() === "PUT" && !conflictInjected) {
            conflictInjected = true
            await route.fulfill({
              status: 409,
              contentType: "application/problem+json",
              body: JSON.stringify({
                type: "/errors/conflict",
                title: "Dữ liệu bị trùng hoặc đã thay đổi.",
                status: 409,
                code: "VALIDATION_FAILED",
                detail: "Hồ sơ đã thay đổi, hãy tải lại",
                requestId: "req-e2e-409",
              }),
            })
            return
          }
          await route.continue()
        }
      )

      await page.goto(chapter1Url)
      const reader = await waitForHydratedReader(page)
      await reader
        .getByRole("button", { name: "Thuật ngữ và ngữ cảnh của tôi" })
        .click()

      const dialog = page.getByRole("dialog", {
        name: "Thuật ngữ và ngữ cảnh của tôi",
      })
      await waitForOverlaysSettled(page, dialog)

      const unsavedContext = "Nội dung chưa lưu cần giữ nguyên khi gặp 409."
      await dialog.getByLabel(/Ngữ cảnh dịch/).fill(unsavedContext)
      await dialog.getByRole("button", { name: "Lưu hồ sơ" }).click()

      // 409 banner appears and unsaved context is preserved.
      const conflictBanner = dialog
        .getByRole("status")
        .filter({ hasText: "Hồ sơ đã được cập nhật ở nơi khác" })
      await expect(conflictBanner).toBeVisible()
      await expect(dialog.getByLabel(/Ngữ cảnh dịch/)).toHaveValue(
        unsavedContext
      )
      await expect(
        dialog.getByRole("button", { name: "Tải bản mới nhất" })
      ).toBeVisible()

      // Overwrite succeeds against real API.
      await dialog
        .getByRole("button", { name: "Ghi đè bản đã lưu ở nơi khác" })
        .click()
      await expect(conflictBanner).toBeHidden()
      await expect(dialog.getByLabel(/Ngữ cảnh dịch/)).toHaveValue(
        unsavedContext
      )

      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await page.unroute(
        `**/api/v1/me/translation-profiles/${featuredNovel.id}`
      )

      // 2) Quota exhausted locks translate button and shows Vietnam reset time.
      await page.route("**/api/v1/me/translation-quota", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            charsUsed: 300_000,
            charsLimit: 300_000,
            privateChaptersUsed: 20,
            privateChaptersLimit: 20,
            privateTranslationEnabled: true,
            resetsAt: "2026-12-26T00:00:00+07:00",
          }),
        })
      })

      await reader
        .getByRole("button", { name: "Thuật ngữ và ngữ cảnh của tôi" })
        .click()
      await waitForOverlaysSettled(page, dialog)
      await expect(
        dialog.getByText(/Hạn mức dịch hôm nay không đủ.*00:00/)
      ).toBeVisible()
      await expect(
        dialog.getByRole("button", { name: "Dịch bản của tôi" })
      ).toBeDisabled()
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await page.unroute("**/api/v1/me/translation-quota")

      // 3) Feature disabled hides private translate controls while shared translation stays intact.
      await page.route("**/api/v1/me/translation-quota", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            charsUsed: 0,
            charsLimit: 300_000,
            privateChaptersUsed: 0,
            privateChaptersLimit: 20,
            privateTranslationEnabled: false,
            resetsAt: "2026-12-26T00:00:00+07:00",
          }),
        })
      })
      await page.route(
        `**/api/v1/me/private-translations/${featuredNovel.firstChapter.id}`,
        async (route) => {
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/forbidden",
              title: "Bạn không có quyền thực hiện thao tác này.",
              status: 403,
              code: "FORBIDDEN",
              detail: "Tính năng dịch riêng đã tắt",
              requestId: "req-e2e-disabled",
            }),
          })
        }
      )

      await page.reload()
      const readerDisabled = await waitForHydratedReader(page)
      // Shared translation still works as usual.
      await expect(
        readerDisabled.locator(
          '[data-paragraph-index="0"][data-reader-part="translation"]'
        )
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)

      await readerDisabled
        .getByRole("button", { name: "Thuật ngữ và ngữ cảnh của tôi" })
        .click()
      await waitForOverlaysSettled(page, dialog)
      await expect(
        dialog.getByText("Tính năng dịch riêng đang tạm tắt")
      ).toBeVisible()
      await expect(
        dialog.getByRole("button", { name: /Dịch bản của tôi/ })
      ).toHaveCount(0)

      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()

      await signOutPage(page, origin)
      runtime.assertClean()
    } finally {
      await cleanupPrivateTranslationData({
        baseURL: testInfo.project.use.baseURL,
        email: emailA,
        novelId: featuredNovel.id,
        chapterIds: [featuredNovel.firstChapter.id],
      })
    }
  })

  test("saving glossary changes over an unfinished private translation asks for a full retranslation", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)

    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const email = accountEmail("a", testInfo.project.name)
    const cleanup = () =>
      cleanupPrivateTranslationData({
        baseURL: testInfo.project.use.baseURL,
        email,
        novelId: featuredNovel.id,
        chapterIds: [featuredNovel.firstChapter.id],
      })
    await cleanup()

    try {
      await signInOrRegister(page, origin, email)
      const saved = await page.request.put(
        `/api/v1/me/translation-profiles/${featuredNovel.id}`,
        {
          headers: { Origin: origin },
          data: { version: 0, context: "", enabled: true, useSharedGlossary: true, terms: [] },
        }
      )
      expect(saved.ok()).toBe(true)

      // An unfinished private translation whose lease has expired can be resumed for free.
      const translationId = "7f0c1d52-6c1e-4b7a-9d57-0d4f3f0a7061"
      const postBodies: unknown[] = []
      await page.route(
        `**/api/v1/me/private-translations/${featuredNovel.firstChapter.id}`,
        async (route) => {
          if (route.request().method() === "POST") {
            postBodies.push(route.request().postDataJSON())
            await route.fulfill({
              status: 200,
              contentType: "application/x-ndjson",
              body:
                [
                  { type: "meta", translationId, status: "started", totalParagraphs: 1, nextIndex: 0, stale: false },
                  { type: "paragraph", index: 0, text: "Bản dịch mới theo thuật ngữ mới." },
                  { type: "done", translationId },
                ]
                  .map((event) => JSON.stringify(event))
                  .join("\n") + "\n",
            })
            return
          }
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              id: translationId,
              status: "processing",
              title: null,
              paragraphs: { "0": "Bản dịch dở theo thuật ngữ cũ." },
              totalParagraphs: 3,
              isStale: false,
              isSourceOutdated: false,
              leaseActive: false,
              retryAfter: null,
              expiresAt: "2099-01-01T00:00:00+00:00",
            }),
          })
        }
      )

      await page.goto(chapter1Url)
      const reader = await waitForHydratedReader(page)
      await expect(
        reader.getByRole("button", { name: "Dịch tiếp bản của tôi" })
      ).toBeVisible()

      await reader
        .getByRole("button", { name: "Thuật ngữ và ngữ cảnh của tôi" })
        .click()
      const dialog = page.getByRole("dialog", {
        name: "Thuật ngữ và ngữ cảnh của tôi",
      })
      await waitForOverlaysSettled(page, dialog)
      await expect(dialog.getByText(/sẽ không trừ thêm hạn mức/)).toBeVisible()

      // Editing the profile means the chapter must be translated again, at full cost.
      await dialog.getByLabel(/Ngữ cảnh dịch/).fill("Giọng văn cổ.")
      await expect(dialog.getByText(/sẽ không trừ thêm hạn mức/)).toBeHidden()
      await expect(dialog.getByText(/Ước tính chương này dùng khoảng/)).toBeVisible()
      await dialog.getByRole("button", { name: "Lưu & Dịch bản của tôi" }).click()

      const confirm = page.getByRole("alertdialog", {
        name: "Dịch lại bản của tôi?",
      })
      await expect(confirm).toBeVisible()
      expect(postBodies).toHaveLength(0)
      await confirm.getByRole("button", { name: "Xác nhận dịch lại" }).click()

      await expect(
        reader.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText("Bản dịch mới theo thuật ngữ mới.")
      expect(postBodies).toEqual([{ translationId, force: true }])

      await signOutPage(page, origin)
    } finally {
      await cleanup()
    }
  })
})
