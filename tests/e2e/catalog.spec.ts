import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"

import { GUEST_HISTORY_KEY } from "../../src/lib/history/guest-history"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"

async function trackRuntimeErrors(
  page: Page,
  options?: { allowStatuses?: number[] }
) {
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
    if (
      options?.allowStatuses?.some((status) =>
        text.includes(`status of ${status}`)
      )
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

test.describe("Catalog UI (P2-03)", () => {
  test("renders home page sections, guest continue-reading, and passes layout/a11y at 1280px and 375px", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto("/")

    await expect(
      page.getByRole("heading", { level: 1 })
    ).toBeVisible()

    const header = page.getByRole("banner")
    await expect(
      header.getByRole("link", { name: "Bảng xếp hạng" })
    ).toHaveAttribute("href", "/xep-hang")
    await expect(header.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute(
      "href",
      "/dang-nhap"
    )
    await expect(page.locator('a[href="/me/thong-bao"]')).toHaveCount(0)

    for (const headingName of [
      "Mới cập nhật",
      "Xem nhiều 7 ngày",
      "Thịnh hành",
      "Khám phá theo thể loại",
    ]) {
      await expect(
        page.getByRole("heading", { level: 2, name: headingName })
      ).toBeVisible()
    }

    await expect(
      page.getByRole("link", { name: CATALOG_E2E_DATA.featuredNovel.title }).first()
    ).toBeVisible()

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.evaluate(
      ({ storageKey, featured }) => {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify([
            {
              novelId: featured.id,
              chapterId: featured.firstChapter.id,
              paragraphIndex: 2,
              percent: 0.42,
              clientTs: "2026-12-08T10:00:00Z",
              novel: {
                id: featured.id,
                slug: featured.slug,
                title: featured.title,
                coverUrl: null,
              },
              chapter: {
                number: featured.firstChapter.number,
                title: featured.firstChapter.title,
              },
            },
          ])
        )
      },
      {
        storageKey: GUEST_HISTORY_KEY,
        featured: CATALOG_E2E_DATA.featuredNovel,
      }
    )

    await page.reload()
    await expect(
      page.getByRole("heading", { level: 2, name: "Đọc tiếp" })
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: `Đọc tiếp ${CATALOG_E2E_DATA.featuredNovel.title}`,
      })
    ).toHaveAttribute(
      "href",
      `/truyen/${CATALOG_E2E_DATA.featuredNovel.slug}/chuong-${CATALOG_E2E_DATA.featuredNovel.firstChapter.number}`
    )

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.setViewportSize({ width: 1280, height: 720 })
    await header.getByRole("link", { name: "Bảng xếp hạng" }).click()
    await page.waitForURL((url) => url.pathname === "/xep-hang")
    await expect(
      page.getByRole("heading", { level: 1, name: "Bảng xếp hạng" })
    ).toBeVisible()

    runtime.assertClean()
  })

  test("syncs search filters to URL, handles empty state, and navigates filters via keyboard", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)

    const { vietnameseNovel, emptySearchQuery } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`/tim-kiem?q=${encodeURIComponent(vietnameseNovel.searchKeyword)}`)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/tim-kiem$/
    )
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)

    await page.goto("/tim-kiem")

    await expect(
      page.getByRole("heading", { level: 1, name: "Tìm kiếm & lọc truyện" })
    ).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    const searchInput = page.getByRole("searchbox", {
      name: "Tìm kiếm theo tên truyện hoặc tên gốc",
    })
    await expect(searchInput).toHaveAttribute("maxlength", "200")

    await searchInput.focus()
    await searchInput.fill(vietnameseNovel.searchKeyword)
    await page.waitForURL(
      (url) => url.searchParams.get("q") === vietnameseNovel.searchKeyword
    )
    await expect(
      page.getByRole("link", { name: vietnameseNovel.title })
    ).toBeVisible()

    // Keyboard tab through sort and filter controls.
    await searchInput.focus()
    await page.keyboard.press("Tab")
    await page.keyboard.press("Tab")
    await expect(page.locator("#catalog-sort-select")).toBeFocused()

    await page.getByLabel(vietnameseNovel.genreName).check()
    await page.waitForURL((url) =>
      (url.searchParams.get("genres") ?? "").includes(vietnameseNovel.genreSlug)
    )

    await page.getByRole("switch", { name: "Có tiếng Việt" }).click()
    await page.waitForURL((url) => url.searchParams.get("viOnly") === "true")

    const sortTrigger = page.locator("#catalog-sort-select")
    await sortTrigger.click()
    const favoritesOption = page.getByRole("option", { name: "Yêu thích nhiều" })
    await expect(favoritesOption).toBeVisible()
    await favoritesOption.click()
    await page.waitForURL((url) => url.searchParams.get("sort") === "favorites")

    // Empty state + clear filters.
    await searchInput.fill(emptySearchQuery)
    await page.waitForURL(
      (url) => url.searchParams.get("q") === emptySearchQuery
    )
    await expect(
      page.getByRole("heading", { level: 3, name: "Không có truyện phù hợp" })
    ).toBeVisible()

    await page.getByRole("link", { name: "Xóa bộ lọc" }).click()
    await page.waitForURL((url) => url.pathname === "/tim-kiem" && url.search === "")

    // Mobile filter sheet on 375px.
    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await page.getByRole("button", { name: "Bộ lọc" }).click()
    await expect(
      page.getByRole("dialog", { name: "Bộ lọc tìm kiếm" })
    ).toBeVisible()
    await page.getByRole("button", { name: "Áp dụng bộ lọc" }).click()
    await expect(
      page.getByRole("dialog", { name: "Bộ lọc tìm kiếm" })
    ).toBeHidden()
    await assertAccessible(page)

    runtime.assertClean()
  })

  test("handles load-more via GET /api/v1/novels, 404 graceful hide, and 429 retry", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [404, 429],
    })

    // 1. Success load more with mocked page 2 response.
    await page.route("**/api/v1/novels*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: "20000000-0000-4000-8000-000000000099",
              slug: "truyen-tai-them-mau",
              title: "Truyện tải thêm mẫu",
              titleOriginal: "Sample Loaded Novel",
              coverUrl: null,
              genres: ["fantasy"],
              status: "ongoing",
              sourceLang: "en",
              chapterCount: 45,
              favoriteCount: 120,
              ratingAvg: 4.8,
              isMature: false,
              hasVietnamese: true,
              updatedAt: "2026-12-08T10:00:00Z",
            },
          ],
          nextCursor: null,
        }),
      })
    })

    await page.goto("/tim-kiem?limit=4")
    const loadMoreButton = page.getByRole("button", { name: "Tải thêm truyện" })
    await expect(loadMoreButton).toBeVisible()
    await loadMoreButton.click()
    await expect(
      page.getByRole("link", { name: "Truyện tải thêm mẫu" })
    ).toBeVisible()
    await expect(loadMoreButton).toBeHidden()

    // 2. 404 hides load-more silently without red error alert.
    await page.unroute("**/api/v1/novels*")
    await page.route("**/api/v1/novels*", async (route) => {
      await route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
    })

    await page.goto("/tim-kiem?limit=4")
    await page.getByRole("button", { name: "Tải thêm truyện" }).click()
    await expect(
      page.getByRole("button", { name: "Tải thêm truyện" })
    ).toBeHidden()
    await expect(
      page.getByRole("heading", { name: "Không thể tải nội dung" })
    ).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Thử lại" })).toHaveCount(0)

    // 3. 429 RATE_LIMITED shows problem message + retry button and recovers.
    let attempt = 0
    await page.unroute("**/api/v1/novels*")
    await page.route("**/api/v1/novels*", async (route) => {
      attempt += 1
      if (attempt === 1) {
        await route.fulfill({
          status: 429,
          headers: { "Retry-After": "15" },
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/rate-limited",
            title: "Thao tác quá nhanh",
            status: 429,
            code: "RATE_LIMITED",
            requestId: "req-catalog-429",
          }),
        })
        return
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: "20000000-0000-4000-8000-000000000098",
              slug: "truyen-sau-thu-lai",
              title: "Truyện sau khi thử lại",
              titleOriginal: null,
              coverUrl: null,
              genres: ["tien-hiep"],
              status: "completed",
              sourceLang: "vi",
              chapterCount: 80,
              favoriteCount: 250,
              ratingAvg: 4.5,
              isMature: false,
              hasVietnamese: true,
              updatedAt: "2026-12-08T10:00:00Z",
            },
          ],
          nextCursor: null,
        }),
      })
    })

    await page.goto("/tim-kiem?limit=4")
    await page.getByRole("button", { name: "Tải thêm truyện" }).click()
    await expect(
      page.getByText("Bạn thao tác hơi nhanh, vui lòng thử lại sau 15 giây.")
    ).toBeVisible()
    await page.getByRole("button", { name: "Thử lại" }).click()
    await expect(
      page.getByRole("link", { name: "Truyện sau khi thử lại" })
    ).toBeVisible()

    runtime.assertClean()
  })

  test("renders genre page, updates sub-filter URL, and handles missing genre 404", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { genrePage } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`/the-loai/${genrePage.slug}`)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`/the-loai/${genrePage.slug}$`)
    )
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `Truyện thể loại ${genrePage.name}`,
      })
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: genrePage.sampleNovelTitle })
    ).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.getByRole("switch", { name: "Có tiếng Việt" }).click()
    await page.waitForURL(
      (url) =>
        url.pathname === `/the-loai/${genrePage.slug}` &&
        url.searchParams.get("viOnly") === "true" &&
        !url.searchParams.has("genres")
    )

    const missingResponse = await page.goto(`/the-loai/${genrePage.missingSlug}`)
    expect(missingResponse).not.toBeNull()
    await expect(
      page.getByRole("heading", { level: 1, name: "Không tìm thấy thể loại này" })
    ).toBeVisible()
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)
    await assertAccessible(page)

    runtime.assertClean()
  })
})
