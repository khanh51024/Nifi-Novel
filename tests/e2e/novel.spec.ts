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

test.describe("Novel detail UI (P2-04)", () => {
  test("renders novel detail, JSON-LD Book, guest continue reading, view beacon, and switches TOC ranges", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [404],
    })
    const { featuredNovel } = CATALOG_E2E_DATA

    let viewRecorded = false
    await page.route(`**/api/v1/novels/${featuredNovel.id}/view`, async (route) => {
      viewRecorded = true
      await route.fulfill({
        status: 204,
        body: "",
      })
    })

    await page.route(
      `**/api/v1/novels/${featuredNovel.slug}/chapters*`,
      async (route) => {
        const requestUrl = new URL(route.request().url())
        const from = Number(requestUrl.searchParams.get("from") ?? "101")
        const to = Number(requestUrl.searchParams.get("to") ?? "200")
        const items = Array.from({ length: to - from + 1 }, (_, index) => {
          const number = from + index
          return {
            id: `20000000-0000-4001-8000-${String(1000 + number).padStart(12, "0")}`,
            number,
            label: null,
            volume: Math.floor((number - 1) / 100) + 1,
            title: `Chương ${number}`,
            publishedAt: "2026-12-01T09:00:00Z",
          }
        })

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items,
            total: featuredNovel.chapterCount,
            from,
            to,
          }),
        })
      }
    )

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`/truyen/${featuredNovel.slug}`)

    await expect(
      page.getByRole("heading", { level: 1, name: featuredNovel.title })
    ).toBeVisible()
    await expect(page.getByText(featuredNovel.titleOriginal)).toBeVisible()
    await expect(
      page.getByRole("link", { name: featuredNovel.authorName })
    ).toHaveAttribute(
      "href",
      `/tim-kiem?author=${encodeURIComponent(featuredNovel.authorName)}`
    )
    await expect(
      page.locator('link[rel="canonical"]')
    ).toHaveAttribute("href", new RegExp(`/truyen/${featuredNovel.slug}$`))

    // Validate JSON-LD Book schema.
    const jsonLdRaw = await page
      .locator('script[type="application/ld+json"]')
      .first()
      .textContent()
    expect(jsonLdRaw).toBeTruthy()
    const parsedJsonLd = JSON.parse(jsonLdRaw!) as Record<string, unknown>
    expect(parsedJsonLd["@type"]).toBe("Book")
    expect(parsedJsonLd.name).toBe(featuredNovel.title)

    await expect.poll(() => viewRecorded).toBe(true)

    // Verify Read from start & guest Favorite redirect.
    await expect(
      page.getByRole("link", { name: "Đọc từ đầu" })
    ).toHaveAttribute(
      "href",
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    await expect(
      page.getByRole("link", { name: /Yêu thích/ })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(`/truyen/${featuredNovel.slug}`)}`
    )

    // Initial TOC range (1-100) + keyboard switch to range 101-200.
    await expect(
      page.getByRole("link", { name: new RegExp(featuredNovel.firstChapter.title) })
    ).toBeVisible()

    const firstRangeTab = page.getByRole("tab", { name: "Chương 1 – 100" })
    const secondRangeTab = page.getByRole("tab", { name: "Chương 101 – 200" })
    await firstRangeTab.focus()
    await page.keyboard.press("ArrowRight")
    await expect(secondRangeTab).toBeFocused()
    await expect(
      page.getByRole("link", { name: "Chương 101" })
    ).toBeVisible()

    // Jump to chapter 150 via form.
    await page.getByLabel("Đến chương số").fill("150")
    await page.getByRole("button", { name: "Đi tới" }).click()
    await expect(page.getByRole("link", { name: "Chương 150" })).toBeFocused()

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // Guest reading history updates CTA to "Đọc tiếp".
    await page.evaluate(
      ({ storageKey, featured }) => {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify([
            {
              novelId: featured.id,
              chapterId: featured.firstChapter.id,
              paragraphIndex: 1,
              percent: 0.5,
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
      { storageKey: GUEST_HISTORY_KEY, featured: featuredNovel }
    )
    await page.reload()
    await expect(
      page.getByRole("link", {
        name: `Đọc tiếp · Chương ${featuredNovel.firstChapter.number}`,
      })
    ).toHaveAttribute(
      "href",
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    runtime.assertClean()
  })

  test("handles old slug redirect, gone novel, 18+ mature gate, and missing slug 404", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel, novelLifecycle } = CATALOG_E2E_DATA

    // Old slug permanently redirects to canonical slug.
    await page.goto(`/truyen/${novelLifecycle.oldRedirectSlug}`)
    await page.waitForURL(
      (url) => url.pathname === `/truyen/${featuredNovel.slug}`
    )

    // Gone novel (410 UI + noindex).
    await page.goto(`/truyen/${novelLifecycle.goneSlug}`)
    await expect(
      page.getByRole("heading", { level: 1, name: "Truyện không còn tồn tại" })
    ).toBeVisible()
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)
    await assertAccessible(page)

    // 18+ MatureGate for guests (noindex + sign-in link, no novel content/JSON-LD).
    await page.goto(`/truyen/${novelLifecycle.matureSlug}`)
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Nội dung dành cho độc giả đủ 18 tuổi",
      })
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: "Đăng nhập để xem" })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(`/truyen/${novelLifecycle.matureSlug}`)}`
    )
    await expect(
      page.locator('script[type="application/ld+json"]')
    ).toHaveCount(0)
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)
    await assertAccessible(page)

    // Missing slug renders not-found UI + noindex.
    await page.goto(`/truyen/${novelLifecycle.missingSlug}`)
    await expect(
      page.getByRole("heading", { level: 1, name: "Không tìm thấy truyện này" })
    ).toBeVisible()
    await expect(
      page.locator('meta[name="robots"]').first()
    ).toHaveAttribute("content", /noindex/)
    await assertAccessible(page)

    runtime.assertClean()
  })
})
