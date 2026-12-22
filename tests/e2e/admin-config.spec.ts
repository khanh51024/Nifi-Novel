import {
  expect,
  test,
  type Cookie,
  type Page,
  type Route,
} from "@playwright/test"

import type { CommentPage } from "../../src/lib/contracts/community"
import {
  communityFixtureId,
  communityFixtureTime,
  communityUserFixtures,
} from "../../src/lib/contracts/fixtures/community"
import { configUpdateInputSchema } from "../../src/lib/schemas/admin"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import {
  elevateSessionToAal2,
  getStaffCookies,
  resolveBaseOrigin,
  signInLocal,
} from "./fixtures/staff-session"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  stubEmptyOpsAlerts,
  trackRuntimeErrors,
} from "./helpers/runtime"

// Valid 1x1 RGBA PNG payload for real sticker upload and stubbed comment sticker rendering.
const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
)

async function dismissToasts(page: Page) {
  await page
    .locator(
      '[data-sonner-toast][data-removed="false"] button[data-close-button]'
    )
    .evaluateAll((buttons) => {
      for (const button of buttons) {
        if (button instanceof HTMLElement) {
          button.click()
        }
      }
    })
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, {
    timeout: 5_000,
  })
}

/**
 * Runtime error tracker that ONLY ignores 400/404 resource load errors from
 * sticker storage URLs (e.g. missing local seed sticker files) or explicit URL patterns,
 * without globally relaxing 4xx checks on API calls.
 */
function trackScopedRuntimeErrors(
  page: Page,
  options?: { allow?: { url: RegExp; status: number }[] }
) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const allowed = options?.allow ?? []

  page.on("console", (message) => {
    const text = message.text()
    if (
      text.includes("Content-Security-Policy") ||
      text.includes("Content Security Policy")
    ) {
      return
    }
    if (
      /^\[JavaScript Error: "downloadable font: download failed \(font-family: "Be Vietnam Pro" [^\r\n]*\): status=2152398850 source: https?:\/\/[^/\s]+\/_next\/static\/media\/[^\s"]+\.woff2"\]$/.test(
        text
      )
    ) {
      return
    }
    if (message.type() === "error") {
      const locUrl = message.location().url ?? ""
      // Chỉ bỏ qua đúng cặp (URL, mã lỗi) đã khai báo: ảnh nhãn dán seed 400, 409 thể loại do test tự stub.
      const isAllowed = allowed.some(
        ({ url, status }) =>
          text.includes(`status of ${status}`) &&
          (url.test(locUrl) || url.test(text))
      )
      if (isAllowed) {
        return
      }
      consoleErrors.push(`${text}${locUrl ? ` [${locUrl}]` : ""}`)
    }
  })

  page.on("pageerror", (error) => {
    if (
      /([?&]_rsc=|\/localhost:\d+\/api\/v1\/)\S* due to access control checks\.?$/.test(
        error.message
      )
    ) {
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

test.describe("Admin UI-21 & UI-22 access control", () => {
  test("guest redirects to sign-in and aal2 reader + moderator see friendly 403 on /admin/cau-hinh and /admin/thong-ke", async ({
    browser,
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    // 1. Guest -> /dang-nhap?next=...
    await page.goto("/admin/cau-hinh")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fadmin%2Fcau-hinh/)

    await page.goto("/admin/thong-ke")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fadmin%2Fthong-ke/)

    // 2. Disposable reader at aal2 -> friendly 403
    const readerEmail = `e2e-cfg-reader-${testInfo.project.name}-${Date.now()}@example.test`
    const signedIn = await signInLocal(page, baseURL, readerEmail, {
      allowSignUp: true,
    })
    expect(signedIn.ok).toBe(true)

    const elevated = await elevateSessionToAal2(page, signedIn.origin)
    expect(elevated.ok).toBe(true)

    for (const adminPath of ["/admin/cau-hinh", "/admin/thong-ke"]) {
      await page.goto(adminPath)
      await expect(
        page.getByRole("heading", {
          name: "Bạn không có quyền truy cập khu quản trị",
        })
      ).toBeVisible()
      await expect(
        page.getByRole("navigation", { name: "Điều hướng khu quản trị" })
      ).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
    }

    // 3. Moderator (aal2) -> friendly 403
    const modSession = await getStaffCookies(
      browser,
      baseURL,
      "seed-moderator@example.test"
    )
    expect(modSession.ok, modSession.ok ? undefined : modSession.reason).toBe(
      true
    )
    if (modSession.ok) {
      await page.context().clearCookies()
      await page.context().addCookies(modSession.cookies)
      for (const adminPath of ["/admin/cau-hinh", "/admin/thong-ke"]) {
        await page.goto(adminPath)
        await expect(
          page.getByRole("heading", {
            name: "Bạn không có quyền truy cập khu quản trị",
          })
        ).toBeVisible()
      }
    }

    runtime.assertClean()
  })
})

test.describe.serial("Admin UI-21 & UI-22 (seed-admin aal2)", () => {
  let adminCookies: Cookie[] = []
  let skipReason: string | null = null

  test.beforeEach(async ({ page }) => {
    await stubEmptyOpsAlerts(page)
  })

  test.beforeAll(async ({ browser, baseURL }) => {
    const session = await getStaffCookies(
      browser,
      baseURL,
      "seed-admin@example.test"
    )
    if (!session.ok) {
      skipReason = session.reason
      return
    }
    adminCookies = session.cookies
  })

  test("UI-21 /admin/cau-hinh: AI/quota & feature flags (stubbed PUT), real CRUD for genres (+409), stickers (PNG upload + fallback), banned terms, 375px/1280px & a11y", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    test.setTimeout(90_000)

    const stamp = `${testInfo.project.name.slice(0, 3)}${Date.now().toString(36)}`
    const origin = resolveBaseOrigin(baseURL)

    await page.context().addCookies(adminCookies)
    const runtime = trackScopedRuntimeErrors(page, {
      allow: [
        { url: /\/storage\/v1\/object\/public\/stickers\//, status: 400 },
        { url: /\/api\/v1\/admin\/genres\/\d+/, status: 409 },
      ],
    })

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    // Always stub PUT /api/v1/admin/config so parallel specs are never affected.
    const configOverrides = new Map<
      string,
      { value: unknown; isPublic: boolean; updatedAt: string }
    >()
    const capturedConfigPuts: Array<{ key: string; value: unknown }> = []

    await page.route("**/api/v1/admin/config", async (route: Route) => {
      const method = route.request().method()
      if (method === "PUT") {
        const raw = route.request().postDataJSON()
        const parsed = configUpdateInputSchema.parse(raw)
        capturedConfigPuts.push({ key: parsed.key, value: parsed.value })
        const updatedAt = new Date().toISOString()
        configOverrides.set(parsed.key, {
          value: parsed.value,
          isPublic: parsed.isPublic,
          updatedAt,
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            key: parsed.key,
            value: parsed.value,
            isPublic: parsed.isPublic,
            updatedAt,
          }),
        })
        return
      }

      if (method === "GET") {
        const response = await route.fetch()
        const json = (await response.json()) as {
          entries: Array<{
            key: string
            value: unknown
            isPublic: boolean
            updatedAt: string
          }>
        }
        const merged = json.entries.map((entry) => {
          const override = configOverrides.get(entry.key)
          return override ? { ...entry, ...override } : entry
        })
        await route.fulfill({
          response,
          contentType: "application/json",
          body: JSON.stringify({ entries: merged }),
        })
        return
      }

      await route.continue()
    })

    let forceGenreDelete409 = false
    await page.route("**/api/v1/admin/genres/*", async (route: Route) => {
      if (route.request().method() === "DELETE" && forceGenreDelete409) {
        forceGenreDelete409 = false
        await route.fulfill({
          status: 409,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/conflict",
            title: "Thể loại đang được sử dụng.",
            status: 409,
            code: "VALIDATION_FAILED",
            detail: "Không thể xóa thể loại vì đang có truyện sử dụng.",
            requestId: "req-genre-409",
          }),
        })
        return
      }
      await route.continue()
    })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    let createdGenreId: number | null = null
    let createdStickerId: number | null = null
    let createdBannedTermId: number | null = null

    try {
      await page.goto("/admin/cau-hinh")
      await expect(
        page.getByRole("heading", { name: "Cấu hình hệ thống & danh mục" })
      ).toBeVisible()
      await expect(
        page
          .getByRole("navigation", { name: "Điều hướng khu quản trị" })
          .getByRole("link", { name: "Cấu hình" })
      ).toHaveAttribute("aria-current", "page")

      // 1. Tab AI & hạn mức: wait for real config load, verify read-only db.limit_bytes, update reader quota (stubbed PUT)
      const readerQuotaCard = page.getByTestId(
        "config-key-quota.translate_chars.reader"
      )
      await expect(readerQuotaCard).toBeVisible({ timeout: 10_000 })

      const dbLimitCard = page.getByTestId("config-key-db.limit_bytes")
      await expect(dbLimitCard).toBeVisible()
      await expect(dbLimitCard.getByText("Chỉ đọc", { exact: true })).toBeVisible()
      await expect(
        dbLimitCard.getByRole("button", { name: "Lưu" })
      ).toHaveCount(0)

      const readerInput = readerQuotaCard.getByRole("spinbutton")
      await readerInput.fill("77500")
      await readerQuotaCard.getByRole("button", { name: "Lưu" }).click()
      await expect(
        page.getByText(/Đã lưu cấu hình/).first()
      ).toBeVisible({ timeout: 5_000 })
      expect(capturedConfigPuts).toContainEqual({
        key: "quota.translate_chars.reader",
        value: 77500,
      })

      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      // Về đầu trang: đang cuộn dở thì nút của banner nằm một phần dưới header dính, axe báo sai target-size.
      await page.evaluate(() => window.scrollTo(0, 0))
      await assertAccessible(page, /Cấu hình hệ thống/, { settleLayout: true })

      // 2. Tab Tính năng: ConfirmDialog when turning ON maintenance + toggle giphy (stubbed PUT)
      await page.getByRole("tab", { name: "Tính năng" }).click()
      const maintenanceCard = page.getByTestId("feature-card-maintenance")
      await expect(maintenanceCard).toBeVisible()
      await expect(
        page.getByText(/giai đoạn tích hợp tiếp theo/)
      ).toBeVisible()

      const maintenanceSwitch = maintenanceCard.getByRole("switch")
      await maintenanceSwitch.click()
      const maintenanceDialog = page.getByRole("alertdialog")
      await expect(maintenanceDialog).toBeVisible()
      await maintenanceDialog
        .getByRole("button", { name: "Xác nhận bật bảo trì" })
        .click()
      await expect(maintenanceDialog).toHaveCount(0)
      await expect(maintenanceCard.getByText("Đang bật")).toBeVisible()
      expect(capturedConfigPuts).toContainEqual({
        key: "feature.maintenance",
        value: true,
      })

      const giphyCard = page.getByTestId("feature-card-giphy")
      const giphySwitch = giphyCard.getByRole("switch")
      const initialGiphyChecked =
        (await giphySwitch.getAttribute("aria-checked")) === "true"
      await giphySwitch.click()
      expect(capturedConfigPuts).toContainEqual({
        key: "feature.giphy",
        value: !initialGiphyChecked,
      })

      // 3. Tab Thể loại: real create, edit, 409 conflict display, real delete
      await page.getByRole("tab", { name: "Thể loại" }).click()
      await expect(page.getByText(/Đang có \d+ thể loại/)).toBeVisible({
        timeout: 10_000,
      })

      const genreSlug = `e2e-tl-${stamp}`
      const genreName = `Thể loại thử ${stamp}`
      const genreEditedName = `Thể loại sửa ${stamp}`

      await page.getByRole("button", { name: "Thêm thể loại" }).click()
      const genreDialog = page.getByRole("dialog")
      await expect(genreDialog).toBeVisible()
      await genreDialog.getByLabel(/Tên thể loại/).fill(genreName)
      await genreDialog.getByLabel(/Đường dẫn \(slug\)/).fill(genreSlug)
      await genreDialog
        .getByLabel(/Mô tả ngắn/)
        .fill("Mô tả thể loại dùng cho kiểm thử tự động.")
      await genreDialog.getByLabel(/Thứ tự sắp xếp/).fill("99")

      const createGenreResPromise = page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/v1/admin/genres") &&
          res.request().method() === "POST"
      )
      await genreDialog.getByRole("button", { name: "Tạo thể loại" }).click()
      const createGenreRes = await createGenreResPromise
      expect(createGenreRes.status()).toBe(201)
      const createdGenre = (await createGenreRes.json()) as { id: number }
      createdGenreId = createdGenre.id

      await expect(genreDialog).toHaveCount(0)
      const genreRow = page.getByTestId(`admin-genre-${genreSlug}`)
      await expect(genreRow).toBeVisible({ timeout: 10_000 })
      await expect(genreRow.getByText(genreName)).toBeVisible()

      // Edit genre
      await genreRow.getByRole("button", { name: /Sửa thể loại/ }).click()
      const editGenreDialog = page.getByRole("dialog")
      await expect(editGenreDialog).toBeVisible()
      await editGenreDialog.getByLabel(/Tên thể loại/).fill(genreEditedName)
      await editGenreDialog
        .getByRole("button", { name: "Lưu thay đổi" })
        .click()
      await expect(editGenreDialog).toHaveCount(0)
      await expect(genreRow.getByText(genreEditedName)).toBeVisible()

      // Stubbed 409 when deleting in-use genre
      forceGenreDelete409 = true
      await genreRow.getByRole("button", { name: /Xóa thể loại/ }).click()
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Xác nhận xóa thể loại" })
        .click()
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: "Không thể xóa thể loại vì đang có truyện sử dụng." })
          .first()
      ).toBeVisible()

      // Real delete genre
      await genreRow.getByRole("button", { name: /Xóa thể loại/ }).click()
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Xác nhận xóa thể loại" })
        .click()
      await expect(genreRow).toHaveCount(0, { timeout: 10_000 })
      createdGenreId = null

      // 4. Tab Nhãn dán: real PNG upload with preview, rename, toggle isActive, delete
      await page.getByRole("tab", { name: "Nhãn dán" }).click()
      await expect(page.getByText(/Đang có \d+ nhãn dán/)).toBeVisible({
        timeout: 10_000,
      })

      const stickerPack = `e2e-pack-${stamp}`
      const stickerName = `Nhãn thử ${stamp}`
      const stickerEditedName = `Nhãn đổi ${stamp}`

      await page.getByRole("button", { name: "Tải nhãn dán mới" }).click()
      const uploadDialog = page.getByRole("dialog")
      await expect(uploadDialog).toBeVisible()
      await uploadDialog.getByLabel(/Tên bộ nhãn dán/).fill(stickerPack)
      await uploadDialog.getByLabel(/Tên nhãn dán/).fill(stickerName)
      await uploadDialog.locator('input[type="file"]').setInputFiles({
        name: "sticker.png",
        mimeType: "image/png",
        buffer: TINY_PNG_BYTES,
      })
      await expect(
        uploadDialog.getByText("Xem trước ảnh nhãn dán")
      ).toBeVisible()

      const uploadStickerResPromise = page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/v1/admin/stickers") &&
          res.request().method() === "POST"
      )
      await uploadDialog
        .getByRole("button", { name: "Tải lên nhãn dán" })
        .click()
      const uploadStickerRes = await uploadStickerResPromise
      expect(uploadStickerRes.status()).toBe(201)
      const createdSticker = (await uploadStickerRes.json()) as { id: number }
      createdStickerId = createdSticker.id

      await expect(uploadDialog).toHaveCount(0)
      const stickerCard = page.getByTestId(`admin-sticker-${createdStickerId}`)
      await expect(stickerCard).toBeVisible({ timeout: 10_000 })
      await expect(stickerCard.getByText(stickerName)).toBeVisible()

      // Toggle isActive OFF
      const activeSwitch = stickerCard.getByRole("switch")
      await activeSwitch.click()
      await expect(stickerCard.getByText("Đang ẩn")).toBeVisible({
        timeout: 10_000,
      })

      // Rename sticker
      await stickerCard.getByRole("button", { name: /Sửa nhãn dán/ }).click()
      const editStickerDialog = page.getByRole("dialog")
      await expect(editStickerDialog).toBeVisible()
      await editStickerDialog.getByLabel(/Tên nhãn dán/).fill(stickerEditedName)
      await editStickerDialog
        .getByRole("button", { name: "Lưu thay đổi" })
        .click()
      await expect(editStickerDialog).toHaveCount(0)
      await expect(stickerCard.getByText(stickerEditedName)).toBeVisible()

      // Delete sticker
      await stickerCard.getByRole("button", { name: /Xóa nhãn dán/ }).click()
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Xác nhận xóa nhãn dán" })
        .click()
      await expect(stickerCard).toHaveCount(0, { timeout: 10_000 })
      createdStickerId = null

      // 5. Tab Từ cấm: real create, edit, delete + XSS plain-text safety
      await page.getByRole("tab", { name: "Từ cấm" }).click()
      await expect(page.getByText(/Đang hiển thị \d+ từ cấm/)).toBeVisible({
        timeout: 10_000,
      })

      const termText = `e2e-cam-${stamp}`
      const termEditedText = `e2e-cam-sua-${stamp}`

      await page.getByRole("button", { name: "Thêm từ cấm" }).click()
      const termDialog = page.getByRole("dialog")
      await expect(termDialog).toBeVisible()
      await termDialog.getByLabel(/Từ khóa cấm/).fill(termText)
      await termDialog.getByLabel(/Mức xử lý/).click()
      await page.getByRole("option", { name: "Đưa vào xem xét" }).click()

      const createTermResPromise = page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/v1/admin/banned-terms") &&
          res.request().method() === "POST"
      )
      await termDialog.getByRole("button", { name: "Thêm từ cấm" }).click()
      const createTermRes = await createTermResPromise
      expect(createTermRes.status()).toBe(201)
      const createdTerm = (await createTermRes.json()) as { id: number }
      createdBannedTermId = createdTerm.id

      await expect(termDialog).toHaveCount(0)
      const termRow = page.getByTestId(
        `admin-banned-term-${createdBannedTermId}`
      )
      await expect(termRow).toBeVisible({ timeout: 10_000 })
      await expect(termRow.getByText(termText)).toBeVisible()
      await expect(termRow.getByText("Đưa vào xem xét")).toBeVisible()

      // Edit banned term
      await termRow.getByRole("button", { name: /Sửa từ cấm/ }).click()
      const editTermDialog = page.getByRole("dialog")
      await expect(editTermDialog).toBeVisible()
      await editTermDialog.getByLabel(/Từ khóa cấm/).fill(termEditedText)
      await editTermDialog.getByLabel(/Mức xử lý/).click()
      await page.getByRole("option", { name: "Chặn ngay" }).click()
      await editTermDialog.getByRole("button", { name: "Lưu thay đổi" }).click()
      await expect(editTermDialog).toHaveCount(0)
      await expect(termRow.getByText(termEditedText)).toBeVisible()
      await expect(termRow.getByText("Chặn ngay")).toBeVisible()

      // Delete banned term
      await termRow.getByRole("button", { name: /Xóa từ cấm/ }).click()
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Xác nhận xóa từ cấm" })
        .click()
      await expect(termRow).toHaveCount(0, { timeout: 10_000 })
      createdBannedTermId = null

      // Mobile 375px overflow check
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 1280, height: 800 })
      }
    } finally {
      const headers = { Origin: origin }
      if (createdGenreId !== null) {
        await page.request
          .delete(`/api/v1/admin/genres/${createdGenreId}`, { headers })
          .catch(() => {})
      }
      if (createdStickerId !== null) {
        await page.request
          .delete(`/api/v1/admin/stickers/${createdStickerId}`, { headers })
          .catch(() => {})
      }
      if (createdBannedTermId !== null) {
        await page.request
          .delete(`/api/v1/admin/banned-terms/${createdBannedTermId}`, {
            headers,
          })
          .catch(() => {})
      }
    }

    runtime.assertClean()
  })

  test("UI-22 /admin/thong-ke: 7/30/90 day ranges, vi-VN formatting, SVG chart + accessible table, queue & DB usage, null -> '—', 375px/1280px & a11y", async ({
    page,
  }, testInfo) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    test.setTimeout(60_000)

    await page.context().addCookies(adminCookies)
    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    const capturedRanges: Array<{ from: string; to: string }> = []
    let stubNullStats = false

    await page.route("**/api/v1/admin/stats**", async (route: Route) => {
      const url = new URL(route.request().url())
      const from = url.searchParams.get("from") ?? ""
      const to = url.searchParams.get("to") ?? ""
      capturedRanges.push({ from, to })

      if (stubNullStats) {
        stubNullStats = false
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            range: { from, to },
            days: [
              {
                date: to,
                novels: 1234,
                chapters: null,
                translations: 56,
                aiCalls: 78,
                aiChars: null,
              },
            ],
            queue: { pending: 3, manual: null },
            db: { sizeBytes: null, limitBytes: 524_288_000 },
          }),
        })
        return
      }

      await route.continue()
    })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    await page.goto("/admin/thong-ke")
    await expect(
      page.getByRole("heading", { name: "Thống kê sử dụng hệ thống" })
    ).toBeVisible()
    await expect(
      page
        .getByRole("navigation", { name: "Điều hướng khu quản trị" })
        .getByRole("link", { name: "Thống kê" })
    ).toHaveAttribute("aria-current", "page")

    // Default 30 days loaded
    await expect(page.getByTestId("stats-card-novels")).toBeVisible({
      timeout: 10_000,
    })
    await expect(page.getByTestId("stats-queue-card")).toBeVisible()
    await expect(page.getByTestId("stats-db-card")).toBeVisible()
    await expect(
      page.getByRole("link", { name: "Mở hàng chờ kiểm duyệt" })
    ).toHaveAttribute("href", "/mod")
    await expect(page.locator('svg[role="img"]')).toBeVisible()

    // Switch metric & toggle accessible data table
    await page.getByRole("button", { name: "Truyện mới" }).click()
    await page.getByRole("button", { name: "Hiện bảng số liệu" }).click()
    const statsTable = page.locator("table")
    await expect(statsTable).toBeVisible()
    await expect(
      statsTable.getByRole("columnheader", { name: "Ngày" })
    ).toBeVisible()
    await expect(
      statsTable.getByRole("columnheader", { name: "Ký tự dịch AI" })
    ).toBeVisible()

    // Switch ranges: 7 days & 90 days (inclusive VN range check)
    await page.getByRole("button", { name: "7 ngày" }).click()
    await expect
      .poll(() => capturedRanges.length, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2)
    const range7 = capturedRanges[capturedRanges.length - 1]
    const span7 =
      (Date.parse(range7.to) - Date.parse(range7.from)) / 86_400_000 + 1
    expect(span7).toBe(7)

    await page.getByRole("button", { name: "90 ngày" }).click()
    await expect
      .poll(() => capturedRanges.length, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(3)
    const range90 = capturedRanges[capturedRanges.length - 1]
    const span90 =
      (Date.parse(range90.to) - Date.parse(range90.from)) / 86_400_000 + 1
    expect(span90).toBe(90)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Thống kê hệ thống/, { settleLayout: true })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    // Null metrics -> "—" (never invent 0) and vi-VN number formatting (1.234)
    stubNullStats = true
    await page.getByRole("button", { name: "Tải lại" }).click()
    await expect(page.getByTestId("stats-card-novels")).toContainText("1.234")
    await expect(page.getByTestId("stats-card-chapters")).toContainText("—")
    await expect(page.getByTestId("stats-card-aiChars")).toContainText("—")
    await expect(page.getByTestId("stats-queue-manual")).toContainText("—")
    await expect(page.getByTestId("stats-db-usage")).toContainText("— / 500 MB")

    runtime.assertClean()
  })
})

test.describe("Comments real sticker image & fallback rendering", () => {
  test("renders sticker <img> with fixed dimensions when valid and falls back to sticker name on 400", async ({
    page,
  }, testInfo) => {
    // Same origin as the app: the enforced CSP img-src blocks any other localhost port.
    const { origin } = new URL(testInfo.project.use.baseURL ?? "http://localhost:3000")
    const validStickerUrl = `${origin}/_e2e/stickers/ok.png`
    const brokenStickerUrl = `${origin}/_e2e/stickers/broken.png`

    const runtime = trackScopedRuntimeErrors(page, {
      allow: [{ url: /\/_e2e\/stickers\/broken\.png/, status: 400 }],
    })

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    await page.route("**/_e2e/stickers/ok.png", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: TINY_PNG_BYTES,
      })
    })

    await page.route("**/_e2e/stickers/broken.png", async (route: Route) => {
      await route.fulfill({
        status: 400,
        contentType: "text/plain",
        body: "Not found",
      })
    })

    const stubbedComments: CommentPage = {
      items: [
        {
          id: communityFixtureId(9101),
          novelId: CATALOG_E2E_DATA.vietnameseNovel.id,
          chapterId: null,
          parentId: null,
          author: communityUserFixtures[0],
          body: "Bình luận kèm nhãn dán hợp lệ.",
          gif: null,
          sticker: {
            id: 901,
            pack: "ban-doc",
            name: "Cười híp mắt",
            url: validStickerUrl,
          },
          isSpoiler: false,
          moderationStatus: "approved",
          hiddenReason: null,
          canAppeal: false,
          appealQueueId: null,
          replyCount: 0,
          firstReplies: [],
          reactionCounts: {
            like: 0,
            love: 0,
            haha: 0,
            wow: 0,
            sad: 0,
            angry: 0,
          },
          reactionTotal: 0,
          myReaction: null,
          isMine: false,
          canDelete: false,
          editableUntil: null,
          isDeleted: false,
          createdAt: communityFixtureTime(10),
          editedAt: null,
        },
        {
          id: communityFixtureId(9102),
          novelId: CATALOG_E2E_DATA.vietnameseNovel.id,
          chapterId: null,
          parentId: null,
          author: communityUserFixtures[1],
          body: "Bình luận kèm nhãn dán bị lỗi ảnh.",
          gif: null,
          sticker: {
            id: 902,
            pack: "ban-doc",
            name: "Nhãn lỗi ảnh",
            url: brokenStickerUrl,
          },
          isSpoiler: false,
          moderationStatus: "approved",
          hiddenReason: null,
          canAppeal: false,
          appealQueueId: null,
          replyCount: 0,
          firstReplies: [],
          reactionCounts: {
            like: 0,
            love: 0,
            haha: 0,
            wow: 0,
            sad: 0,
            angry: 0,
          },
          reactionTotal: 0,
          myReaction: null,
          isMine: false,
          canDelete: false,
          editableUntil: null,
          isDeleted: false,
          createdAt: communityFixtureTime(11),
          editedAt: null,
        },
      ],
      nextCursor: null,
    }

    await page.route("**/api/v1/comments**", async (route: Route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(stubbedComments),
        })
        return
      }
      await route.continue()
    })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    await page.goto(`/truyen/${CATALOG_E2E_DATA.vietnameseNovel.slug}`)

    const commentsHeading = page.getByRole("heading", {
      name: "Bình luận truyện",
    })
    await commentsHeading.scrollIntoViewIfNeeded()

    const validImg = page.locator('img[alt="Cười híp mắt"]')
    await expect(validImg).toBeVisible({ timeout: 10_000 })
    await validImg.scrollIntoViewIfNeeded()
    await expect(validImg).toHaveAttribute("width", "96")
    await expect(validImg).toHaveAttribute("height", "96")
    await expect(validImg).toHaveAttribute("loading", "lazy")
    await expect(validImg).toHaveAttribute("decoding", "async")
    await expect
      .poll(
        () =>
          validImg.evaluate(
            (el) =>
              el instanceof HTMLImageElement &&
              el.complete &&
              el.naturalWidth > 0
          ),
        { timeout: 10_000 }
      )
      .toBe(true)

    const fallbackSpan = page.getByRole("img", { name: "Nhãn lỗi ảnh" })
    await expect(fallbackSpan).toBeVisible({ timeout: 10_000 })
    await expect(fallbackSpan).toHaveText("Nhãn lỗi ảnh")

    runtime.assertClean()
  })
})
