import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"

import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"

const SEED_READER_EMAIL = "seed-reader@example.test"
const SEED_PASSWORD = "NifiSeed-local-2026!"

async function trackRuntimeErrors(page: Page) {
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

test.describe("Rankings page & session header (P2-09)", () => {
  test("renders /xep-hang, switches ranking types across desktop and mobile, handles invalid type and empty featured state", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto("/xep-hang")

    await expect(
      page.getByRole("heading", { level: 1, name: "Bảng xếp hạng" })
    ).toBeVisible()
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/xep-hang$/
    )

    const typeNav = page.getByRole("navigation", {
      name: "Chọn loại bảng xếp hạng",
    })
    const trendingLink = typeNav.getByRole("link", { name: "Thịnh hành" })
    await expect(trendingLink).toHaveAttribute("aria-current", "page")

    const rankedList = page.locator("main ol")
    await expect(rankedList).toBeVisible()
    await expect(rankedList.locator("li").first()).toContainText("Hạng 1")
    await expect(
      rankedList.getByRole("link", { name: CATALOG_E2E_DATA.featuredNovel.title })
    ).toBeVisible()

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // Switch through ranking tabs and confirm URL + content updates.
    await typeNav.getByRole("link", { name: "Xem nhiều 7 ngày" }).click()
    await page.waitForURL(
      (url) =>
        url.pathname === "/xep-hang" &&
        url.searchParams.get("type") === "views7d"
    )
    await expect(
      typeNav.getByRole("link", { name: "Xem nhiều 7 ngày" })
    ).toHaveAttribute("aria-current", "page")
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/xep-hang$/
    )
    await expect(rankedList.locator("li").first()).toContainText("Hạng 1")

    await typeNav.getByRole("link", { name: "Yêu thích nhiều" }).click()
    await page.waitForURL(
      (url) =>
        url.pathname === "/xep-hang" &&
        url.searchParams.get("type") === "favorites"
    )
    await expect(rankedList.locator("li").first()).toContainText("Hạng 1")

    await typeNav.getByRole("link", { name: "Đánh giá cao" }).click()
    await page.waitForURL(
      (url) =>
        url.pathname === "/xep-hang" && url.searchParams.get("type") === "rating"
    )
    await expect(rankedList.locator("li").first()).toContainText("Hạng 1")

    // Featured has no pinned novels in seed -> EmptyState with action back to trending.
    await typeNav.getByRole("link", { name: "Truyện nổi bật" }).click()
    await page.waitForURL(
      (url) =>
        url.pathname === "/xep-hang" &&
        url.searchParams.get("type") === "featured"
    )
    await expect(
      page.getByRole("heading", {
        level: 3,
        name: "Chưa có truyện trong bảng xếp hạng này",
      })
    ).toBeVisible()
    await assertAccessible(page)

    await page.getByRole("link", { name: "Xem bảng Thịnh hành" }).click()
    await page.waitForURL(
      (url) => url.pathname === "/xep-hang" && url.search === ""
    )
    await expect(trendingLink).toHaveAttribute("aria-current", "page")

    // Invalid ?type= falls back to trending with canonical /xep-hang and noindex absent.
    await page.goto("/xep-hang?type=khong-hop-le")
    await expect(trendingLink).toHaveAttribute("aria-current", "page")
    await expect(rankedList.locator("li").first()).toContainText("Hạng 1")
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/xep-hang$/
    )

    // Mobile 375px: Select switches ranking type and updates URL + list cleanly.
    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    const mobileSelect = page.locator("#rankings-type-select")
    await expect(mobileSelect).toBeVisible()
    await mobileSelect.click()
    await page.getByRole("option", { name: "Yêu thích nhiều" }).click()
    await page.waitForURL(
      (url) =>
        url.pathname === "/xep-hang" &&
        url.searchParams.get("type") === "favorites"
    )
    await expect(rankedList.locator("li").first()).toContainText("Hạng 1")
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    runtime.assertClean()
  })

  test("header shows guest sign-in, authenticated member menu for seed-reader, and signs out back to guest", async ({
    page,
  }, testInfo) => {
    const origin = new URL(testInfo.project.use.baseURL ?? "http://localhost:3000").origin
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto("/")

    const header = page.getByRole("banner")
    await expect(header.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute(
      "href",
      "/dang-nhap"
    )
    await expect(
      header.getByRole("button", { name: "Menu tài khoản" })
    ).toHaveCount(0)
    await expect(page.locator('a[href="/me/thong-bao"]')).toHaveCount(0)

    // Sign in as seed-reader via API and verify header updates on reload/navigation.
    const signInRes = await page.request.post("/api/v1/auth/sign-in", {
      headers: { Origin: origin },
      data: { email: SEED_READER_EMAIL, password: SEED_PASSWORD },
    })
    expect(signInRes.ok()).toBe(true)

    await page.goto("/xep-hang")
    await expect(header.getByRole("link", { name: "Đăng nhập" })).toHaveCount(0)
    const accountTrigger = header.getByRole("button", {
      name: "Menu tài khoản",
    })
    await expect(accountTrigger).toBeVisible()
    await assertAccessible(page)

    // Check mobile drawer when signed in (375px).
    await page.setViewportSize({ width: 375, height: 812 })
    await header.getByRole("button", { name: "Mở menu điều hướng" }).click()
    const memberDrawer = page.getByRole("dialog")
    await expect(
      memberDrawer.getByRole("link", { name: "Lịch sử đọc" })
    ).toHaveAttribute("href", "/me/lich-su")
    await expect(
      memberDrawer.getByRole("button", { name: "Đăng xuất" })
    ).toBeVisible()
    await expect(memberDrawer).toHaveCSS("opacity", "1")
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)
    await page.keyboard.press("Escape")
    await expect(memberDrawer).toBeHidden()

    await page.setViewportSize({ width: 1280, height: 720 })
    await accountTrigger.click()
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible()
    for (const [label, href] of [
      ["Lịch sử đọc", "/me/lich-su"],
      ["Yêu thích", "/me/yeu-thich"],
      ["Dấu trang", "/me/dau-trang"],
      ["Cài đặt đọc", "/me/cai-dat/giao-dien-doc"],
      ["Bảo mật", "/me/bao-mat"],
    ]) {
      await expect(menu.getByRole("menuitem", { name: label })).toHaveAttribute(
        "href",
        href
      )
    }

    // Seed a guest sync sessionStorage marker to confirm sign-out clears it before redirect.
    await page.evaluate(() => {
      window.sessionStorage.setItem("nifinovel:guest-history-sync:test", "1")
    })

    const signOutPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/auth/sign-out") &&
        response.request().method() === "POST"
    )
    await menu.getByRole("menuitem", { name: "Đăng xuất" }).click()
    const signOutResponse = await signOutPromise
    expect(signOutResponse.status()).toBe(200)

    await page.waitForURL((url) => url.pathname === "/")
    await expect(header.getByRole("link", { name: "Đăng nhập" })).toBeVisible()
    await expect(
      header.getByRole("button", { name: "Menu tài khoản" })
    ).toHaveCount(0)

    const remainingSyncFlag = await page.evaluate(() =>
      window.sessionStorage.getItem("nifinovel:guest-history-sync:test")
    )
    expect(remainingSyncFlag).toBeNull()

    // Mobile drawer check for member + guest at 375px.
    await page.setViewportSize({ width: 375, height: 812 })
    await header.getByRole("button", { name: "Mở menu điều hướng" }).click()
    const drawer = page.getByRole("dialog")
    await expect(drawer.getByRole("link", { name: "Đăng nhập" })).toBeVisible()
    await expect(drawer.locator('a[href="/me/thong-bao"]')).toHaveCount(0)
    await expect(drawer).toHaveCSS("opacity", "1")
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    runtime.assertClean()
  })
})
