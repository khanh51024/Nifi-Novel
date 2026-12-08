import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"

const SAMPLE_QR_DATA_URL =
  "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22120%22%20height%3D%22120%22%3E%3Crect%20width%3D%22120%22%20height%3D%22120%22%20fill%3D%22white%22%2F%3E%3Crect%20x%3D%2220%22%20y%3D%2220%22%20width%3D%2280%22%20height%3D%2280%22%20fill%3D%22black%22%2F%3E%3C%2Fsvg%3E"

const MOCK_FACTOR_ID = "80000000-0000-4000-8000-000000000002"
const MOCK_CHALLENGE_ID = "80000000-0000-4000-8000-000000000003"

async function trackRuntimeErrors(
  page: Page,
  options?: { allow401ResourceError?: boolean }
) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const cspReports: string[] = []

  page.on("console", (message) => {
    const text = message.text()
    if (text.includes("Content-Security-Policy") || text.includes("Content Security Policy")) {
      cspReports.push(text)
      return
    }
    if (
      options?.allow401ResourceError &&
      text.includes("status of 401")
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
    cspReports,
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

test.describe("Auth UI (P1-08)", () => {
  test("renders /dang-nhap across desktop and mobile without a11y or layout issues", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto("/dang-nhap?authError=invalid_link&next=//evil.example")

    await expect(
      page.getByRole("heading", { level: 1, name: "Đăng nhập Nifi Novel" })
    ).toBeVisible()
    await expect(
      page.getByText(/Liên kết xác minh hoặc đặt lại mật khẩu không hợp lệ/)
    ).toBeVisible()

    const googleLink = page.getByRole("link", { name: "Tiếp tục với Google" })
    await expect(googleLink).toHaveAttribute("href", "/auth/oauth/google")
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.goto("/dang-nhap?next=%2Fme%2Fbao-mat")
    await expect(
      page.getByRole("link", { name: "Tiếp tục với Google" })
    ).toHaveAttribute("href", "/auth/oauth/google?next=%2Fme%2Fbao-mat")

    await page.getByLabel("Email", { exact: true }).focus()
    await page.keyboard.type("keyboard@example.test")
    await page.keyboard.press("Tab")
    await expect(page.getByLabel("Mật khẩu", { exact: true })).toBeFocused()

    runtime.assertClean()
  })

  test("validates in Vietnamese, toggles password visibility, shows problem+json requestId, and reloads on sign-in", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page, {
      allow401ResourceError: true,
    })
    await page.goto("/dang-nhap?next=%2F")

    await page.getByRole("button", { name: "Đăng nhập" }).click()
    await expect(
      page.locator("#signin-email-error")
    ).toContainText("Vui lòng nhập địa chỉ email.")
    await expect(
      page.locator("#signin-password-error")
    ).toContainText("Vui lòng nhập mật khẩu.")
    await expect(page.getByLabel("Email", { exact: true })).toBeFocused()

    const passwordInput = page.getByLabel("Mật khẩu", { exact: true })
    await expect(passwordInput).toHaveAttribute("type", "password")
    await page.getByRole("button", { name: "Hiện mật khẩu" }).click()
    await expect(passwordInput).toHaveAttribute("type", "text")
    await page.getByRole("button", { name: "Ẩn mật khẩu" }).click()
    await expect(passwordInput).toHaveAttribute("type", "password")

    let attempt = 0
    await page.route("**/api/v1/auth/sign-in", async (route) => {
      attempt += 1
      const body = route.request().postDataJSON() as Record<string, unknown>
      expect(body.email).toBe("seed-reader@example.test")
      expect(body.password).toBe("NifiSeed-local-2026!")

      if (attempt === 1) {
        await route.fulfill({
          status: 401,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/unauthenticated",
            title: "Bạn cần đăng nhập để dùng chức năng này.",
            status: 401,
            code: "UNAUTHENTICATED",
            detail: "Không thể đăng nhập bằng thông tin đã nhập.",
            requestId: "req-auth-401-demo",
          }),
        })
        return
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    })

    await page.getByLabel("Email").fill("seed-reader@example.test")
    await passwordInput.fill("NifiSeed-local-2026!")
    await page.getByRole("button", { name: "Đăng nhập" }).click()

    await expect(
      page.getByText("Không thể đăng nhập bằng email và mật khẩu đã nhập.")
    ).toBeVisible()
    await expect(page.getByText("Mã yêu cầu: req-auth-401-demo")).toBeVisible()

    await Promise.all([
      page.waitForURL((url) => url.pathname === "/"),
      page.getByRole("button", { name: "Đăng nhập" }).click(),
    ])

    runtime.assertClean()
  })

  test("/dang-ky strips confirmPassword and shows neutral check-email notice", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    await page.goto("/dang-ky")
    await assertAccessible(page)

    await page.getByLabel("Email", { exact: true }).fill("new-user@example.test")
    await page.getByLabel("Mật khẩu", { exact: true }).fill("short")
    await page.getByLabel("Xác nhận mật khẩu", { exact: true }).fill("different")
    await page.getByRole("button", { name: "Tạo tài khoản" }).click()

    await expect(
      page.locator("#signup-password-error")
    ).toContainText("Mật khẩu cần ít nhất 8 ký tự.")
    await expect(
      page.locator("#signup-confirm-password-error")
    ).toContainText("Mật khẩu xác nhận chưa khớp.")

    let capturedBody: Record<string, unknown> | null = null
    await page.route("**/api/v1/auth/sign-up", async (route) => {
      capturedBody = route.request().postDataJSON() as Record<string, unknown>
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    })

    await page.getByLabel("Mật khẩu", { exact: true }).fill("NifiSeed-local-2026!")
    await page.getByLabel("Xác nhận mật khẩu", { exact: true }).fill("NifiSeed-local-2026!")
    await page.getByRole("button", { name: "Tạo tài khoản" }).click()

    await expect(page.getByText("Hãy kiểm tra hộp thư của bạn")).toBeVisible()
    expect(capturedBody).toEqual({
      email: "new-user@example.test",
      password: "NifiSeed-local-2026!",
    })
    expect(capturedBody).not.toHaveProperty("confirmPassword")

    runtime.assertClean()
  })

  test("/quen-mat-khau and /dat-lai-mat-khau handle neutral notice and fragment tokenHash", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)

    await page.goto("/quen-mat-khau")
    await assertAccessible(page)

    await page.route("**/api/v1/auth/password/forgot", async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        email: "seed-reader@example.test",
      })
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    })

    await page.getByLabel("Email").fill("seed-reader@example.test")
    await page.getByRole("button", { name: "Gửi liên kết đặt lại" }).click()
    await expect(page.getByText("Đã tiếp nhận yêu cầu")).toBeVisible()

    await page.goto("/dat-lai-mat-khau")
    await expect(
      page.getByText("Liên kết không hợp lệ hoặc đã hết hạn")
    ).toBeVisible()

    await page.goto("/dat-lai-mat-khau#tokenHash=recovery-token-123")
    await expect(page.getByLabel("Mật khẩu mới", { exact: true })).toBeVisible()
    await expect
      .poll(() => new URL(page.url()).hash)
      .toBe("")

    let resetPayload: Record<string, unknown> | null = null
    await page.route("**/api/v1/auth/password/reset", async (route) => {
      resetPayload = route.request().postDataJSON() as Record<string, unknown>
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    })

    await page.getByLabel("Mật khẩu mới", { exact: true }).fill("NewPassword-2026!")
    await page.getByLabel("Xác nhận mật khẩu", { exact: true }).fill("NewPassword-2026!")
    await page.getByRole("button", { name: "Cập nhật mật khẩu" }).click()

    await expect(page.getByText("Đã đặt lại mật khẩu")).toBeVisible()
    expect(resetPayload).toEqual({
      tokenHash: "recovery-token-123",
      password: "NewPassword-2026!",
    })
    expect(resetPayload).not.toHaveProperty("confirmPassword")

    runtime.assertClean()
  })

  test("/xac-minh-mfa redirects 401 to sign-in and verifies 6-digit TOTP", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page, {
      allow401ResourceError: true,
    })

    await page.route("**/api/v1/auth/mfa", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/unauthenticated",
          title: "Bạn cần đăng nhập để dùng chức năng này.",
          status: 401,
          code: "UNAUTHENTICATED",
          detail: "Bạn cần đăng nhập để dùng chức năng này.",
          requestId: "req-mfa-401",
        }),
      })
    })

    await Promise.all([
      page.waitForURL(
        (url) =>
          url.pathname === "/dang-nhap" &&
          url.searchParams.get("next") === "/xac-minh-mfa?next=%2F"
      ),
      page.goto("/xac-minh-mfa?next=%2F"),
    ])

    await page.unroute("**/api/v1/auth/mfa")
    await page.route("**/api/v1/auth/mfa", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          aal: "aal1",
          factors: [
            {
              id: MOCK_FACTOR_ID,
              friendlyName: "Google Authenticator",
              status: "verified",
            },
          ],
        }),
      })
    })

    await page.route("**/api/v1/auth/mfa/challenge", async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        factorId: MOCK_FACTOR_ID,
      })
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          challengeId: MOCK_CHALLENGE_ID,
          expiresAt: 1_900_000_000,
        }),
      })
    })

    await page.route("**/api/v1/auth/mfa/verify", async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        factorId: MOCK_FACTOR_ID,
        challengeId: MOCK_CHALLENGE_ID,
        code: "123456",
      })
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ aal: "aal2" }),
      })
    })

    await page.goto("/xac-minh-mfa?next=%2F")
    await expect(page.getByLabel("Mã xác thực 6 chữ số")).toBeVisible()
    await assertAccessible(page)

    await page.getByLabel("Mã xác thực 6 chữ số").fill("123456")
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/"),
      page.getByRole("button", { name: "Xác minh mã" }).click(),
    ])

    runtime.assertClean()
  })

  test("/me/bao-mat enrolls TOTP via img QR + secret and confirms sign-out-all dialog", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          profile: {
            id: "80000000-0000-4000-8000-000000000001",
            username: "seed_mod",
            displayName: "Kiểm duyệt viên",
            bio: null,
            avatarPath: null,
            publicFavorites: true,
            createdAt: "2026-12-08T00:00:00Z",
          },
          roles: ["reader", "moderator"],
          aal: "aal1",
          settings: {
            reader: {},
            voice: {},
            notify: {},
            showMature: false,
            updatedAt: "2026-12-08T00:00:00Z",
          },
        }),
      })
    })

    await page.route("**/api/v1/auth/mfa", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ aal: "aal1", factors: [] }),
      })
    })

    await page.route("**/api/v1/auth/mfa/enroll", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          factorId: MOCK_FACTOR_ID,
          qrCode: SAMPLE_QR_DATA_URL,
          secret: "JBSWY3DPEHPK3PXP",
          uri: "otpauth://totp/NifiNovel?secret=JBSWY3DPEHPK3PXP",
        }),
      })
    })

    await page.route("**/api/v1/me/sign-out-all", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    })

    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto("/me/bao-mat")

    await expect(
      page.getByRole("heading", { level: 1, name: "Bảo mật tài khoản" })
    ).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page
      .getByRole("button", { name: "Thiết lập ứng dụng xác thực (TOTP)" })
      .click()

    const qrImage = page.getByRole("img", {
      name: "Mã QR thiết lập ứng dụng xác thực TOTP cho Nifi Novel",
    })
    await expect(qrImage).toBeVisible()
    await expect(qrImage).toHaveAttribute("src", SAMPLE_QR_DATA_URL)
    await expect(page.getByText("JBSWY3DPEHPK3PXP")).toBeVisible()
    await assertNoHorizontalOverflow(page)

    await page
      .getByRole("button", { name: "Đăng xuất khỏi mọi thiết bị" })
      .click()
    await expect(
      page.getByRole("alertdialog", { name: "Đăng xuất khỏi mọi thiết bị?" })
    ).toBeVisible()
    await page.getByRole("button", { name: "Hủy" }).click()
    await expect(
      page.getByRole("alertdialog", { name: "Đăng xuất khỏi mọi thiết bị?" })
    ).toBeHidden()

    await page
      .getByRole("button", { name: "Đăng xuất khỏi mọi thiết bị" })
      .click()
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/dang-nhap"),
      page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Đăng xuất khỏi mọi thiết bị" })
        .click(),
    ])

    runtime.assertClean()
  })
})
