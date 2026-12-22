import { expect, test } from "@playwright/test"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"

test("trang đọc vẫn nguyên khi chunk Toaster tải lúc rảnh bị hỏng", async ({ page }) => {
  let aborted = 0
  await page.route("**/_next/static/chunks/**/*.js*", async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (body.includes("data-sonner-toaster")) {
      aborted += 1
      await route.abort("failed")
      return
    }
    await route.fulfill({ response, body })
  })

  const { slug, firstChapter } = CATALOG_E2E_DATA.vietnameseNovel
  await page.goto(`/truyen/${slug}/chuong-${firstChapter.number}`)
  const paragraph = page.getByText(firstChapter.paragraph0)
  await expect(paragraph).toBeVisible()

  await expect.poll(() => aborted, { timeout: 15_000 }).toBeGreaterThan(0)
  // Cho React kịp xử lý lỗi tải chunk trước khi kiểm tra trang còn nguyên.
  await page.waitForTimeout(500)
  await expect(paragraph).toBeVisible()
  await expect(page.getByRole("banner")).toBeVisible()
})
