import { expect, type Page, test } from "@playwright/test"

import { stickerListFixture } from "../../src/lib/contracts/fixtures/community"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

const MAINTENANCE_BANNER_TITLE = "Hệ thống đang bảo trì"
const MAINTENANCE_BANNER_MESSAGE =
  "Bạn vẫn có thể đọc truyện bình thường; các thao tác gửi dữ liệu tạm thời bị khóa."
const MAINTENANCE_TOAST_MESSAGE =
  "Hệ thống đang bảo trì. Bạn vẫn đọc được truyện; thao tác ghi tạm thời bị khóa."

async function signInMaintenanceMember(
  page: Page,
  baseURL: string | undefined,
  projectName: string
) {
  const { origin } = resolveBaseOrigin(baseURL)
  const credentials = {
    headers: { Origin: origin },
    data: {
      email: `e2e-maintenance-${projectName}@example.test`,
      password: SEED_LOCAL_PASSWORD,
    },
  }
  let res = await page.request.post("/api/v1/auth/sign-in", credentials)
  if (res.status() === 401) {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
      new URL(origin).hostname
    )
    const signUpRes = await page.request.post("/api/v1/auth/sign-up", credentials)
    expect(signUpRes.ok()).toBe(true)
    res = await page.request.post("/api/v1/auth/sign-in", credentials)
  }
  expect(res.ok()).toBe(true)
}

async function stubPublicConfig(
  page: Page,
  flags: { maintenance: boolean; giphy: boolean }
) {
  await page.route("**/api/v1/config/public", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(flags),
    })
  })
}

test.describe("P6-08 — Bảo trì & cờ GIF", () => {
  test("hiện banner bảo trì không thể đóng trên nhiều trang, đạt a11y và không tràn ngang", async ({
    page,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)
    await stubPublicConfig(page, { maintenance: true, giphy: true })

    await page.goto("/")

    const banner = page
      .locator('[role="status"]')
      .filter({ hasText: MAINTENANCE_BANNER_TITLE })
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(MAINTENANCE_BANNER_MESSAGE)
    await expect(banner.getByRole("button", { name: "Đóng" })).toHaveCount(0)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Nifi Novel/)

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await expect(banner).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 1280, height: 800 })
    }

    await page.goto("/tim-kiem")
    const searchBanner = page
      .locator('[role="status"]')
      .filter({ hasText: MAINTENANCE_BANNER_TITLE })
    await expect(searchBanner).toBeVisible()
    await expect(searchBanner).toContainText(MAINTENANCE_BANNER_MESSAGE)
    await expect(
      searchBanner.getByRole("button", { name: "Đóng" })
    ).toHaveCount(0)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Tìm kiếm/)
    runtime.assertClean()
  })

  test("lỗi 503 MAINTENANCE khi gửi bình luận hiện toast riêng và hoàn tác lạc quan", async ({
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [503] })
    await signInMaintenanceMember(page, baseURL, testInfo.project.name)

    await stubPublicConfig(page, { maintenance: true, giphy: true })

    await page.route("**/api/v1/comments?*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], nextCursor: null }),
      })
    })

    await page.route("**/api/v1/comments", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 503,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/maintenance",
          title: MAINTENANCE_BANNER_TITLE,
          status: 503,
          code: "MAINTENANCE",
          detail: MAINTENANCE_TOAST_MESSAGE,
          requestId: "req-e2e-maint-503",
        }),
      })
    })

    await page.goto(`/truyen/${CATALOG_E2E_DATA.vietnameseNovel.slug}`)

    const banner = page
      .locator('[role="status"]')
      .filter({ hasText: MAINTENANCE_BANNER_TITLE })
    await expect(banner).toBeVisible()

    const commentsSection = page.locator("#comments-section")
    await commentsSection.scrollIntoViewIfNeeded()
    await expect(
      commentsSection.getByText("Chưa có bình luận nào")
    ).toBeVisible()

    const draftText = "Thử gửi bình luận khi hệ thống đang bảo trì"
    const textarea = commentsSection.getByLabel("Viết bình luận")
    await expect(textarea).toBeVisible()
    await textarea.fill(draftText)
    await expect(textarea).toHaveValue(draftText)

    await commentsSection
      .getByRole("button", { name: "Gửi bình luận" })
      .click()

    const toast = page
      .locator('[data-sonner-toast]:not([data-removed="true"])')
      .filter({ hasText: MAINTENANCE_TOAST_MESSAGE })
    await expect(toast).toBeVisible()
    await expect(toast.getByRole("button", { name: "Thử lại" })).toHaveCount(0)

    await expect(
      commentsSection.locator("article").filter({ hasText: draftText })
    ).toHaveCount(0)
    await expect(textarea).toHaveValue(draftText)

    runtime.assertClean()
  })

  test("cờ giphy=false ẩn nút GIF và tab GIF dù có NEXT_PUBLIC_GIPHY_KEY", async ({
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)
    await signInMaintenanceMember(page, baseURL, testInfo.project.name)

    await stubPublicConfig(page, { maintenance: false, giphy: false })

    await page.route("**/api/v1/comments?*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], nextCursor: null }),
      })
    })

    await page.route("**/api/v1/stickers", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(stickerListFixture),
      })
    })

    await page.route(
      "**/storage/v1/object/public/stickers/**",
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "image/webp",
          body: Buffer.from("invalid-webp-for-fallback-test"),
        })
      }
    )

    await page.goto(`/truyen/${CATALOG_E2E_DATA.vietnameseNovel.slug}`)

    const commentsSection = page.locator("#comments-section")
    await commentsSection.scrollIntoViewIfNeeded()
    await expect(
      commentsSection.getByText("Chưa có bình luận nào")
    ).toBeVisible()
    await expect(commentsSection.getByLabel("Viết bình luận")).toBeVisible()

    // Banner bảo trì không xuất hiện khi maintenance=false.
    await expect(
      page
        .locator('[role="status"]')
        .filter({ hasText: MAINTENANCE_BANNER_TITLE })
    ).toHaveCount(0)

    // Nút Chèn GIF bị ẩn khi giphy=false.
    await expect(
      commentsSection.getByRole("button", { name: "Chèn GIF" })
    ).toHaveCount(0)

    // Mở bộ chọn Nhãn dán: không có tab GIF hay tablist.
    const stickerButton = commentsSection.getByRole("button", {
      name: "Chèn nhãn dán",
    })
    await expect(stickerButton).toBeVisible()
    await stickerButton.click()

    const popover = page.locator('[data-slot="popover-content"]')
    await expect(popover).toBeVisible()
    await expect(popover.getByText("Nhãn dán", { exact: true })).toBeVisible()
    await expect(popover.getByRole("tab", { name: "GIF" })).toHaveCount(0)
    await expect(popover.getByRole("tablist")).toHaveCount(0)

    await page.keyboard.press("Escape")
    await expect(popover).toHaveCount(0)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Ga dưới mái mưa/)
    runtime.assertClean()
  })
})
