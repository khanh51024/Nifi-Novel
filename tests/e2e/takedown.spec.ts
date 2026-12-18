import { expect, test } from "@playwright/test"

import { communityFixtureId } from "../../src/lib/contracts/fixtures/community"
import { takedownCreatedSchema } from "../../src/lib/contracts/takedown"
import { takedownInputSchema } from "../../src/lib/schemas/takedown"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

async function dismissToasts(page: import("@playwright/test").Page) {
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

test.describe("UI-27 Copyright Takedown Request (/ban-quyen/yeu-cau-go)", () => {
  test("guest navigates from /ban-quyen, validates fields & truth checkbox, submits strict payload, and sees private confirmation", async ({
    page,
    baseURL,
  }) => {
    const { origin } = resolveBaseOrigin(baseURL)
    const runtime = await trackRuntimeErrors(page)
    const receivedPayloads: Array<Record<string, unknown>> = []

    await page.route("**/api/v1/takedown-requests", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue()
        return
      }
      const raw = route.request().postDataJSON() as Record<string, unknown>
      receivedPayloads.push(raw)
      takedownInputSchema.parse(raw)
      const created = takedownCreatedSchema.parse({
        id: communityFixtureId(3399),
      })
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify(created),
      })
    })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/ban-quyen")

    // Old pending banner is gone and CTA link navigates to /ban-quyen/yeu-cau-go
    await expect(page.getByText(/sẽ được tích hợp ở giai đoạn tiếp theo/)).toHaveCount(0)
    const ctaLink = page.getByRole("link", { name: "Gửi yêu cầu gỡ bản quyền" })
    await expect(ctaLink).toBeVisible()
    await ctaLink.click()
    await page.waitForURL("**/ban-quyen/yeu-cau-go")

    await expect(
      page.getByRole("heading", {
        name: "Yêu cầu gỡ nội dung vi phạm bản quyền",
        level: 1,
      })
    ).toBeVisible()
    await expect(page.locator('form[data-hydrated="true"]')).toBeVisible()

    // Public route must NOT attach noindex
    const robotsLocator = page.locator('meta[name="robots"]')
    if ((await robotsLocator.count()) > 0) {
      const robotsMeta = await robotsLocator.first().getAttribute("content")
      expect(robotsMeta ?? "").not.toContain("noindex")
    }

    const submitButton = page.getByRole("button", {
      name: "Gửi yêu cầu gỡ nội dung",
    })

    // 1. Empty submit is blocked and focuses first invalid field
    await submitButton.click()
    await expect(page.locator("#takedown-name")).toBeFocused()
    expect(receivedPayloads).toHaveLength(0)

    // 2. Foreign origin URL & too-short description & missing truthConfirmed are blocked
    const submittedName = "Trần Minh Quân"
    const submittedEmail = "quyen.tac.gia@example.invalid"
    const validTargetUrl = `${origin}/truyen/ga-dem/chuong-1`
    const submittedDescription =
      "Tôi là chủ sở hữu bản quyền tác phẩm gốc đã đăng ký bản quyền năm 2024 và đề nghị gỡ bỏ bản sao trái phép."

    await page.getByLabel(/Họ và tên/).fill(submittedName)
    await page.getByLabel(/Email liên hệ/).fill(submittedEmail)
    await page
      .getByLabel(/Đường dẫn nội dung trên Nifi Novel/)
      .fill("https://khac-mien.example/truyen/ga-dem")
    await page.getByLabel(/Mô tả quyền sở hữu/).fill("Mô tả quá ngắn")

    await submitButton.click()
    await expect(
      page.getByText(/Đường dẫn phải có dạng/).first()
    ).toBeVisible()
    await expect(
      page.getByText(/Vui lòng mô tả ít nhất 20 ký tự/).first()
    ).toBeVisible()
    await expect(
      page
        .getByText(
          "Bạn cần tích xác nhận cam kết thông tin đúng sự thật trước khi gửi."
        )
        .first()
    ).toBeVisible()
    expect(receivedPayloads).toHaveLength(0)

    // 3. Fix URL and description, keep truthConfirmed unchecked -> still blocked
    await page
      .getByLabel(/Đường dẫn nội dung trên Nifi Novel/)
      .fill(validTargetUrl)
    await page.getByLabel(/Mô tả quyền sở hữu/).fill(submittedDescription)
    await submitButton.click()
    await expect(
      page
        .getByText(
          "Bạn cần tích xác nhận cam kết thông tin đúng sự thật trước khi gửi."
        )
        .first()
    ).toBeVisible()
    expect(receivedPayloads).toHaveLength(0)

    // Check accessibility & layout before submitting (1280px & 375px)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Yêu cầu gỡ nội dung vi phạm bản quyền/)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Yêu cầu gỡ nội dung vi phạm bản quyền/)
    await page.setViewportSize({ width: 1280, height: 800 })

    // 4. Check truth confirmation via keyboard Space and submit
    const truthCheckbox = page.locator("#takedown-truth-confirmed")
    await truthCheckbox.focus()
    await page.keyboard.press("Space")
    await expect(truthCheckbox).toBeChecked()

    await submitButton.click()

    const confirmHeading = page.getByRole("heading", {
      name: "Đã tiếp nhận yêu cầu gỡ nội dung",
      level: 2,
    })
    await expect(confirmHeading).toBeVisible()
    await expect(confirmHeading).toBeFocused()

    // Strict payload verification
    expect(receivedPayloads).toHaveLength(1)
    expect(receivedPayloads[0]).toEqual({
      name: submittedName,
      email: submittedEmail,
      url: validTargetUrl,
      novelId: null,
      description: submittedDescription,
      truthConfirmed: true,
      turnstileToken: "",
    })

    // Privacy: submitted data must NOT be echoed back on confirmation screen
    const bodyText = await page.locator("body").innerText()
    expect(bodyText).not.toContain(submittedName)
    expect(bodyText).not.toContain(submittedEmail)
    expect(bodyText).not.toContain(validTargetUrl)
    expect(bodyText).not.toContain(submittedDescription)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Yêu cầu gỡ nội dung vi phạm bản quyền/)
    runtime.assertClean()
  })

  test("handles 403 Turnstile error and 429 daily limit cleanly on desktop and 375px", async ({
    page,
    baseURL,
  }) => {
    const { origin } = resolveBaseOrigin(baseURL)
    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 429],
    })

    let attempt = 0
    await page.route("**/api/v1/takedown-requests", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue()
        return
      }
      attempt += 1
      if (attempt === 1) {
        await route.fulfill({
          status: 403,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/forbidden",
            title: "Xác minh bảo mật thất bại",
            status: 403,
            code: "FORBIDDEN",
            detail: "Turnstile verification failed.",
            requestId: "req-td-403",
          }),
        })
        return
      }
      if (attempt === 2) {
        await route.fulfill({
          status: 429,
          contentType: "application/problem+json",
          headers: { "Retry-After": "3600" },
          body: JSON.stringify({
            type: "/errors/rate-limited",
            title: "Quá giới hạn yêu cầu",
            status: 429,
            code: "RATE_LIMITED",
            retryAfter: 3600,
            requestId: "req-td-429",
          }),
        })
        return
      }
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ id: communityFixtureId(3398) }),
      })
    })

    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto("/ban-quyen/yeu-cau-go")
    await expect(page.locator('form[data-hydrated="true"]')).toBeVisible()

    await page.getByLabel(/Họ và tên/).fill("Lê Thị Hoa")
    await page.getByLabel(/Email liên hệ/).fill("hoa.banquyen@example.invalid")
    await page
      .getByLabel(/Đường dẫn nội dung trên Nifi Novel/)
      .fill(`${origin}/truyen/ga-dem`)
    await page
      .getByLabel(/Mô tả quyền sở hữu/)
      .fill(
        "Tác phẩm này do nhà xuất bản chúng tôi nắm bản quyền độc quyền tiếng Việt từ năm 2023."
      )
    await page.locator("#takedown-truth-confirmed").click()

    const submitButton = page.getByRole("button", {
      name: "Gửi yêu cầu gỡ nội dung",
    })

    // Attempt 1 -> 403 Turnstile
    await submitButton.click()
    await expect(
      page
        .getByText(/Xác minh bảo mật chưa hợp lệ hoặc đã hết hạn/)
        .first()
    ).toBeVisible()
    await dismissToasts(page)
    await expect(
      page
        .locator("main")
        .getByText(/Xác minh bảo mật chưa hợp lệ hoặc đã hết hạn/)
        .first()
    ).toBeVisible()

    // Attempt 2 -> 429 Rate limited
    await submitButton.click()
    await expect(
      page.getByText("Bạn đã gửi quá số yêu cầu hôm nay").first()
    ).toBeVisible()
    await dismissToasts(page)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Yêu cầu gỡ nội dung vi phạm bản quyền/)

    // Attempt 3 -> 202 success
    await submitButton.click()
    await expect(
      page.getByRole("heading", {
        name: "Đã tiếp nhận yêu cầu gỡ nội dung",
        level: 2,
      })
    ).toBeVisible()

    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })
})
