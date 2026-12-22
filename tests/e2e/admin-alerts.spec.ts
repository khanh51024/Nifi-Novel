import { expect, test, type Cookie, type Route } from "@playwright/test"

import {
  acknowledgeOpsAlertInputSchema,
  opsAlertSchema,
  type OpsAlert,
} from "../../src/lib/contracts/admin"
import {
  adminUserFixtures,
  opsAlertsFixture,
} from "../../src/lib/contracts/fixtures/admin"
import { communityFixtureId } from "../../src/lib/contracts/fixtures/community"
import { getStaffCookies } from "./fixtures/staff-session"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  dismissToasts,
  trackRuntimeErrors,
} from "./helpers/runtime"

function createStubAlerts(): OpsAlert[] {
  const extraAlerts: OpsAlert[] = [
    opsAlertSchema.parse({
      id: communityFixtureId(3603),
      kind: "daily_translation_budget",
      severity: "warning",
      firstSeen: "2026-11-15T01:30:00Z",
      lastSeen: "2026-11-15T03:45:00Z",
      count: 3,
      details: {
        date: "2026-11-15",
        usedChars: 17_000_000,
        limitChars: 20_000_000,
      },
      acknowledgedBy: null,
      acknowledgedAt: null,
    }),
    opsAlertSchema.parse({
      id: communityFixtureId(3604),
      kind: "moderation_queue_overdue",
      severity: "warning",
      firstSeen: "2026-11-01T00:00:00Z",
      lastSeen: "2026-11-03T02:15:00Z",
      count: 2,
      details: {
        overdueCount: 4,
        oldestPendingAt: "2026-11-01T00:00:00Z",
      },
      acknowledgedBy: null,
      acknowledgedAt: null,
    }),
  ]

  return [
    ...opsAlertsFixture.items.map((item) => structuredClone(item)),
    ...extraAlerts,
  ]
}

test.describe.serial("Admin Ops Alerts on /admin/thong-ke (seed-admin aal2)", () => {
  let adminCookies: Cookie[] = []
  let skipReason: string | null = null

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

  test("lists all 5 alert kinds, acknowledges without dialog, transitions to EmptyState, passes 375px/1280px & a11y", async ({
    page,
  }, testInfo) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    test.setTimeout(60_000)

    await page.context().addCookies(adminCookies)
    const runtime = await trackRuntimeErrors(page)

    const alertsState = createStubAlerts()
    let openGetCount = 0
    const capturedPatches: Array<{ id: string; body: unknown }> = []

    await page.route("**/api/v1/admin/alerts**", async (route: Route) => {
      const request = route.request()
      const method = request.method()
      const url = new URL(request.url())

      if (method === "GET" && url.pathname === "/api/v1/admin/alerts") {
        const status = url.searchParams.get("status") ?? "open"
        if (status === "open") {
          openGetCount += 1
        }
        const items =
          status === "all"
            ? alertsState
            : alertsState.filter((item) => item.acknowledgedAt === null)
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items }),
        })
        return
      }

      if (method === "PATCH" && url.pathname.startsWith("/api/v1/admin/alerts/")) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/v1/admin/alerts/".length)
        )
        const rawBody: unknown = request.postDataJSON()
        const parsed = acknowledgeOpsAlertInputSchema.parse(rawBody)
        capturedPatches.push({ id, body: parsed })

        const target = alertsState.find((item) => item.id === id)
        if (!target) {
          await route.fulfill({
            status: 404,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/not-found",
              title: "Không tìm thấy cảnh báo.",
              status: 404,
              code: "FORBIDDEN",
              requestId: "req-alert-404",
            }),
          })
          return
        }

        target.acknowledgedAt = "2026-11-15T05:00:00Z"
        target.acknowledgedBy = adminUserFixtures[0].id
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(target),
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
      page.getByRole("heading", { level: 1, name: "Thống kê sử dụng hệ thống" })
    ).toBeVisible()

    const alertsSection = page.getByTestId("admin-alerts-section")
    await expect(
      alertsSection.getByRole("heading", { level: 2, name: "Cảnh báo vận hành" })
    ).toBeVisible()

    // Nav link keeps matching existing "Thống kê" selector and shows open count badge (4).
    const statsNavLink = page
      .getByRole("navigation", { name: "Điều hướng khu quản trị" })
      .getByRole("link", { name: "Thống kê" })
    await expect(statsNavLink).toHaveAttribute("aria-current", "page")
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText("4")

    // Shared query key deduplicates GET ?status=open between AdminNav and AdminAlertsSection.
    expect(openGetCount).toBe(1)

    // Verify open alert cards (4 open out of 5 total).
    await expect(page.getByTestId("admin-alerts-count")).toContainText(
      "Đang hiển thị 4 cảnh báo"
    )

    const backlogCard = page.getByTestId(`ops-alert-${communityFixtureId(3600)}`)
    await expect(backlogCard).toContainText("Hàng chờ duyệt thủ công vượt ngưỡng")
    await expect(backlogCard).toContainText("58")
    await expect(backlogCard).toContainText("50")

    const roleCard = page.getByTestId(`ops-alert-${communityFixtureId(3602)}`)
    await expect(roleCard).toContainText("Thay đổi vai trò tài khoản")
    await expect(roleCard).toContainText("Cấp vai trò Tác giả")
    // Full userId must be readable/copyable via text & title.
    const fullUserIdCode = roleCard.locator("code", {
      hasText: adminUserFixtures[1].id,
    })
    await expect(fullUserIdCode).toBeVisible()
    await expect(fullUserIdCode).toHaveAttribute("title", adminUserFixtures[1].id)
    await expect(roleCard).toContainText("#42")

    const budgetCard = page.getByTestId(`ops-alert-${communityFixtureId(3603)}`)
    await expect(budgetCard).toContainText("Ngân sách dịch AI trong ngày cao")
    await expect(budgetCard).toContainText("15/11/2026")
    await expect(budgetCard).toContainText("17.000.000 / 20.000.000")
    await expect(budgetCard).toContainText("Số lần: 3")

    const overdueCard = page.getByTestId(`ops-alert-${communityFixtureId(3604)}`)
    await expect(overdueCard).toContainText("Hàng chờ kiểm duyệt quá hạn 48 giờ")
    await expect(overdueCard).toContainText("07:00")

    // Switch to "Tất cả" to inspect acknowledged db_capacity alert as well.
    await alertsSection.getByRole("button", { name: "Tất cả" }).click()
    await expect(page.getByTestId("admin-alerts-count")).toContainText(
      "Đang hiển thị 5 cảnh báo"
    )
    const dbCapCard = page.getByTestId(`ops-alert-${communityFixtureId(3601)}`)
    await expect(dbCapCard).toContainText("Dung lượng cơ sở dữ liệu cao")
    await expect(dbCapCard).toContainText("Đã xử lý")
    await expect(
      dbCapCard.getByRole("button", { name: /Đánh dấu đã xử lý/ })
    ).toHaveCount(0)

    // Switch back to "Đang mở" and verify responsive + accessibility at 1280px and 375px.
    await alertsSection.getByRole("button", { name: "Đang mở" }).click()
    await assertNoHorizontalOverflow(page)
    // Về đầu trang: đang cuộn dở thì nút của banner nằm một phần dưới header dính, axe báo sai target-size.
    await page.evaluate(() => window.scrollTo(0, 0))
    await assertAccessible(page, /Thống kê hệ thống/, { settleLayout: true })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    // Acknowledge first open alert (manual_queue_backlog) — no ConfirmDialog.
    await backlogCard
      .getByRole("button", { name: /Đánh dấu đã xử lý/ })
      .click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(
      page.getByText(/Đã đánh dấu đã xử lý cảnh báo/).first()
    ).toBeVisible({ timeout: 5_000 })
    expect(capturedPatches).toContainEqual({
      id: communityFixtureId(3600),
      body: { acknowledged: true },
    })

    await expect(backlogCard).toHaveCount(0)
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText("3")
    await dismissToasts(page)

    // Verify acknowledged alert shows "Đã xử lý" under "Tất cả".
    await alertsSection.getByRole("button", { name: "Tất cả" }).click()
    await expect(
      page.getByTestId(`ops-alert-${communityFixtureId(3600)}`)
    ).toContainText("Đã xử lý")
    await alertsSection.getByRole("button", { name: "Đang mở" }).click()

    // Acknowledge remaining 3 open alerts (use keyboard Enter on the first remaining).
    const firstRemainingBtn = alertsSection
      .getByRole("button", { name: /Đánh dấu đã xử lý/ })
      .first()
    await expect(firstRemainingBtn).toBeVisible()
    await firstRemainingBtn.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText("2")
    await dismissToasts(page)

    for (const expectedCount of ["1", null] as const) {
      await alertsSection
        .getByRole("button", { name: /Đánh dấu đã xử lý/ })
        .first()
        .click()
      if (expectedCount) {
        await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText(
          expectedCount
        )
      } else {
        await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveCount(0)
      }
      await dismissToasts(page)
    }

    // All open alerts resolved -> EmptyState visible.
    await expect(
      alertsSection.getByRole("heading", {
        name: "Không có cảnh báo vận hành nào đang mở",
      })
    ).toBeVisible()

    runtime.assertClean()
  })

  test("shows 200+ cap hint and 99+ nav badge when API returns 200 alerts", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(adminCookies)
    const runtime = await trackRuntimeErrors(page)

    const cappedItems: OpsAlert[] = Array.from({ length: 200 }, (_, index) =>
      opsAlertSchema.parse({
        id: communityFixtureId(4000 + index),
        kind: "manual_queue_backlog",
        severity: "warning",
        firstSeen: "2026-11-15T01:00:00Z",
        lastSeen: "2026-11-15T02:00:00Z",
        count: 1,
        details: { pendingCount: 60, limit: 50 },
        acknowledgedBy: null,
        acknowledgedAt: null,
      })
    )

    await page.route("**/api/v1/admin/alerts**", async (route: Route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: cappedItems }),
        })
        return
      }
      await route.continue()
    })

    await page.goto("/admin/thong-ke")
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText("99+")
    await expect(page.getByTestId("admin-alerts-count")).toContainText("200+")
    await expect(page.getByTestId("admin-alerts-count")).toContainText(
      "200 mục mới nhất"
    )

    runtime.assertClean()
  })

  test("handles GET 500 with ErrorState + retry recovery and PATCH 500 with error toast keeping item", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(adminCookies)
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [500] })

    const stubItem = createStubAlerts()[0]
    let failGet = true

    await page.route("**/api/v1/admin/alerts**", async (route: Route) => {
      const method = route.request().method()
      if (method === "GET") {
        if (failGet) {
          await route.fulfill({
            status: 500,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/internal",
              title: "Lỗi máy chủ nội bộ",
              status: 500,
              code: "INTERNAL",
              detail: "Không thể truy vấn cảnh báo vận hành lúc này.",
              requestId: "req-alerts-get-500",
            }),
          })
          return
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: [stubItem] }),
        })
        return
      }

      if (method === "PATCH") {
        await route.fulfill({
          status: 500,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/internal",
            title: "Lỗi máy chủ nội bộ",
            status: 500,
            code: "INTERNAL",
            detail: "Không thể xác nhận cảnh báo lúc này.",
            requestId: "req-alerts-patch-500",
          }),
        })
        return
      }

      await route.continue()
    })

    await page.goto("/admin/thong-ke")
    const alertsSection = page.getByTestId("admin-alerts-section")

    // GET 500 -> ErrorState inside alerts section, nav badge hidden silently (no toast).
    await expect(alertsSection.getByRole("alert")).toContainText(
      "Không thể truy vấn cảnh báo vận hành lúc này."
    )
    await expect(alertsSection.getByRole("alert")).toContainText(
      "req-alerts-get-500"
    )
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveCount(0)
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)

    // Retry recovers list.
    failGet = false
    await alertsSection.getByRole("button", { name: "Thử lại" }).click()
    const card = page.getByTestId(`ops-alert-${stubItem.id}`)
    await expect(card).toBeVisible()
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText("1")

    // PATCH 500 -> shows error toast and keeps alert card in the list.
    await card.getByRole("button", { name: /Đánh dấu đã xử lý/ }).click()
    await expect(
      page.getByText(/Không thể xác nhận cảnh báo lúc này\./).first()
    ).toBeVisible({ timeout: 5_000 })
    await expect(card).toBeVisible()
    await expect(page.getByTestId("admin-nav-alerts-badge")).toHaveText("1")

    runtime.assertClean()
  })
})
