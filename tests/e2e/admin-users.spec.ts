import {
  expect,
  test,
  type Browser,
  type Cookie,
  type Page,
  type Route,
} from "@playwright/test"

import { novelCardSchema, type NovelCard } from "../../src/lib/contracts/catalog"
import {
  communityFixtureId,
  communityFixtureTime,
} from "../../src/lib/contracts/fixtures/community"
import type { Announcement } from "../../src/lib/contracts/notifications"
import {
  announcementInputSchema,
  featuredInputSchema,
} from "../../src/lib/schemas/admin"
import {
  elevateSessionToAal2,
  getStaffCookies,
  signInLocal,
} from "./fixtures/staff-session"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  stubEmptyOpsAlerts,
  trackRuntimeErrors,
} from "./helpers/runtime"

async function dismissToasts(page: Page) {
  const closeButtons = page.locator(
    'section[aria-label*="Notifications"] button[aria-label="Close toast"]'
  )
  const count = await closeButtons.count()
  for (let i = 0; i < count; i++) {
    await closeButtons
      .first()
      .click({ timeout: 1000 })
      .catch(() => {})
  }
}

async function createTempUser(
  browser: Browser,
  baseURL: string | undefined,
  email: string,
  options?: { submitAuthorRequestMessage?: string }
): Promise<{ userId: string; email: string }> {
  const context = await browser.newContext({
    baseURL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
  })
  try {
    const page = await context.newPage()
    const signedIn = await signInLocal(page, baseURL, email, {
      allowSignUp: true,
    })
    expect(signedIn.ok, `Đăng ký tài khoản tạm ${email}`).toBe(true)

    const meRes = await page.request.get("/api/v1/me")
    expect(meRes.ok(), `Lấy thông tin /api/v1/me cho ${email}`).toBe(true)
    const me = (await meRes.json()) as { profile: { id: string } }

    if (options?.submitAuthorRequestMessage) {
      const reqRes = await page.request.post("/api/v1/me/author-request", {
        headers: { Origin: signedIn.origin },
        data: { message: options.submitAuthorRequestMessage },
      })
      expect(
        reqRes.status(),
        `Gửi yêu cầu tác giả cho ${email}`
      ).toBe(201)
    }

    return { userId: me.profile.id, email }
  } finally {
    await context.close()
  }
}

const STUB_NOVELS: NovelCard[] = [
  novelCardSchema.parse({
    id: communityFixtureId(5101),
    slug: "thanh-pho-mua-dong",
    title: "Thành phố mùa đông",
    titleOriginal: "Winter City",
    coverUrl: null,
    genres: ["do-thi"],
    status: "ongoing",
    sourceLang: "vi",
    chapterCount: 24,
    favoriteCount: 88,
    ratingAvg: 4.7,
    isMature: false,
    hasVietnamese: true,
    updatedAt: communityFixtureTime(200),
  }),
  novelCardSchema.parse({
    id: communityFixtureId(5102),
    slug: "chiec-tau-phuong-nam",
    title: "Chiếc tàu phương Nam",
    titleOriginal: "Southern Express",
    coverUrl: null,
    genres: ["huyen-huyen"],
    status: "completed",
    sourceLang: "en",
    chapterCount: 40,
    favoriteCount: 120,
    ratingAvg: 4.9,
    isMature: false,
    hasVietnamese: true,
    updatedAt: communityFixtureTime(201),
  }),
]

test.describe("Admin access control (guest, reader, moderator)", () => {
  test("guest redirects to sign-in, aal1 redirects to MFA, and aal2 reader + moderator see friendly 403 on /admin routes", async ({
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
    await page.goto("/admin/nguoi-dung")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fadmin%2Fnguoi-dung/)

    await page.goto("/admin/thong-bao")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fadmin%2Fthong-bao/)

    // 2. Disposable reader at aal1 -> /xac-minh-mfa, at aal2 -> friendly 403
    const readerEmail = `e2e-admin-reader-${testInfo.project.name}-${Date.now()}@example.test`
    const signedIn = await signInLocal(page, baseURL, readerEmail, {
      allowSignUp: true,
    })
    expect(signedIn.ok).toBe(true)

    await page.goto("/admin/nguoi-dung")
    await expect(page).toHaveURL(/\/xac-minh-mfa\?next=%2Fadmin%2Fnguoi-dung/)

    const elevated = await elevateSessionToAal2(page, signedIn.origin)
    expect(elevated.ok).toBe(true)

    for (const adminPath of ["/admin", "/admin/nguoi-dung", "/admin/thong-bao"]) {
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

    // 3. Moderator (aal2) is ALSO forbidden on /admin routes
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
      await page.goto("/admin/nguoi-dung")
      await expect(
        page.getByRole("heading", {
          name: "Bạn không có quyền truy cập khu quản trị",
        })
      ).toBeVisible()
      await expect(
        page.getByRole("navigation", { name: "Điều hướng khu quản trị" })
      ).toHaveCount(0)
    }

    runtime.assertClean()
  })
})

test.describe.serial("Admin UI-20 & UI-30 (seed-admin aal2)", () => {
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

  test("UI-20 /admin/nguoi-dung (Users tab): redirect, search temp user, grant/revoke author, trust 0-3, ban/unban, self-admin lock, edge errors (409/403/429), a11y & 375px/1280px", async ({
    browser,
    page,
    baseURL,
  }, testInfo) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    test.setTimeout(60_000)

    const stamp = `${testInfo.project.name}-${Date.now()}`
    const targetEmail = `e2e-adm-target-${stamp}@example.test`
    const targetUser = await createTempUser(browser, baseURL, targetEmail)

    await page.context().addCookies(adminCookies)
    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 409, 429],
    })

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    // Selective edge-case flags for 409 last admin, 403 MFA_REQUIRED, 429 RATE_LIMITED
    let forceRole409 = false
    let forceRoleMfa403 = false
    let forceUsers429 = false
    let usersGetCount = 0

    await page.route("**/api/v1/admin/users**", async (route: Route) => {
      const url = new URL(route.request().url())
      const method = route.request().method()

      if (method === "PUT" && url.pathname.endsWith("/roles")) {
        if (forceRole409) {
          forceRole409 = false
          await route.fulfill({
            status: 409,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/conflict",
              title: "Không thể gỡ quản trị viên cuối cùng.",
              status: 409,
              code: "VALIDATION_FAILED",
              detail:
                "Không thể gỡ vai trò của quản trị viên cuối cùng trong hệ thống.",
              requestId: "req-adm-409",
            }),
          })
          return
        }
        if (forceRoleMfa403) {
          forceRoleMfa403 = false
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/mfa-required",
              title: "Yêu cầu xác thực hai lớp.",
              status: 403,
              code: "MFA_REQUIRED",
              detail:
                "Phiên quản trị cần xác thực hai lớp trước khi đổi vai trò.",
              requestId: "req-adm-mfa",
            }),
          })
          return
        }
      }

      if (method === "GET" && url.pathname === "/api/v1/admin/users") {
        usersGetCount += 1
        if (forceUsers429) {
          await route.fulfill({
            status: 429,
            headers: { "Retry-After": "40" },
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/rate-limited",
              title: "Bạn thao tác hơi nhanh.",
              status: 429,
              code: "RATE_LIMITED",
              detail: "Bạn thao tác hơi nhanh.",
              requestId: "req-adm-429",
            }),
          })
          return
        }
      }

      await route.continue()
    })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    // 1. /admin redirects to /admin/nguoi-dung and renders 4-item nav
    await page.goto("/admin")
    await expect(page).toHaveURL(/\/admin\/nguoi-dung/)
    await expect(
      page.getByRole("heading", { name: "Quản trị người dùng & yêu cầu tác giả" })
    ).toBeVisible()

    const nav = page.getByRole("navigation", { name: "Điều hướng khu quản trị" })
    await expect(nav.getByRole("link", { name: "Người dùng" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    await expect(nav.getByRole("link", { name: "Cấu hình" })).toBeVisible()
    await expect(nav.getByRole("link", { name: "Thống kê" })).toBeVisible()
    await expect(nav.getByRole("link", { name: "Thông báo" })).toBeVisible()

    // Wait for initial users query to settle (ensures full client hydration on WebKit/mobile before filling search)
    await expect(page.getByText(/Đang hiển thị \d+ người dùng/)).toBeVisible({
      timeout: 10_000,
    })

    // 2. Verify seed-admin self-revoke admin button is disabled in UI
    const searchInput = page.getByRole("searchbox", {
      name: "Tìm người dùng theo tên, username hoặc email",
    })
    await expect(searchInput).toBeVisible()
    await searchInput.fill("seed-admin@example.test")
    await expect(searchInput).toHaveValue("seed-admin@example.test")
    await expect(page.getByText("seed-admin@example.test")).toBeVisible({
      timeout: 10_000,
    })
    const selfAdminRow = page
      .locator("article")
      .filter({ hasText: "seed-admin@example.test" })
      .first()
    await expect(
      selfAdminRow.getByRole("button", { name: /Gỡ vai trò Quản trị viên/ })
    ).toBeDisabled()

    // 3. Search disposable targetUser (real API)
    await searchInput.fill(targetEmail)
    const targetRow = page.getByTestId(`admin-user-row-${targetUser.userId}`)
    await expect(targetRow).toBeVisible({ timeout: 10_000 })
    await expect(targetRow.getByText(targetEmail)).toBeVisible()

    // 4. Grant author role with ConfirmDialog naming user + role
    await targetRow.getByRole("button", { name: /Cấp vai trò Tác giả/ }).click()
    const grantDialog = page.getByRole("alertdialog")
    await expect(grantDialog).toBeVisible()
    await expect(grantDialog.getByText(/Cấp vai trò Tác giả/)).toBeVisible()
    await expect(grantDialog.getByText(targetEmail)).toBeVisible()
    await grantDialog
      .getByRole("button", { name: "Xác nhận cấp vai trò" })
      .click()
    await expect(grantDialog).toHaveCount(0)
    await expect(
      targetRow.getByRole("button", { name: /Gỡ vai trò Tác giả/ })
    ).toHaveAttribute("aria-pressed", "true")

    // 5. Stubbed 409 last admin & 403 MFA_REQUIRED error handling
    forceRole409 = true
    await targetRow.getByRole("button", { name: /Gỡ vai trò Tác giả/ }).click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Xác nhận gỡ vai trò" })
      .click()
    await expect(
      page
        .getByRole("alert")
        .filter({
          hasText:
            "Không thể gỡ vai trò của quản trị viên cuối cùng trong hệ thống.",
        })
        .first()
    ).toBeVisible()

    forceRoleMfa403 = true
    await targetRow.getByRole("button", { name: /Gỡ vai trò Tác giả/ }).click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Xác nhận gỡ vai trò" })
      .click()
    await expect(
      page.getByRole("link", { name: "Xác thực hai lớp ngay" })
    ).toHaveAttribute("href", "/xac-minh-mfa?next=%2Fadmin%2Fnguoi-dung")

    // 6. Real revoke author role
    await targetRow.getByRole("button", { name: /Gỡ vai trò Tác giả/ }).click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Xác nhận gỡ vai trò" })
      .click()
    await expect(
      targetRow.getByRole("button", { name: /Cấp vai trò Tác giả/ })
    ).toHaveAttribute("aria-pressed", "false")

    // 7. Real trust level change (0 -> 3)
    const trustTrigger = targetRow.getByRole("combobox", {
      name: /Độ tin cậy của/,
    })
    await trustTrigger.click()
    await page.getByRole("option", { name: "Mức 3" }).click()
    await expect(trustTrigger).toContainText("Mức 3")

    // 8. Real Ban (reusing ModUserActionDialog with admin options 14/30/90/Vô hạn) & Unban
    await targetRow.getByRole("button", { name: /Khóa tài khoản/ }).click()
    const banDialog = page.getByRole("dialog")
    await expect(banDialog).toBeVisible()
    await expect(banDialog.getByLabel("90 ngày")).toBeVisible()
    await expect(banDialog.getByLabel("Vô hạn")).toBeVisible()
    await banDialog.getByLabel("1 ngày").click()
    await banDialog.getByRole("textbox").fill("Kiểm thử khóa tài khoản tạm.")
    await banDialog
      .getByRole("button", { name: "Xác nhận khóa tài khoản" })
      .click()
    await expect(banDialog).toHaveCount(0)
    await expect(targetRow.getByText(/Khóa tới/)).toBeVisible()

    await targetRow.getByRole("button", { name: /Mở khóa tài khoản/ }).click()
    const unbanDialog = page.getByRole("alertdialog")
    await expect(unbanDialog).toBeVisible()
    await unbanDialog
      .getByRole("button", { name: "Xác nhận mở khóa" })
      .click()
    await expect(unbanDialog).toHaveCount(0)
    await expect(targetRow.getByText("Bình thường")).toBeVisible()

    // 9. Link to moderation profile /mod/nguoi-dung/[id]
    await expect(
      targetRow.getByRole("link", { name: /Xem hồ sơ vi phạm của/ })
    ).toHaveAttribute("href", `/mod/nguoi-dung/${targetUser.userId}`)

    // 10. Accessibility & responsive layout checks
    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Quản trị người dùng/, { settleLayout: true })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    // 11. 429 RATE_LIMITED without auto-retry
    forceUsers429 = true
    const before429 = usersGetCount
    await page.getByRole("button", { name: "Tải lại" }).click()
    await expect(
      page.getByText("Bạn thao tác quá nhanh. Vui lòng thử lại sau 40 giây.")
    ).toBeVisible()
    await page.waitForTimeout(800)
    expect(usersGetCount).toBe(before429 + 1)

    runtime.assertClean()
  })

  test("UI-20 /admin/nguoi-dung (Author requests tab): approve & reject with required reason validation, plain-text XSS safety, keyboard focus", async ({
    browser,
    page,
    baseURL,
  }, testInfo) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    test.setTimeout(60_000)

    const stamp = `${testInfo.project.name}-${Date.now()}`
    const approveReqEmail = `e2e-adm-req-ok-${stamp}@example.test`
    const rejectReqEmail = `e2e-adm-req-no-${stamp}@example.test`

    await createTempUser(browser, baseURL, approveReqEmail, {
      submitAuthorRequestMessage: `Tôi dự định sáng tác truyện ngắn gốc và dịch truyện tiếng Anh đều đặn hàng tuần (${stamp}).`,
    })
    await createTempUser(browser, baseURL, rejectReqEmail, {
      submitAuthorRequestMessage: `Đề nghị cấp quyền tác giả <img src=x onerror="window.__adminXss=1"> kèm giới thiệu đầy đủ (${stamp}).`,
    })

    await page.context().addCookies(adminCookies)
    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 800 })
    }
    await page.goto("/admin/nguoi-dung")
    await expect(
      page.getByRole("heading", { name: "Quản trị người dùng & yêu cầu tác giả" })
    ).toBeVisible()
    await expect(page.getByText(/Đang hiển thị \d+ người dùng/)).toBeVisible({
      timeout: 10_000,
    })

    await page.getByRole("tab", { name: "Yêu cầu tác giả" }).click()

    const rejectCard = page
      .locator("article")
      .filter({ hasText: `(${stamp})` })
      .filter({ hasText: '<img src=x onerror="window.__adminXss=1">' })
      .first()
    const approveCard = page
      .locator("article")
      .filter({ hasText: `(${stamp})` })
      .filter({ hasText: "sáng tác truyện ngắn gốc" })
      .first()

    await expect(rejectCard).toBeVisible({ timeout: 10_000 })
    await expect(approveCard).toBeVisible({ timeout: 10_000 })

    const xssCount = await page.evaluate(
      () => (window as unknown as { __adminXss?: number }).__adminXss ?? 0
    )
    expect(xssCount).toBe(0)

    // Reject: empty reason blocked client-side
    await rejectCard.getByRole("button", { name: /Từ chối/ }).click()
    const rejectDialog = page.getByRole("dialog")
    await expect(rejectDialog).toBeVisible()
    await rejectDialog
      .getByRole("button", { name: "Xác nhận từ chối" })
      .click()
    await expect(
      rejectDialog.getByText("Vui lòng nhập lý do từ chối (1–500 ký tự).")
    ).toBeVisible()

    // Keyboard focus stays inside dialog
    await page.keyboard.press("Tab")
    const focusInside = await rejectDialog.evaluate((el) =>
      el.contains(document.activeElement)
    )
    expect(focusInside).toBe(true)

    await rejectDialog
      .getByRole("textbox")
      .fill("Cần bổ sung thêm thông tin tác phẩm dự kiến.")
    await rejectDialog
      .getByRole("button", { name: "Xác nhận từ chối" })
      .click()
    await expect(rejectDialog).toHaveCount(0)
    await expect(rejectCard).toHaveCount(0)

    // Approve via ConfirmDialog
    await approveCard.getByRole("button", { name: /Duyệt/ }).click()
    const approveDialog = page.getByRole("alertdialog")
    await expect(approveDialog).toBeVisible()
    await approveDialog.getByRole("button", { name: "Xác nhận duyệt" }).click()
    await expect(approveDialog).toHaveCount(0)
    await expect(approveCard).toHaveCount(0)

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Quản trị người dùng/, { settleLayout: true })

    runtime.assertClean()
  })

  test("UI-30 /admin/thong-bao: create/edit/end-early banner with endsAt>startsAt validation, plain text, search & pin/unpin featured novel (stubbed writes), a11y & 375px/1280px", async ({
    page,
  }, testInfo) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(adminCookies)

    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    let announcements: Announcement[] = [
      {
        id: communityFixtureId(5201),
        title: "Thông báo sắp diễn ra",
        body: "Lịch bảo trì dự kiến cuối tuần.",
        level: "info",
        startsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ]
    let featured: NovelCard[] = []
    const capturedAnnouncementCreates: Array<Record<string, unknown>> = []
    const capturedAnnouncementPatches: Array<{
      id: string
      body: Record<string, unknown>
    }> = []
    const capturedFeaturedPuts: Array<{ id: string; until: string | null }> = []

    await page.route("**/api/v1/admin/announcements**", async (route: Route) => {
      const url = new URL(route.request().url())
      const method = route.request().method()

      if (method === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(announcements),
        })
        return
      }

      if (method === "POST") {
        const raw = route.request().postDataJSON() as Record<string, unknown>
        const parsed = announcementInputSchema.parse(raw)
        capturedAnnouncementCreates.push(raw)
        const created: Announcement = {
          id: communityFixtureId(5202),
          title: parsed.title,
          body: parsed.body,
          level: parsed.level,
          startsAt: parsed.startsAt,
          endsAt: parsed.endsAt,
        }
        announcements = [created, ...announcements]
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(created),
        })
        return
      }

      if (method === "PATCH") {
        const id = url.pathname.split("/").pop() ?? ""
        const patch = route.request().postDataJSON() as Record<string, unknown>
        capturedAnnouncementPatches.push({ id, body: patch })
        let updated: Announcement | undefined
        announcements = announcements.map((item) => {
          if (item.id !== id) return item
          updated = {
            ...item,
            title: typeof patch.title === "string" ? patch.title : item.title,
            body:
              patch.body === null || typeof patch.body === "string"
                ? patch.body
                : item.body,
            level:
              patch.level === "info" || patch.level === "warning"
                ? patch.level
                : item.level,
            startsAt:
              typeof patch.startsAt === "string"
                ? patch.startsAt
                : item.startsAt,
            endsAt:
              patch.endsAt === null || typeof patch.endsAt === "string"
                ? patch.endsAt
                : item.endsAt,
          }
          return updated
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(updated ?? announcements[0]),
        })
        return
      }

      await route.continue()
    })

    await page.route("**/api/v1/rankings**", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(featured),
      })
    })

    await page.route("**/api/v1/novels**", async (route: Route) => {
      const url = new URL(route.request().url())
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase()
      const matched = STUB_NOVELS.filter((novel) =>
        novel.title.toLowerCase().includes(q)
      )
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: matched, nextCursor: null }),
      })
    })

    await page.route(
      "**/api/v1/admin/novels/*/featured",
      async (route: Route) => {
        const url = new URL(route.request().url())
        const parts = url.pathname.split("/")
        const novelId = parts[parts.length - 2] ?? ""
        const parsed = featuredInputSchema.parse(route.request().postDataJSON())
        capturedFeaturedPuts.push({ id: novelId, until: parsed.until })

        if (parsed.until === null) {
          featured = featured.filter((novel) => novel.id !== novelId)
        } else {
          const found = STUB_NOVELS.find((novel) => novel.id === novelId)
          if (found && !featured.some((n) => n.id === found.id)) {
            featured = [found, ...featured]
          }
        }

        await route.fulfill({ status: 204 })
      }
    )

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 800 })
    }
    await page.goto("/admin/thong-bao")

    await expect(
      page.getByRole("heading", { name: "Thông báo hệ thống & Truyện nổi bật" })
    ).toBeVisible()
    await expect(
      page
        .getByRole("navigation", { name: "Điều hướng khu quản trị" })
        .getByRole("link", { name: "Thông báo" })
    ).toHaveAttribute("aria-current", "page")
    // Wait for initial announcements list to finish hydrating & loading before clicking
    await expect(page.getByText("Thông báo sắp diễn ra")).toBeVisible({
      timeout: 10_000,
    })

    // 1. Create announcement: endsAt <= startsAt blocked, then valid create succeeds with plain text
    await page.getByRole("button", { name: "Tạo thông báo mới" }).click()
    const createDialog = page.getByRole("dialog")
    await expect(createDialog).toBeVisible()

    await createDialog
      .getByLabel(/Tiêu đề thông báo/)
      .fill('Bảo trì <script>window.__bannerXss=1</script> hệ thống')
    await createDialog
      .getByLabel(/Nội dung chi tiết/)
      .fill("Hệ thống tạm bảo trì 15 phút để nâng cấp.")
    await createDialog
      .getByLabel(/Thời gian bắt đầu/)
      .fill("2026-12-18T10:00")
    await createDialog
      .getByLabel(/Thời gian kết thúc/)
      .fill("2026-12-18T09:00")

    await createDialog.getByRole("button", { name: "Tạo thông báo" }).click()
    await expect(
      createDialog.getByText("Thời gian kết thúc phải sau thời gian bắt đầu.")
    ).toBeVisible()
    expect(capturedAnnouncementCreates).toHaveLength(0)

    // Fix endsAt to future time in Vietnam timezone and switch level to warning
    await createDialog.getByLabel(/Mức độ hiển thị/).click()
    await page.getByRole("option", { name: "Cảnh báo" }).click()
    await createDialog
      .getByLabel(/Thời gian kết thúc/)
      .fill("2027-01-15T23:00")
    await createDialog.getByRole("button", { name: "Tạo thông báo" }).click()
    await expect(createDialog).toHaveCount(0)

    expect(capturedAnnouncementCreates).toHaveLength(1)
    expect(capturedAnnouncementCreates[0]?.startsAt).toBe(
      "2026-12-18T03:00:00.000Z"
    )
    expect(capturedAnnouncementCreates[0]?.endsAt).toBe(
      "2027-01-15T16:00:00.000Z"
    )

    const createdCard = page.getByTestId(
      `admin-announcement-${communityFixtureId(5202)}`
    )
    await expect(createdCard).toBeVisible()
    await expect(createdCard.getByText("Đang hiệu lực")).toBeVisible()
    await expect(
      createdCard.getByText('Bảo trì <script>window.__bannerXss=1</script> hệ thống')
    ).toBeVisible()
    const bannerXss = await page.evaluate(
      () => (window as unknown as { __bannerXss?: number }).__bannerXss ?? 0
    )
    expect(bannerXss).toBe(0)

    // 2. Edit announcement
    await createdCard.getByRole("button", { name: /Sửa thông báo/ }).click()
    const editDialog = page.getByRole("dialog")
    await expect(editDialog).toBeVisible()
    await editDialog.getByLabel(/Tiêu đề thông báo/).fill("Bảo trì đã cập nhật")
    await editDialog.getByRole("button", { name: "Lưu thay đổi" }).click()
    await expect(editDialog).toHaveCount(0)
    await expect(createdCard.getByText("Bảo trì đã cập nhật")).toBeVisible()

    // 3. End announcement early
    await createdCard
      .getByRole("button", { name: /Kết thúc sớm thông báo/ })
      .click()
    const endEarlyDialog = page.getByRole("alertdialog")
    await expect(endEarlyDialog).toBeVisible()
    await endEarlyDialog
      .getByRole("button", { name: "Xác nhận kết thúc sớm" })
      .click()
    await expect(endEarlyDialog).toHaveCount(0)
    await expect(createdCard.getByText("Đã hết hạn")).toBeVisible()
    expect(capturedAnnouncementPatches).toHaveLength(2)

    // 4. Search & pin featured novel, then unpin
    const novelSearch = page.getByRole("searchbox", {
      name: "Tìm truyện công khai để ghim",
    })
    await novelSearch.fill("Thành phố")
    await expect(page.getByText("Tìm thấy 1 truyện phù hợp.")).toBeVisible()
    await page.getByRole("button", { name: "Chọn" }).click()
    await expect(
      page.getByTestId("admin-featured-selected-novel")
    ).toContainText("Thành phố mùa đông")

    await page
      .getByLabel(/Ghim nổi bật đến hết ngày/)
      .fill("2027-02-20")
    await page.getByRole("button", { name: "Ghim truyện nổi bật" }).click()

    const featuredCard = page.getByTestId(
      `admin-featured-item-${STUB_NOVELS[0].id}`
    )
    await expect(featuredCard).toBeVisible()
    expect(capturedFeaturedPuts[0]).toEqual({
      id: STUB_NOVELS[0].id,
      until: "2027-02-20T16:59:59.000Z",
    })

    // Accessibility & responsive layout checks while banner + featured novel are visible
    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Thông báo & Truyện nổi bật/, {
      settleLayout: true,
    })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page, /Thông báo & Truyện nổi bật/, {
        settleLayout: true,
      })
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    // Unpin featured novel
    await featuredCard.getByRole("button", { name: /Bỏ ghim truyện/ }).click()
    const unpinDialog = page.getByRole("alertdialog")
    await expect(unpinDialog).toBeVisible()
    await unpinDialog.getByRole("button", { name: "Xác nhận bỏ ghim" }).click()
    await expect(unpinDialog).toHaveCount(0)
    await expect(featuredCard).toHaveCount(0)
    expect(capturedFeaturedPuts[1]).toEqual({
      id: STUB_NOVELS[0].id,
      until: null,
    })

    runtime.assertClean()
  })
})
