import { expect, test, type Page } from "@playwright/test"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { getStaffCookies, signInLocal } from "./fixtures/staff-session"
import { waitForHydratedReader } from "./helpers/reading-flow"

const { featuredNovel } = CATALOG_E2E_DATA
const novelPath = `/truyen/${featuredNovel.slug}`

test.describe("CSP production", () => {
  test.skip(!process.env.E2E_PROD, "Kiểm tra CSP và SRI của bản production.")

  const violationsByPage = new WeakMap<Page, string[]>()

  test.beforeEach(async ({ page }) => {
    const violations: string[] = []
    violationsByPage.set(page, violations)
    await page.exposeFunction("recordCspViolation", (violation: string) => {
      violations.push(violation)
    })
    await page.addInitScript(() => {
      const testWindow = window as typeof window & {
        recordCspViolation?: (violation: string) => Promise<void>
      }
      document.addEventListener("securitypolicyviolation", (event) => {
        void testWindow.recordCspViolation?.(`${event.disposition}: ${event.effectiveDirective} blocked ${event.blockedURI}`)
      })
    })
    page.on("console", (message) => {
      const text = message.text()
      if (/(?:content[- ]security[- ]policy|violates.*(?:script-src|style-src|connect-src))/i.test(text)) {
        violations.push(text)
      }
    })
  })

  test.afterEach(async ({ page }) => {
    expect(violationsByPage.get(page)).toEqual([])
  })

  async function openDocument(page: Page, path: string) {
    const response = await page.goto(path)
    if (!response) throw new Error(`Không có phản hồi tài liệu cho ${path}`)
    expect(response.status(), path).toBe(200)
    const headers = await response.allHeaders()
    expect(headers["content-security-policy-report-only"]).toBeUndefined()
    const scriptSrc = headers["content-security-policy"]?.split("; ").find((directive) =>
      directive.startsWith("script-src ")
    )
    expect(scriptSrc).toContain("'strict-dynamic'")
    expect(scriptSrc).not.toContain("'unsafe-inline'")
    const nonce = scriptSrc?.match(/'nonce-([^']+)'/)?.[1]
    expect(nonce).toBeTruthy()
    await expect.poll(() => page.evaluate(() =>
      Array.from(document.scripts).find((script) => script.textContent?.includes("self.__next_f.push"))?.nonce
    )).toBe(nonce)
    await expect(page.locator("html")).toHaveAttribute("data-theme", /^(light|dark|sepia)$/)
  }

  test("trang chủ, xếp hạng, tìm kiếm, pháp lý và JSON-LD của truyện", async ({ page }) => {
    for (const path of ["/", "/xep-hang", "/tim-kiem?q=h%E1%BA%A3i", "/dieu-khoan", novelPath]) {
      await openDocument(page, path)
      await expect(page.getByRole("main")).toBeVisible()
    }
    const jsonLd = await page.locator('script[type="application/ld+json"]').textContent()
    expect(JSON.parse(jsonLd ?? "")).toMatchObject({ "@type": "Book", name: featuredNovel.title })
    await expect(page.locator('script[src][integrity^="sha256-"]').first()).toBeAttached()
  })

  test("kiểu của bộ lọc Radix khi mở từ trang tìm kiếm", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openDocument(page, "/tim-kiem")
    await page.getByRole("combobox").first().click()
    await expect(page.getByRole("listbox")).toBeVisible()
  })

  test("đăng nhập khi Turnstile tắt", async ({ page }) => {
    await openDocument(page, "/dang-nhap")
    await expect(page.getByRole("heading", { name: "Đăng nhập Nifi Novel" })).toBeVisible()
    await expect(page.locator('script[src*="challenges.cloudflare.com"]')).toHaveCount(0)
  })

  test("đọc chương, mở TTS và nhận bản dịch NDJSON mock", async ({ page, baseURL }) => {
    const { thirdChapter } = featuredNovel
    expect((await signInLocal(page, baseURL, "seed-reader@example.test")).ok).toBe(true)
    await page.addInitScript(() => {
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: {
          getVoices: () => [],
          addEventListener() {},
          removeEventListener() {},
          cancel() {},
        },
      })
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        configurable: true,
        value: class {},
      })
    })
    await page.route(`**/api/v1/me/progress/${featuredNovel.id}`, async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      await route.fulfill({ status: 204 })
    })
    const translatedText = "Bản dịch kiểm tra chính sách CSP."
    await page.route(`**/api/v1/chapters/${thirdChapter.id}/translations`, async (route) => {
      const events = [
        { type: "meta", translationId: thirdChapter.id, status: "started", totalParagraphs: 3, nextIndex: 0, stale: false },
        { type: "title", text: "Ghi chép ngày 3" },
        ...Array.from({ length: 3 }, (_, index) => ({ type: "paragraph", index, text: translatedText })),
        { type: "done", translationId: thirdChapter.id },
      ]
      await route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: events.map((event) => JSON.stringify(event)).join("\n") + "\n",
      })
    })
    await openDocument(page, `${novelPath}/chuong-${thirdChapter.number}`)
    const reader = await waitForHydratedReader(page)
    await reader.getByRole("button", { name: "Nghe đọc", exact: true }).click()
    await expect(page.getByRole("region", { name: "Trình phát giọng đọc" })).toBeVisible()
    await reader.getByRole("button", { name: "Dịch sang tiếng Việt" }).click()
    await expect(reader.locator('[data-paragraph-index="0"][data-reader-part="translation"]'))
      .toHaveText(translatedText)
  })

  test("bình luận và tải dữ liệu bộ chọn emoji", async ({ page, baseURL }) => {
    expect((await signInLocal(page, baseURL, "seed-reader@example.test")).ok).toBe(true)
    await page.route("https://cdn.jsdelivr.net/npm/emojibase-data**", async (route) => {
      const messages = {
        groups: [{ order: 0, key: "smileys-emotion", message: "mặt cười & cảm xúc" }],
        subgroups: [{ order: 0, key: "face-smiling", message: "mặt cười" }],
        skinTones: [],
      }
      const emoji = [{ emoji: "😀", label: "mặt cười toe toét", group: 0, subgroup: 0, version: 1 }]
      const isMessages = new URL(route.request().url()).pathname.endsWith("/messages.json")
      await route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*", ETag: '"csp-emoji"' },
        contentType: "application/json",
        body: route.request().method() === "HEAD" ? "" : JSON.stringify(isMessages ? messages : emoji),
      })
    })
    await openDocument(page, novelPath)
    // The comments bundle loads when the section comes near the viewport.
    await page.locator("#comments-section").scrollIntoViewIfNeeded()
    await page.getByRole("button", { name: "Chèn emoji" }).first().click()
    await expect(page.getByRole("gridcell", { name: /mặt cười toe toét/i })).toBeVisible()
  })

  test("studio và me với phiên đã đăng nhập", async ({ page, baseURL }) => {
    expect((await signInLocal(page, baseURL, "seed-author@example.test")).ok).toBe(true)
    await openDocument(page, "/studio")
    await expect(page).toHaveTitle(/Studio|Truyện của tôi/i)
    // There is no index page for /me.
    await openDocument(page, "/me/lich-su")
    await expect(page.getByRole("heading", { name: "Lịch sử đọc", exact: true })).toBeVisible()
  })

  for (const { path, email, heading } of [
    { path: "/mod", email: "seed-moderator@example.test", heading: /hàng chờ kiểm duyệt/i },
    { path: "/admin", email: "seed-admin@example.test", heading: /quản trị người dùng/i },
  ]) {
    test(`${path} với phiên staff aal2`, async ({ page, context, browser, baseURL }) => {
      test.setTimeout(90_000)
      const staff = await getStaffCookies(browser, baseURL, email)
      if (!staff.ok) throw new Error(staff.reason)
      await context.addCookies(staff.cookies)
      if (path === "/admin") {
        await page.goto(path)
        await expect(page).toHaveURL(/\/admin\/nguoi-dung$/)
        await openDocument(page, "/admin/nguoi-dung")
      } else {
        await openDocument(page, path)
      }
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible()
    })
  }
})
