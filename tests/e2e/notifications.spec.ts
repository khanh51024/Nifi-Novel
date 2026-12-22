import { expect, test, type Page } from "@playwright/test"

import {
  announcementFixtures,
  notificationFixtures,
} from "../../src/lib/contracts/fixtures/notifications"
import {
  notificationPageSchema,
  type Notification,
} from "../../src/lib/contracts/notifications"
import { appealInputSchema } from "../../src/lib/schemas/moderation"
import { markReadInputSchema } from "../../src/lib/schemas/notifications"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

function resolveBaseOrigin(baseURL: string | undefined): string {
  const url = new URL(baseURL ?? "http://localhost:3000")
  return url.origin
}

async function signInNotificationMember(
  page: Page,
  baseURL: string | undefined,
  email: string
) {
  const origin = resolveBaseOrigin(baseURL)
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
    new URL(origin).hostname
  )
  const credentials = {
    headers: { Origin: origin },
    data: { email, password: SEED_LOCAL_PASSWORD },
  }
  let res = await page.request.post("/api/v1/auth/sign-in", credentials)
  if (res.status() === 401) {
    const signUpRes = await page.request.post("/api/v1/auth/sign-up", credentials)
    if (!signUpRes.ok()) return { ok: false, origin }
    res = await page.request.post("/api/v1/auth/sign-in", credentials)
  }
  return { ok: res.ok(), origin }
}

async function dismissToasts(page: Page) {
  const closeButtons = page.locator(
    'section[aria-label*="Notifications"] button[aria-label="Close toast"]'
  )
  const count = await closeButtons.count()
  for (let i = 0; i < count; i++) {
    await closeButtons
      .first()
      .click()
      .catch(() => {})
  }
  // Axe đo màu sai khi toast còn đang mờ dần, nên chờ toast biến mất hẳn.
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
}

function createNotificationStubState(options?: {
  novelSlug?: string
  novelTitle?: string
  overrideUnreadCount?: number
}) {
  const novelSlug = options?.novelSlug ?? CATALOG_E2E_DATA.featuredNovel.slug
  const novelTitle = options?.novelTitle ?? CATALOG_E2E_DATA.featuredNovel.title

  const items: Notification[] = notificationFixtures.map((entry) => ({
    ...entry,
    novel: entry.novel
      ? { ...entry.novel, slug: novelSlug, title: novelTitle }
      : null,
  }))

  let forceNextList429 = false
  let forceNextRead500 = false
  let appealStatus: 201 | 409 = 409
  let overrideUnreadCount = options?.overrideUnreadCount ?? null
  let unreadRequests = 0

  const getUnreadCount = () => {
    if (overrideUnreadCount !== null) return overrideUnreadCount
    return items.filter((item) => item.readAt === null).length
  }

  return {
    items,
    setForceNextList429(value: boolean) {
      forceNextList429 = value
    },
    setForceNextRead500(value: boolean) {
      forceNextRead500 = value
    },
    setAppealStatus(status: 201 | 409) {
      appealStatus = status
    },
    setOverrideUnreadCount(value: number | null) {
      overrideUnreadCount = value
    },
    getUnreadRequests() {
      return unreadRequests
    },
    async installRoutes(page: Page) {
      await page.route("**/api/v1/announcements", async (route) => {
        const safeAnnouncements = [
          announcementFixtures[0],
          {
            ...announcementFixtures[1],
            body: 'Thư viện bảo trì <script>alert("xss")</script> lúc 23:00.',
          },
        ]
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(safeAnnouncements),
        })
      })

      await page.route("**/api/v1/me/notifications/unread-count", async (route) => {
        unreadRequests += 1
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ count: getUnreadCount() }),
        })
      })

      await page.route("**/api/v1/me/notifications/read", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue()
          return
        }
        const parsed = markReadInputSchema.parse(route.request().postDataJSON())
        if (forceNextRead500) {
          forceNextRead500 = false
          await route.fulfill({
            status: 500,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/internal",
              title: "Lỗi hệ thống",
              status: 500,
              code: "INTERNAL",
              requestId: "req-e2e-read-500",
            }),
          })
          return
        }

        const nowIso = new Date().toISOString()
        let updated = 0
        if ("all" in parsed) {
          for (const item of items) {
            if (item.readAt === null) {
              item.readAt = nowIso
              updated += 1
            }
          }
          overrideUnreadCount = null
        } else {
          const targetIds = new Set(parsed.ids)
          for (const item of items) {
            if (targetIds.has(item.id) && item.readAt === null) {
              item.readAt = nowIso
              updated += 1
            }
          }
          if (overrideUnreadCount !== null) {
            overrideUnreadCount = Math.max(0, overrideUnreadCount - updated)
          }
        }

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ updated }),
        })
      })

      await page.route("**/api/v1/me/notifications?*", async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue()
          return
        }
        if (forceNextList429) {
          forceNextList429 = false
          await route.fulfill({
            status: 429,
            headers: { "Retry-After": "45" },
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/rate-limited",
              title: "Quá nhiều yêu cầu",
              status: 429,
              code: "RATE_LIMITED",
              retryAfter: 45,
              requestId: "req-e2e-notif-429",
            }),
          })
          return
        }

        const url = new URL(route.request().url())
        const type = url.searchParams.get("type") ?? undefined
        const unreadOnly = url.searchParams.get("unreadOnly") === "true"
        const cursor = url.searchParams.get("cursor") ?? undefined
        const limit = Number(url.searchParams.get("limit") ?? "20")

        const filtered = items.filter(
          (item) =>
            (type === undefined || item.type === type) &&
            (!unreadOnly || item.readAt === null)
        )
        const startIdx = cursor
          ? filtered.findIndex((item) => `notif-${item.id}` === cursor) + 1
          : 0
        const pageItems = filtered.slice(startIdx, startIdx + limit)
        const nextCursor =
          startIdx + pageItems.length < filtered.length && pageItems.length > 0
            ? `notif-${pageItems.at(-1)!.id}`
            : null

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            notificationPageSchema.parse({ items: pageItems, nextCursor })
          ),
        })
      })

      await page.route("**/api/v1/moderation/*/appeal", async (route) => {
        appealInputSchema.parse(route.request().postDataJSON())
        if (appealStatus === 409) {
          await route.fulfill({
            status: 409,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/conflict",
              title: "Đã kháng nghị",
              status: 409,
              code: "VALIDATION_FAILED",
              detail: "Bạn đã gửi yêu cầu xem lại cho quyết định này rồi.",
              requestId: "req-e2e-appeal-409",
            }),
          })
          return
        }
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ queueId: "40000000-0000-4000-8000-000000000999" }),
        })
      })
    },
  }
}

test.describe("Notifications, Bell, Settings Tab & System Banners (P4-08)", () => {
  test("guest sees system banners, persists dismiss in localStorage, never calls unread-count, and redirects from /me/thong-bao", async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(60_000)

    const runtime = await trackRuntimeErrors(page)
    let unreadCalled = false
    await page.route("**/api/v1/me/notifications/unread-count", async (route) => {
      unreadCalled = true
      await route.abort()
    })

    const stub = createNotificationStubState()
    await page.route("**/api/v1/announcements", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          announcementFixtures[0],
          {
            ...announcementFixtures[1],
            body: 'Thư viện bảo trì <script>alert("xss")</script> lúc 23:00.',
          },
        ]),
      })
    })
    void stub

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 720 })
    }

    await page.goto("/")

    // Guest must NOT see notification bell or trigger unread-count.
    await expect(page.locator('a[href="/me/thong-bao"]')).toHaveCount(0)
    expect(unreadCalled).toBe(false)

    // System banners render as plain text (literal <script>, no injected script nodes).
    const bannerRegion = page.getByRole("region", { name: "Thông báo hệ thống" })
    await expect(bannerRegion).toBeVisible()
    await expect(bannerRegion.getByText("Lịch đăng tuần này")).toBeVisible()
    await expect(
      bannerRegion.getByText(
        'Thư viện bảo trì <script>alert("xss")</script> lúc 23:00.'
      )
    ).toBeVisible()
    await expect(bannerRegion.locator("script")).toHaveCount(0)

    // Dismiss the warning banner -> hidden immediately and stays hidden after reload.
    const warningBanner = bannerRegion
      .getByRole("status")
      .filter({ hasText: "Bảo trì thư viện" })
    await warningBanner.getByRole("button", { name: "Đóng" }).click()
    await expect(warningBanner).toHaveCount(0)

    await page.reload()
    await expect(bannerRegion.getByText("Lịch đăng tuần này")).toBeVisible()
    await expect(bannerRegion.getByText("Bảo trì thư viện")).toHaveCount(0)

    await assertNoHorizontalOverflow(page)
    if (browserName !== "firefox") {
      await assertAccessible(page)
    }

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      if (browserName !== "firefox") {
        await assertAccessible(page)
      }
      await page.setViewportSize({ width: 1280, height: 720 })
    }

    // Guest visiting /me/thong-bao redirects to /dang-nhap.
    await page.goto("/me/thong-bao")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fme%2Fthong-bao/)

    expect(unreadCalled).toBe(false)
    runtime.assertClean()
  })

  test("member uses header bell (99+ cap), filters, 429 retry, 409 appeal, mark-read, navigation fallback on /read error, and mark-all-read", async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(60_000)

    const auth = await signInNotificationMember(
      page,
      testInfo.project.use.baseURL,
      `e2e-notif-${testInfo.project.name}@example.test`
    )
    test.skip(!auth.ok, "Local Supabase auth is not running/seeded")

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [409, 429, 500],
    })
    const { featuredNovel } = CATALOG_E2E_DATA

    const stub = createNotificationStubState({
      novelSlug: featuredNovel.slug,
      novelTitle: featuredNovel.title,
      overrideUnreadCount: 125,
    })
    stub.setForceNextList429(true)
    await stub.installRoutes(page)
    await page.route("**/api/v1/comments?*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], nextCursor: null }),
      })
    })

    try {
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      // 1. Header bell displays "99+" when unread count > 99.
      await page.goto("/")
      const bellOver99 = page
        .getByRole("banner")
        .getByRole("link", { name: "Thông báo, hơn 99 chưa đọc" })
      await expect(bellOver99).toBeVisible()
      await expect(bellOver99).toContainText("99+")

      // Reset override so real stub count (10 unread) is shown on /me/thong-bao after reload.
      stub.setOverrideUnreadCount(null)
      await page.goto("/me/thong-bao")

      const bellLink = page
        .getByRole("banner")
        .getByRole("link", { name: /Thông báo/ })
      await expect(bellLink).toHaveAttribute(
        "aria-label",
        "Thông báo, 10 chưa đọc"
      )

      // 2. 429 RATE_LIMITED displays retry UI without auto-retry; Retry loads list cleanly.
      await expect(
        page.getByText(/Bạn thao tác hơi nhanh, vui lòng thử lại sau 45 giây/)
      ).toBeVisible()
      await page.getByRole("button", { name: "Thử lại" }).click()

      const listRegion = page.getByRole("region", {
        name: "Danh sách thông báo",
      })
      await expect(listRegion).toBeVisible()

      // Verify grouped copy & structured moderation/warning wording.
      await expect(
        listRegion.getByText(/vừa có 3 chương mới/)
      ).toBeVisible()
      await expect(
        listRegion.getByText(/Trạm Cuối và 3 người khác đã thả biểu cảm/)
      ).toBeVisible()
      await expect(
        listRegion.getByText(/Lý do: Cần bổ sung nguồn\./)
      ).toBeVisible()

      // 3. Filter by type ("Kết quả kiểm duyệt") + appeal 409 switches to "Đã gửi yêu cầu xem lại".
      await page.getByLabel("Lọc theo loại thông báo").click()
      await page
        .getByRole("option", { name: "Kết quả kiểm duyệt" })
        .click()
      await expect(
        listRegion.getByRole("article")
      ).toHaveCount(2)

      const modArticle = listRegion
        .locator("article")
        .filter({ hasText: "Cần bổ sung nguồn." })
      await modArticle.getByRole("button", { name: "Yêu cầu xem lại" }).click()
      const appealDialog = page.getByRole("dialog", {
        name: "Yêu cầu xem xét lại quyết định kiểm duyệt",
      })
      await expect(appealDialog).toBeVisible()
      await appealDialog
        .getByLabel(/Lý do yêu cầu xem lại/)
        .fill("Tôi đã bổ sung đầy đủ thông tin nguồn.")
      await appealDialog
        .getByRole("button", { name: "Gửi yêu cầu xem lại" })
        .click()
      await expect(appealDialog).toBeHidden()
      await expect(
        modArticle.getByText("Đã gửi yêu cầu xem lại")
      ).toBeVisible()

      // Toggle "Chỉ chưa đọc" on a read-only type -> empty filtered state + "Xóa bộ lọc".
      await page.getByLabel("Lọc theo loại thông báo").click()
      await page.getByRole("option", { name: "Yêu cầu tác giả" }).click()
      await page.getByRole("switch", { name: "Chỉ chưa đọc" }).click()
      await expect(
        page.getByText("Không có thông báo khớp bộ lọc")
      ).toBeVisible()
      await page.getByRole("button", { name: "Xóa bộ lọc" }).click()
      await expect(listRegion.getByRole("article")).toHaveCount(12)

      // 4. Mark single unread notification read -> header bell decrements 10 -> 9.
      const warningArticle = listRegion
        .locator("article")
        .filter({ hasText: "Vui lòng tránh tiết lộ nội dung." })
      await warningArticle
        .getByRole("button", { name: "Đánh dấu thông báo này là đã đọc" })
        .click()
      await expect(bellLink).toHaveAttribute(
        "aria-label",
        "Thông báo, 9 chưa đọc"
      )
      await expect(warningArticle).toHaveAttribute("data-unread", "false")

      // 5. Clicking a notification without target URL stays on /me/thong-bao and only marks read.
      const mutedArticle = listRegion
        .locator("article")
        .filter({ hasText: "Bình luận lặp." })
      await mutedArticle.locator("button").first().click()
      await expect(page).toHaveURL(/\/me\/thong-bao$/)
      await expect(bellLink).toHaveAttribute(
        "aria-label",
        "Thông báo, 8 chưa đọc"
      )

      // 6. Clicking a notification with target navigates EVEN if POST /read returns 500.
      stub.setForceNextRead500(true)
      const replyArticle = listRegion
        .locator("article")
        .filter({ hasText: "đã trả lời bình luận của bạn" })
      await replyArticle.locator("button").first().click()
      await expect(page).toHaveURL(
        new RegExp(`/truyen/${featuredNovel.slug}#comment-`)
      )
      await expect(
        page.locator("#comments-section").getByText("Chưa có bình luận nào")
      ).toBeVisible()

      // 7. Return to /me/thong-bao and click "Đánh dấu tất cả đã đọc" -> bell count becomes 0.
      await page.goto("/me/thong-bao")
      await expect(listRegion).toBeVisible()
      await page
        .getByRole("button", { name: "Đánh dấu tất cả đã đọc" })
        .click()
      await expect(bellLink).toHaveAttribute(
        "aria-label",
        "Thông báo, chưa có thông báo mới"
      )

      // Toast có thể hiện sau khi chuông đổi số; chờ nó xuất hiện rồi mới đóng.
      await expect(
        page.getByText("Đã đánh dấu tất cả thông báo là đã đọc.")
      ).toBeVisible()
      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      if (browserName !== "firefox") {
        await assertAccessible(page)
      }

      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
        await assertNoHorizontalOverflow(page)
        if (browserName !== "firefox") {
          await assertAccessible(page)
        }
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      runtime.assertClean()
    } finally {
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })

  test("integrates with live P4-07 notifications, announcements, and settings APIs (preserving showMature & reader settings)", async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== "chromium",
      "Run live DB write integration once on Chromium"
    )
    test.setTimeout(60_000)

    const uniqueTag = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`
    const auth = await signInNotificationMember(
      page,
      testInfo.project.use.baseURL,
      `e2e-notif-live-${uniqueTag}@example.test`
    )
    test.skip(!auth.ok, "Local Supabase auth is not running/seeded")

    const runtime = await trackRuntimeErrors(page)

    try {
      // Enable showMature=true + custom reader fontSize=22 before editing notification prefs.
      const initSettingsRes = await page.request.put("/api/v1/me/settings", {
        headers: {
          Origin: auth.origin,
          "X-Age-Confirmed": "true",
        },
        data: {
          showMature: true,
          reader: {
            theme: "system",
            backgroundColor: "#ffffff",
            textColor: "#171717",
            fontFamily: "serif",
            fontSize: 22,
            lineHeight: 1.8,
            paragraphSpacing: 1,
            contentWidth: "medium",
            textAlign: "left",
            readingMode: "scroll",
            displayLanguage: "translation",
            indentFirstLine: false,
            keepAwake: "while-listening",
          },
        },
      })
      expect(initSettingsRes.ok()).toBe(true)

      await page.setViewportSize({ width: 1280, height: 720 })

      // 1. Live /me/cai-dat/thong-bao: toggle newChapter OFF -> 200 OK without requiring X-Age-Confirmed.
      await page.goto("/me/cai-dat/thong-bao")
      await expect(
        page.getByRole("heading", { name: "Cài đặt thông báo" })
      ).toBeVisible()

      const newChapterSwitch = page.getByRole("switch", {
        name: "Chương mới từ truyện yêu thích",
      })
      await expect(newChapterSwitch).toHaveAttribute("aria-checked", "true")

      const saveResPromise = page.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/me/settings") &&
          res.request().method() === "PUT"
      )
      await newChapterSwitch.click()
      const saveRes = await saveResPromise
      expect(saveRes.status()).toBe(200)

      // Verify reload preserves newChapter=false AND did not wipe reader.fontSize or showMature.
      await page.reload()
      await expect(
        page.getByRole("switch", { name: "Chương mới từ truyện yêu thích" })
      ).toHaveAttribute("aria-checked", "false")
      await expect(
        page.getByRole("switch", { name: "Trả lời bình luận" })
      ).toHaveAttribute("aria-checked", "true")

      const persistedSettingsRes = await page.request.get("/api/v1/me/settings")
      expect(persistedSettingsRes.ok()).toBe(true)
      const persistedSettings = (await persistedSettingsRes.json()) as {
        reader: { fontSize: number }
        showMature: boolean
      }
      expect(persistedSettings.reader.fontSize).toBe(22)
      expect(persistedSettings.showMature).toBe(true)

      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      await page.setViewportSize({ width: 1280, height: 720 })

      // 2. Live seeded announcements & live /me/thong-bao empty state.
      await page.goto("/")
      const bannerRegion = page.getByRole("region", {
        name: "Thông báo hệ thống",
      })
      await expect(bannerRegion.getByText("Lịch đăng tuần này")).toBeVisible()
      await expect(bannerRegion.getByText("Bảo trì thư viện")).toBeVisible()

      const infoBanner = bannerRegion
        .getByRole("status")
        .filter({ hasText: "Lịch đăng tuần này" })
      await infoBanner.getByRole("button", { name: "Đóng" }).click()
      await page.reload()
      await expect(bannerRegion.getByText("Lịch đăng tuần này")).toHaveCount(0)
      await expect(bannerRegion.getByText("Bảo trì thư viện")).toBeVisible()

      await page.goto("/me/thong-bao")
      await expect(
        page.getByRole("heading", { level: 1, name: "Thông báo" })
      ).toBeVisible()
      await expect(
        page.getByText("Bạn chưa có thông báo nào")
      ).toBeVisible()

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      runtime.assertClean()
    } finally {
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })
})
