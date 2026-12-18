import { createHmac } from "node:crypto"
import { expect, test, type Cookie, type Page, type Route } from "@playwright/test"

import type {
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaStatusResponse,
} from "../../src/lib/contracts/account"
import {
  communityFixtureId,
  communityFixtureTime,
  communityUserFixtures,
} from "../../src/lib/contracts/fixtures/community"
import {
  modReportFixtures,
  modUserProfileFixture,
  queueFixtures,
} from "../../src/lib/contracts/fixtures/moderation"
import { studioChapterDetailSchema } from "../../src/lib/contracts/studio"
import type {
  ModReport,
  ModUserProfile,
  QueueItem,
} from "../../src/lib/contracts/moderation"
import {
  banInputSchema,
  commentVisibilityInputSchema,
  muteInputSchema,
  queueDecisionInputSchema,
  reportDecisionInputSchema,
  warnInputSchema,
} from "../../src/lib/schemas/moderation"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

const TINY_GIF_BYTES = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
)

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, "")
  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

function generateTotp(secret: string, timeMs: number = Date.now()): string {
  const key = decodeBase32(secret)
  const counter = BigInt(Math.floor(timeMs / 30_000))
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(counter, 0)
  const digest = createHmac("sha1", key).update(counterBuf).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(binary % 1_000_000).padStart(6, "0")
}

function resolveBaseOrigin(baseURL: string | undefined): string {
  return new URL(baseURL ?? "http://localhost:3000").origin
}

async function signInLocal(
  page: Page,
  baseURL: string | undefined,
  email: string,
  options?: { allowSignUp?: boolean }
) {
  const origin = resolveBaseOrigin(baseURL)
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
    new URL(origin).hostname
  )
  const headers = { Origin: origin }
  const data = { email, password: SEED_LOCAL_PASSWORD }

  let res = await page.request.post("/api/v1/auth/sign-in", { headers, data })
  if (res.status() === 401 && options?.allowSignUp) {
    const signUp = await page.request.post("/api/v1/auth/sign-up", {
      headers,
      data,
    })
    if (!signUp.ok()) {
      return { ok: false, origin }
    }
    res = await page.request.post("/api/v1/auth/sign-in", { headers, data })
  }
  return { ok: res.ok(), origin }
}

async function elevateSessionToAal2(
  page: Page,
  origin: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const headers = { Origin: origin }
  const statusRes = await page.request.get("/api/v1/auth/mfa")
  if (!statusRes.ok()) {
    return {
      ok: false,
      reason: `Không lấy được trạng thái MFA (${statusRes.status()}).`,
    }
  }
  const mfaStatus = (await statusRes.json()) as MfaStatusResponse
  if (mfaStatus.aal === "aal2") {
    return { ok: true }
  }
  if (mfaStatus.factors.some((factor) => factor.status === "verified")) {
    return {
      ok: false,
      reason:
        "Tài khoản đã có factor MFA đã xác minh từ trước — không có secret để tự tính TOTP.",
    }
  }

  const enrollRes = await page.request.post("/api/v1/auth/mfa/enroll", {
    headers,
    data: {},
  })
  if (!enrollRes.ok()) {
    return {
      ok: false,
      reason: `Không thể tạo factor TOTP (${enrollRes.status()}).`,
    }
  }
  const enrolled = (await enrollRes.json()) as MfaEnrollResponse

  const challengeRes = await page.request.post("/api/v1/auth/mfa/challenge", {
    headers,
    data: { factorId: enrolled.factorId },
  })
  if (!challengeRes.ok()) {
    return {
      ok: false,
      reason: `Không thể tạo challenge MFA (${challengeRes.status()}).`,
    }
  }
  const challenge = (await challengeRes.json()) as MfaChallengeResponse

  const code = generateTotp(enrolled.secret)
  const verifyRes = await page.request.post("/api/v1/auth/mfa/verify", {
    headers,
    data: {
      factorId: enrolled.factorId,
      challengeId: challenge.challengeId,
      code,
    },
  })
  if (!verifyRes.ok()) {
    return {
      ok: false,
      reason: `Xác minh TOTP thất bại (${verifyRes.status()}).`,
    }
  }
  return { ok: true }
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
}

async function stubExternalMedia(page: Page) {
  await page.route("https://media*.giphy.com/**", async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/gif",
      body: TINY_GIF_BYTES,
    })
  })
}

test.describe("Moderation access control (guest & reader)", () => {
  test("guest is redirected to sign-in and aal2 reader sees friendly 403 on all /mod routes", async ({
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)

    // Keep global banner requests fast/deterministic so rapid WebKit navigations do not abort in-flight fetches.
    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    // 1. Guest -> /dang-nhap?next=%2Fmod
    await page.goto("/mod")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fmod/)

    await page.goto("/mod/bao-cao")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fmod%2Fbao-cao/)

    // 2. Register disposable reader account
    const readerEmail = `e2e-mod-reader-${testInfo.project.name}-${Date.now()}@example.test`
    const signedIn = await signInLocal(page, baseURL, readerEmail, {
      allowSignUp: true,
    })
    expect(signedIn.ok).toBe(true)

    // At aal1, proxy redirects /mod -> /xac-minh-mfa
    await page.goto("/mod")
    await expect(page).toHaveURL(/\/xac-minh-mfa\?next=%2Fmod/)

    // Elevate disposable reader to aal2 so request passes proxy.ts and hits layout/page role check
    const elevated = await elevateSessionToAal2(page, signedIn.origin)
    expect(elevated.ok).toBe(true)

    for (const modPath of [
      "/mod",
      "/mod/bao-cao",
      `/mod/nguoi-dung/${modUserProfileFixture.user.id}`,
    ]) {
      await page.goto(modPath)
      await expect(
        page.getByRole("heading", {
          name: "Bạn không có quyền truy cập khu kiểm duyệt",
        })
      ).toBeVisible()
      await expect(
        page.getByRole("navigation", { name: "Điều hướng khu kiểm duyệt" })
      ).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
    }

    runtime.assertClean()
  })
})

test.describe.serial("Moderation UI stubbed flows (moderator aal2)", () => {
  let moderatorCookies: Cookie[] = []
  let skipReason: string | null = null

  test.beforeAll(async ({ browser, baseURL }, testInfo) => {
    if (testInfo.project.name !== "chromium") {
      skipReason =
        "Chỉ chạy luồng seed-moderator MFA trên Chromium để tránh tranh chấp factor giữa các trình duyệt."
      return
    }

    const context = await browser.newContext({
      baseURL,
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
    })
    const page = await context.newPage()
    const signedIn = await signInLocal(
      page,
      baseURL,
      "seed-moderator@example.test"
    )
    if (!signedIn.ok) {
      skipReason =
        "Không đăng nhập được seed-moderator@example.test trên Supabase local."
      await context.close()
      return
    }

    const elevated = await elevateSessionToAal2(page, signedIn.origin)
    if (!elevated.ok) {
      skipReason = elevated.reason
      await context.close()
      return
    }

    moderatorCookies = await context.cookies()
    await context.close()
  })

  test("UI-18 /mod queue: filters, approve/reject validation, 409 reload, 404 removal, 403 MFA, 429 no auto-retry, a11y & 375px/1280px", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(moderatorCookies)
    await stubExternalMedia(page)

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 404, 409, 429],
    })

    // Clone queue fixtures and inject raw HTML string into one excerpt to verify plain-text rendering
    let items: QueueItem[] = queueFixtures.map((entry) =>
      entry.source === "ai_flag" && entry.status === "pending"
        ? {
            ...entry,
            target: {
              ...entry.target,
              excerpt: `<img src=x onerror="window.__xss=1"> ${entry.target.excerpt ?? ""}`,
            },
          }
        : structuredClone(entry)
    )

    const capturedDecisions: Array<{
      id: string
      approve: boolean
      reason: string | null
      contentHash: string
    }> = []

    const pendingItems = items
      .filter((i) => i.status === "pending" && i.contentHash !== null)
      .toSorted(
        (a, b) => b.priority - a.priority || a.createdAt.localeCompare(b.createdAt)
      )
    const appealItem = pendingItems[0]
    const gifItem = pendingItems[1]
    const conflictItem = pendingItems[2]
    const missingItem = pendingItems[3]

    let conflictTriggered = false
    let forceQueue429 = false
    let forceDecisionMfa403 = false
    let queueGetCount = 0

    await page.route("**/api/v1/mod/queue**", async (route: Route) => {
      const url = new URL(route.request().url())

      if (
        route.request().method() === "POST" &&
        url.pathname.endsWith("/decision")
      ) {
        const parts = url.pathname.split("/")
        const queueId = parts[parts.length - 2] ?? ""
        const rawBody: unknown = route.request().postDataJSON()
        const parsed = queueDecisionInputSchema.parse(rawBody)

        if (forceDecisionMfa403) {
          forceDecisionMfa403 = false
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/mfa-required",
              title: "Bạn cần xác thực hai lớp để thực hiện thao tác này.",
              status: 403,
              code: "MFA_REQUIRED",
              detail: "Bạn cần xác thực hai lớp để thực hiện thao tác này.",
              requestId: "req-mod-mfa",
            }),
          })
          return
        }

        if (queueId === conflictItem.id && !conflictTriggered) {
          conflictTriggered = true
          await route.fulfill({
            status: 409,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/conflict",
              title: "Dữ liệu bị trùng hoặc đã thay đổi.",
              status: 409,
              code: "VALIDATION_FAILED",
              detail: "Nội dung hoặc quyết định đã thay đổi. Hãy tải lại hàng chờ.",
              requestId: "req-mod-409",
            }),
          })
          return
        }

        if (queueId === missingItem.id) {
          items = items.filter((entry) => entry.id !== queueId)
          await route.fulfill({
            status: 404,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/not-found",
              title: "Không tìm thấy tài nguyên.",
              status: 404,
              code: "FORBIDDEN",
              detail: "Không tìm thấy tài nguyên.",
              requestId: "req-mod-404",
            }),
          })
          return
        }

        capturedDecisions.push({
          id: queueId,
          approve: parsed.approve,
          reason: parsed.reason,
          contentHash: parsed.contentHash,
        })
        items = items.map((entry) =>
          entry.id === queueId
            ? {
                ...entry,
                status: parsed.approve ? "approved" : "rejected",
                decisionReason: parsed.reason,
                decidedAt: new Date().toISOString(),
              }
            : entry
        )
        await route.fulfill({ status: 204 })
        return
      }

      if (route.request().method() === "GET") {
        queueGetCount += 1
        if (forceQueue429) {
          await route.fulfill({
            status: 429,
            headers: { "Retry-After": "45" },
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/rate-limited",
              title: "Bạn thao tác hơi nhanh. Vui lòng thử lại sau.",
              status: 429,
              code: "RATE_LIMITED",
              detail: "Bạn thao tác hơi nhanh. Vui lòng thử lại sau.",
              requestId: "req-mod-429",
            }),
          })
          return
        }

        const status = url.searchParams.get("status") ?? "pending"
        const type = url.searchParams.get("type") ?? undefined
        const source = url.searchParams.get("source") ?? undefined
        const filtered = items
          .filter(
            (entry) =>
              entry.status === status &&
              (!type || entry.targetType === type) &&
              (!source || entry.source === source)
          )
          .toSorted(
            (a, b) =>
              b.priority - a.priority || a.createdAt.localeCompare(b.createdAt)
          )

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: filtered, nextCursor: null }),
        })
        return
      }

      await route.continue()
    })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/mod")

    await expect(
      page.getByRole("heading", { name: "Hàng chờ kiểm duyệt" })
    ).toBeVisible()
    // Appeal card appears first with appeal message and plain-text HTML preview on AI flag card
    const appealCard = page.getByTestId(`mod-queue-item-${appealItem.id}`)
    await expect(appealCard).toBeVisible()
    await expect(
      appealCard.getByText("Tôi đã bổ sung bằng chứng về nguồn truyện.")
    ).toBeVisible()
    await expect(page.getByText('<img src=x onerror="window.__xss=1">')).toBeVisible()
    const xssTriggered = await page.evaluate(
      () => (window as unknown as { __xss?: number }).__xss ?? 0
    )
    expect(xssTriggered).toBe(0)

    // Filter by source = appeal, then clear
    await page.getByLabel("Nguồn đưa vào").click()
    await page.getByRole("option", { name: "Kháng nghị" }).click()
    await expect(page.getByText("Đang hiển thị 1 mục")).toBeVisible()
    await page.getByRole("button", { name: "Xóa bộ lọc" }).click()
    await expect(appealCard).toBeVisible()

    // 1. Approve appealItem -> sends captured contentHash & removes item
    await appealCard.getByRole("button", { name: "Duyệt" }).click()
    const approveDialog = page.getByRole("dialog")
    await expect(approveDialog).toBeVisible()

    // Keyboard focus trap check inside dialog
    await page.keyboard.press("Tab")
    const focusInsideDialog = await approveDialog.evaluate((el) =>
      el.contains(document.activeElement)
    )
    expect(focusInsideDialog).toBe(true)

    await approveDialog
      .getByRole("button", { name: "Xác nhận duyệt" })
      .click()
    await expect(appealCard).toHaveCount(0)
    expect(capturedDecisions[0]).toEqual({
      id: appealItem.id,
      approve: true,
      reason: null,
      contentHash: appealItem.contentHash,
    })

    // 2. Reject gifItem: empty reason blocked, valid reason succeeds
    const gifCard = page.getByTestId(`mod-queue-item-${gifItem.id}`)
    await gifCard.getByRole("button", { name: "Từ chối" }).click()
    const rejectDialog = page.getByRole("dialog")
    await rejectDialog.getByRole("button", { name: "Xác nhận từ chối" }).click()
    await expect(
      rejectDialog.getByText("Từ chối nội dung bắt buộc phải có lý do.")
    ).toBeVisible()
    expect(capturedDecisions).toHaveLength(1)

    await rejectDialog.getByRole("textbox").fill("Ảnh GIF không phù hợp ngữ cảnh.")
    await rejectDialog.getByRole("button", { name: "Xác nhận từ chối" }).click()
    await expect(gifCard).toHaveCount(0)
    expect(capturedDecisions[1]).toEqual({
      id: gifItem.id,
      approve: false,
      reason: "Ảnh GIF không phù hợp ngữ cảnh.",
      contentHash: gifItem.contentHash,
    })

    // 3. 409 conflict shows warning banner + "Tải lại mục" button
    const conflictCard = page.getByTestId(`mod-queue-item-${conflictItem.id}`)
    await conflictCard.getByRole("button", { name: "Duyệt" }).click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Xác nhận duyệt" })
      .click()
    await expect(conflictCard).toBeVisible()
    await expect(
      conflictCard.getByText("Nội dung hoặc quyết định đã thay đổi", {
        exact: false,
      })
    ).toBeVisible()
    const reloadButton = conflictCard.getByRole("button", {
      name: "Tải lại mục",
    })
    await expect(reloadButton).toBeVisible()
    const countBeforeReload = queueGetCount
    await reloadButton.click()
    await expect.poll(() => queueGetCount).toBeGreaterThan(countBeforeReload)
    await expect(reloadButton).toHaveCount(0)

    // 4. 403 MFA_REQUIRED in decision dialog displays link to /xac-minh-mfa
    forceDecisionMfa403 = true
    await conflictCard.getByRole("button", { name: "Duyệt" }).click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Xác nhận duyệt" })
      .click()
    await expect(
      page.getByRole("dialog").getByRole("link", { name: "Xác thực hai lớp ngay" })
    ).toHaveAttribute("href", "/xac-minh-mfa?next=%2Fmod")
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    // 5. 404 removes missingItem from list
    const missingCard = page.getByTestId(`mod-queue-item-${missingItem.id}`)
    await missingCard.getByRole("button", { name: "Duyệt" }).click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Xác nhận duyệt" })
      .click()
    await expect(missingCard).toHaveCount(0)

    // 6. Accessibility & layout at 1280px and 375px
    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Hàng chờ kiểm duyệt/, { settleLayout: true })

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Hàng chờ kiểm duyệt/, { settleLayout: true })

    // 7. 429 RATE_LIMITED shows message + manual retry without auto-retry
    await page.setViewportSize({ width: 1280, height: 800 })
    forceQueue429 = true
    const countBefore429 = queueGetCount
    await page.getByRole("tab", { name: "Đã duyệt" }).click()
    await expect(
      page.getByText("Bạn thao tác quá nhanh. Vui lòng thử lại sau 45 giây.")
    ).toBeVisible()
    await page.waitForTimeout(800)
    expect(queueGetCount).toBe(countBefore429 + 1)

    runtime.assertClean()
  })

  test("UI-19 /mod/bao-cao: dismiss, uphold, hide/show comment with required reason, a11y & 375px/1280px", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(moderatorCookies)
    await stubExternalMedia(page)

    const runtime = await trackRuntimeErrors(page)

    let reports: ModReport[] = modReportFixtures.map((entry) =>
      structuredClone(entry)
    )
    const reportActions: Array<{
      id: string
      action: "dismiss" | "uphold"
      note: string | null
    }> = []
    const visibilityActions: Array<{
      commentId: string
      visible: boolean
      reason: string
    }> = []

    const openReports = reports.filter((r) => r.status === "open")
    const commentReport = openReports.find(
      (r) => r.targetType === "comment" && !r.target.isDeleted
    )!
    const otherOpenReport = openReports.find((r) => r.id !== commentReport.id)!

    await page.route("**/api/v1/mod/reports**", async (route: Route) => {
      const url = new URL(route.request().url())
      if (
        route.request().method() === "POST" &&
        url.pathname.endsWith("/decision")
      ) {
        const parts = url.pathname.split("/")
        const reportId = parts[parts.length - 2] ?? ""
        const parsed = reportDecisionInputSchema.parse(
          route.request().postDataJSON()
        )
        reportActions.push({ id: reportId, ...parsed })
        reports = reports.map((entry) =>
          entry.id === reportId
            ? {
                ...entry,
                status: parsed.action === "dismiss" ? "dismissed" : "resolved",
                resolutionNote: parsed.note,
                handledAt: new Date().toISOString(),
              }
            : entry
        )
        await route.fulfill({ status: 204 })
        return
      }

      if (route.request().method() === "GET") {
        const status = url.searchParams.get("status") ?? undefined
        const targetType = url.searchParams.get("targetType") ?? undefined
        const filtered = reports.filter(
          (entry) =>
            (!status || entry.status === status) &&
            (!targetType || entry.targetType === targetType)
        )
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: filtered, nextCursor: null }),
        })
        return
      }

      await route.continue()
    })

    await page.route(
      "**/api/v1/mod/comments/*/visibility",
      async (route: Route) => {
        const url = new URL(route.request().url())
        const parts = url.pathname.split("/")
        const commentId = parts[parts.length - 2] ?? ""
        const parsed = commentVisibilityInputSchema.parse(
          route.request().postDataJSON()
        )
        visibilityActions.push({ commentId, ...parsed })
        reports = reports.map((entry) =>
          entry.targetType === "comment" && entry.targetId === commentId
            ? {
                ...entry,
                target: {
                  ...entry.target,
                  moderationStatus: parsed.visible ? "approved" : "rejected",
                },
              }
            : entry
        )
        await route.fulfill({ status: 204 })
      }
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/mod/bao-cao")

    await expect(
      page.getByRole("heading", { name: "Báo cáo vi phạm" })
    ).toBeVisible()

    // 1. Hide comment (empty reason blocked, valid reason succeeds) then show again
    const commentCard = page.getByTestId(`mod-report-item-${commentReport.id}`)
    await expect(commentCard).toBeVisible()
    await commentCard.getByRole("button", { name: "Ẩn bình luận" }).click()
    const visDialog = page.getByRole("dialog")
    await visDialog
      .getByRole("button", { name: "Xác nhận ẩn bình luận" })
      .click()
    await expect(
      visDialog.getByText("Vui lòng nhập lý do trước khi xác nhận.")
    ).toBeVisible()
    await visDialog.getByRole("textbox").fill("Bình luận vi phạm quy định cộng đồng.")
    await visDialog
      .getByRole("button", { name: "Xác nhận ẩn bình luận" })
      .click()
    await expect(visDialog).toHaveCount(0)
    expect(visibilityActions[0]).toEqual({
      commentId: commentReport.targetId,
      visible: false,
      reason: "Bình luận vi phạm quy định cộng đồng.",
    })

    // Button flips to "Hiện lại bình luận"
    await commentCard.getByRole("button", { name: "Hiện lại bình luận" }).click()
    const showDialog = page.getByRole("dialog")
    await showDialog.getByRole("textbox").fill("Đã xem xét lại, không vi phạm.")
    await showDialog.getByRole("button", { name: "Xác nhận hiện lại" }).click()
    await expect(showDialog).toHaveCount(0)
    expect(visibilityActions[1]).toEqual({
      commentId: commentReport.targetId,
      visible: true,
      reason: "Đã xem xét lại, không vi phạm.",
    })

    // 2. Dismiss commentReport
    await commentCard.getByRole("button", { name: "Bác bỏ" }).click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Xác nhận bác bỏ" })
      .click()
    await expect(commentCard).toHaveCount(0)
    expect(reportActions[0]).toEqual({
      id: commentReport.id,
      action: "dismiss",
      note: null,
    })

    // 3. Uphold otherOpenReport with note
    const otherCard = page.getByTestId(`mod-report-item-${otherOpenReport.id}`)
    await otherCard.getByRole("button", { name: "Xác nhận vi phạm" }).click()
    const upholdDialog = page.getByRole("dialog")
    await upholdDialog.getByRole("textbox").fill("Xác nhận vi phạm nội quy.")
    await upholdDialog.getByRole("button", { name: "Xác nhận vi phạm" }).click()
    await expect(otherCard).toHaveCount(0)
    expect(reportActions[1]).toEqual({
      id: otherOpenReport.id,
      action: "uphold",
      note: "Xác nhận vi phạm nội quy.",
    })

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Báo cáo vi phạm/, { settleLayout: true })

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)

    runtime.assertClean()
  })

  test("/mod/nguoi-dung/[id]: warn, mute 30d with 1m cap margin, KD ban limit <=7d (no >7d/permanent rendered), 403 server message, a11y & 375px/1280px", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(moderatorCookies)

    const runtime = await trackRuntimeErrors(page, { allowStatuses: [403] })

    let profile: ModUserProfile = structuredClone(modUserProfileFixture)
    let capturedMuteUntil: string | null = null
    let capturedBanUntil: string | null = null
    let warnCount = 0

    const userId = profile.user.id

    await page.route(
      `**/api/v1/mod/users/${userId}**`,
      async (route: Route) => {
        const url = new URL(route.request().url())
        const method = route.request().method()

        if (method === "GET" && url.pathname === `/api/v1/mod/users/${userId}`) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(profile),
          })
          return
        }

        if (method === "POST" && url.pathname.endsWith("/warn")) {
          const parsed = warnInputSchema.parse(route.request().postDataJSON())
          warnCount += 1
          profile = {
            ...profile,
            counts: { ...profile.counts, warnings: profile.counts.warnings + 1 },
            history: [
              {
                at: new Date().toISOString(),
                kind: "warning",
                summary: parsed.message,
                actor: null,
              },
              ...profile.history,
            ],
          }
          await route.fulfill({ status: 204 })
          return
        }

        if (method === "POST" && url.pathname.endsWith("/mute")) {
          const parsed = muteInputSchema.parse(route.request().postDataJSON())
          capturedMuteUntil = parsed.until
          profile = {
            ...profile,
            user: { ...profile.user, mutedUntil: parsed.until },
          }
          await route.fulfill({ status: 204 })
          return
        }

        if (method === "POST" && url.pathname.endsWith("/ban")) {
          const parsed = banInputSchema.parse(route.request().postDataJSON())
          capturedBanUntil = parsed.until
          profile = {
            ...profile,
            user: {
              ...profile.user,
              bannedUntil: parsed.until ?? "infinity",
            },
          }
          await route.fulfill({ status: 204 })
          return
        }

        if (method === "POST" && url.pathname.endsWith("/unban")) {
          expect(route.request().postData() ?? "").toBe("")
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/forbidden",
              title: "Bạn không có quyền thực hiện thao tác này.",
              status: 403,
              code: "FORBIDDEN",
              detail: "Chỉ quản trị viên được thay đổi lệnh khóa này",
              requestId: "req-mod-unban-403",
            }),
          })
          return
        }

        await route.continue()
      }
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/mod/nguoi-dung/${userId}`)

    await expect(
      page.getByRole("heading", { name: profile.user.displayName })
    ).toBeVisible()
    await expect(page.getByText("Độ tin cậy: Mức 1")).toBeVisible()

    // 1. Warn user
    await page.getByRole("button", { name: "Cảnh cáo" }).click()
    const warnDialog = page.getByRole("dialog")
    await expect(
      warnDialog.getByText(`Gửi cảnh cáo tới ${profile.user.displayName}`)
    ).toBeVisible()
    await warnDialog.getByRole("textbox").fill("Nhắc nhở không spam bình luận.")
    await warnDialog.getByRole("button", { name: "Gửi cảnh cáo" }).click()
    await expect(warnDialog).toHaveCount(0)
    expect(warnCount).toBe(1)

    // 2. Mute 30 days: verify no > 30 day option exists, verify 1m cap safety margin
    const beforeMuteMs = Date.now()
    await page.getByRole("button", { name: "Hạn chế bình luận" }).click()
    const muteDialog = page.getByRole("dialog")
    await expect(muteDialog.getByLabel("30 ngày")).toBeVisible()
    await expect(muteDialog.getByLabel("90 ngày")).toHaveCount(0)
    await expect(muteDialog.getByLabel("Vô hạn")).toHaveCount(0)
    await muteDialog.getByLabel("30 ngày").click()
    await expect(
      muteDialog.getByText(
        `Xác nhận áp dụng cho ${profile.user.displayName} · Thời hạn: 30 ngày`
      )
    ).toBeVisible()
    await muteDialog.getByRole("textbox").fill("Spam bình luận nhiều lần.")
    await muteDialog.getByRole("button", { name: "Xác nhận hạn chế" }).click()
    await expect(muteDialog).toHaveCount(0)

    expect(capturedMuteUntil).not.toBeNull()
    const muteUntilMs = Date.parse(capturedMuteUntil!)
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000
    // Must be <= beforeMuteMs + 30d (due to 1m safety margin) and within 2 minutes of (30d - 1m)
    expect(muteUntilMs).toBeLessThanOrEqual(beforeMuteMs + thirtyDaysMs)
    expect(muteUntilMs).toBeGreaterThan(
      beforeMuteMs + thirtyDaysMs - 2 * 60 * 1000
    )

    // 3. Ban as moderator: ONLY 1/3/7 days rendered (NO 14/30/90/Vô hạn!)
    const beforeBanMs = Date.now()
    await page.getByRole("button", { name: "Khóa tài khoản" }).click()
    const banDialog = page.getByRole("dialog")
    await expect(banDialog.getByLabel("1 ngày")).toBeVisible()
    await expect(banDialog.getByLabel("3 ngày")).toBeVisible()
    await expect(banDialog.getByLabel("7 ngày")).toBeVisible()
    await expect(banDialog.getByLabel("14 ngày")).toHaveCount(0)
    await expect(banDialog.getByLabel("30 ngày")).toHaveCount(0)
    await expect(banDialog.getByLabel("90 ngày")).toHaveCount(0)
    await expect(banDialog.getByLabel("Vô hạn")).toHaveCount(0)

    await banDialog.getByLabel("7 ngày").click()
    await expect(
      banDialog.getByText(
        `Xác nhận áp dụng cho ${profile.user.displayName} · Thời hạn: 7 ngày`
      )
    ).toBeVisible()
    await banDialog.getByRole("textbox").fill("Tái phạm sau nhiều lần nhắc nhở.")
    await banDialog
      .getByRole("button", { name: "Xác nhận khóa tài khoản" })
      .click()
    await expect(banDialog).toHaveCount(0)

    expect(capturedBanUntil).not.toBeNull()
    const banUntilMs = Date.parse(capturedBanUntil!)
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
    expect(banUntilMs).toBeLessThanOrEqual(beforeBanMs + sevenDaysMs)
    expect(banUntilMs).toBeGreaterThan(
      beforeBanMs + sevenDaysMs - 2 * 60 * 1000
    )

    // 4. Unban button appears when banned (non-staff, non-infinity); 403 displays exact server detail
    const unbanButton = page.getByRole("button", { name: "Mở khóa tài khoản" })
    await expect(unbanButton).toBeVisible()
    await unbanButton.click()
    const confirmUnban = page.getByRole("alertdialog")
    await expect(
      confirmUnban.getByText(`Mở khóa tài khoản ${profile.user.displayName}?`)
    ).toBeVisible()
    await confirmUnban
      .getByRole("button", { name: "Xác nhận mở khóa" })
      .click()
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Chỉ quản trị viên được thay đổi lệnh khóa này" })
        .first()
    ).toBeVisible()

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Hồ sơ vi phạm người dùng/, {
      settleLayout: true,
    })

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)

    runtime.assertClean()
  })

  test("UI-18 /mod novel & chapter previews: draft cover, submitted chapters + preview dialog, novel field diff, chapter paragraph diff, a11y & 375px/1280px", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(moderatorCookies)
    await stubExternalMedia(page)

    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    await page.route("**/fixtures/covers-draft/**", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/gif",
        body: TINY_GIF_BYTES,
      })
    })

    const author = communityUserFixtures[0]
    const novelId = communityFixtureId(4201)
    const chapterOneId = communityFixtureId(4211)
    const chapterTwoId = communityFixtureId(4212)

    const novelSubmitItem: QueueItem = {
      id: communityFixtureId(4301),
      targetType: "novel",
      targetId: novelId,
      source: "submit",
      status: "pending",
      priority: 6,
      autoDecision: "review",
      autoResult: { category: null, severity: 0.2, reason: "Kiểm tra ảnh bìa nháp và chương gửi kèm." },
      contentHash: "a".repeat(64),
      reportCount: 0,
      reportWeight: 0,
      appealOf: null,
      appealMessage: null,
      decisionReason: null,
      createdAt: communityFixtureTime(160),
      decidedAt: null,
      target: {
        targetType: "novel",
        targetId: novelId,
        title: "Chuyến tàu cuối thu",
        excerpt: "Mô tả ngắn cho bản gửi duyệt đầu tiên.",
        gif: null,
        sticker: null,
        author,
        novel: { id: novelId, slug: "chuyen-tau-cuoi-thu", title: "Chuyến tàu cuối thu" },
        chapter: null,
        moderationStatus: "pending",
        isDeleted: false,
        coverPreviewUrl: "/fixtures/covers-draft/novel-submit.webp?token=1",
        chapters: [
          { id: chapterOneId, number: 1, title: "Khởi hành" },
          { id: chapterTwoId, number: 2, title: "Bản dài cần cắt" },
        ],
        revision: null,
      },
    }

    const novelRevisionItem: QueueItem = {
      id: communityFixtureId(4302),
      targetType: "novel",
      targetId: novelId,
      source: "revision",
      status: "pending",
      priority: 5,
      autoDecision: null,
      autoResult: null,
      contentHash: "b".repeat(64),
      reportCount: 0,
      reportWeight: 0,
      appealOf: null,
      appealMessage: null,
      decisionReason: null,
      createdAt: communityFixtureTime(161),
      decidedAt: null,
      target: {
        targetType: "novel",
        targetId: novelId,
        title: "Chuyến tàu cuối thu (Bản sửa)",
        excerpt: null,
        gif: null,
        sticker: null,
        author,
        novel: { id: novelId, slug: "chuyen-tau-cuoi-thu", title: "Chuyến tàu cuối thu" },
        chapter: null,
        moderationStatus: "approved",
        isDeleted: false,
        coverPreviewUrl: null,
        chapters: null,
        revision: {
          before: {
            title: "Chuyến tàu cuối thu",
            description: "Mô tả cũ trước khi chỉnh sửa.",
            coverPreviewUrl: "/fixtures/covers-draft/before.webp?token=1",
            content: null,
          },
          after: {
            title: "Chuyến tàu cuối thu (Bản mới)",
            description: "Mô tả mới kèm <b>văn bản thuần</b>.",
            coverPreviewUrl: "/fixtures/covers-draft/after.webp?token=2",
            content: null,
          },
        },
      },
    }

    const chapterRevisionItem: QueueItem = {
      id: communityFixtureId(4303),
      targetType: "chapter",
      targetId: chapterOneId,
      source: "revision",
      status: "pending",
      priority: 4,
      autoDecision: null,
      autoResult: null,
      contentHash: "c".repeat(64),
      reportCount: 0,
      reportWeight: 0,
      appealOf: null,
      appealMessage: null,
      decisionReason: null,
      createdAt: communityFixtureTime(162),
      decidedAt: null,
      target: {
        targetType: "chapter",
        targetId: chapterOneId,
        title: "Khởi hành",
        excerpt: null,
        gif: null,
        sticker: null,
        author,
        novel: { id: novelId, slug: "chuyen-tau-cuoi-thu", title: "Chuyến tàu cuối thu" },
        chapter: { id: chapterOneId, number: 1 },
        moderationStatus: "approved",
        isDeleted: false,
        coverPreviewUrl: null,
        chapters: null,
        revision: {
          before: {
            title: "Khởi hành",
            description: null,
            coverPreviewUrl: null,
            content: [
              "Đoạn một giữ nguyên không thay đổi.",
              "Đoạn hai bị xóa hoàn toàn khỏi bản mới.",
              "Đoạn ba giữ nguyên để tách khối.",
              "Đoạn bốn sẽ được viết lại ngắn gọn hơn.",
            ].join("\n\n"),
          },
          after: {
            title: "Khởi hành lúc bình minh",
            description: null,
            coverPreviewUrl: null,
            content: [
              "Đoạn một giữ nguyên không thay đổi.",
              "Đoạn ba giữ nguyên để tách khối.",
              "Đoạn bốn đã viết lại ngắn gọn.",
              'Đoạn năm mới thêm <script>window.__diffXss=1</script> dạng text thuần.',
            ].join("\n\n"),
          },
        },
      },
    }

    const previewItems = [novelSubmitItem, novelRevisionItem, chapterRevisionItem]

    await page.route("**/api/v1/mod/queue**", async (route: Route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: previewItems, nextCursor: null }),
        })
        return
      }
      await route.continue()
    })

    const chapterOneDetail = studioChapterDetailSchema.parse({
      id: chapterOneId,
      number: 1,
      title: "Khởi hành",
      label: null,
      volume: 1,
      state: "pending",
      content: 'Nội dung chương 1 chờ duyệt <script>window.__previewXss=1</script>.',
      charCount: 68,
      pendingRevision: null,
      pendingRevisionContent: null,
      lastDecision: null,
      duplicateWarning: null,
      updatedAt: communityFixtureTime(160),
      publishedAt: null,
    })

    const longContent = "A".repeat(20_500)
    const chapterTwoDetail = studioChapterDetailSchema.parse({
      id: chapterTwoId,
      number: 2,
      title: "Bản dài cần cắt",
      label: null,
      volume: 1,
      state: "pending",
      content: longContent,
      charCount: longContent.length,
      pendingRevision: null,
      pendingRevisionContent: null,
      lastDecision: null,
      duplicateWarning: null,
      updatedAt: communityFixtureTime(160),
      publishedAt: null,
    })

    await page.route("**/api/v1/chapters/*", async (route: Route) => {
      const url = new URL(route.request().url())
      const id = url.pathname.split("/").pop()
      if (id === chapterOneId) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(chapterOneDetail),
        })
        return
      }
      if (id === chapterTwoId) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(chapterTwoDetail),
        })
        return
      }
      await route.fulfill({ status: 404 })
    })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/mod")

    // 1. Novel submit card shows draft cover <img> and submitted chapters list
    const submitCard = page.getByTestId(`mod-queue-item-${novelSubmitItem.id}`)
    await expect(submitCard).toBeVisible()
    const coverImg = submitCard.getByTestId("mod-preview-cover").locator("img")
    await expect(coverImg).toBeVisible()
    await expect(coverImg).toHaveAttribute(
      "src",
      "/fixtures/covers-draft/novel-submit.webp?token=1"
    )
    const chaptersBox = submitCard.getByTestId("mod-preview-chapters")
    await expect(chaptersBox.getByText("Các chương gửi cùng (2)")).toBeVisible()

    // Preview chapter 1 (plain text, no XSS execution)
    await chaptersBox.getByRole("button", { name: "Xem trước" }).first().click()
    const previewDialog = page.getByRole("dialog")
    await expect(previewDialog).toBeVisible()
    await expect(
      previewDialog.getByText(
        'Nội dung chương 1 chờ duyệt <script>window.__previewXss=1</script>.'
      )
    ).toBeVisible()
    const previewXss = await page.evaluate(
      () => (window as unknown as { __previewXss?: number }).__previewXss ?? 0
    )
    expect(previewXss).toBe(0)
    await page.keyboard.press("Escape")
    await expect(previewDialog).toHaveCount(0)

    // Preview chapter 2 (> 20,000 chars truncated in DOM with notice)
    await chaptersBox.getByRole("button", { name: "Xem trước" }).nth(1).click()
    const longDialog = page.getByRole("dialog")
    await expect(longDialog).toBeVisible()
    await expect(
      longDialog.getByText("Nội dung chương dài hơn 20.000 ký tự", {
        exact: false,
      })
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(longDialog).toHaveCount(0)

    // 2. Novel revision card shows field diffs (title, description, cover)
    const novelRevCard = page.getByTestId(`mod-queue-item-${novelRevisionItem.id}`)
    await expect(novelRevCard.getByText("So sánh bản sửa (trước / sau)")).toBeVisible()
    await expect(novelRevCard.getByText("Chuyến tàu cuối thu (Bản mới)")).toBeVisible()
    await expect(
      novelRevCard.getByText("Mô tả mới kèm <b>văn bản thuần</b>.")
    ).toBeVisible()
    await expect(
      novelRevCard.getByTestId("revision-field-cover").locator("img")
    ).toHaveCount(2)

    // 3. Chapter revision card shows LCS paragraph diff (added/removed/modified, plain text)
    const chapterRevCard = page.getByTestId(
      `mod-queue-item-${chapterRevisionItem.id}`
    )
    const contentDiff = chapterRevCard.getByTestId("revision-content-diff")
    await expect(contentDiff).toBeVisible()
    await expect(contentDiff.getByText("+ Thêm")).toBeVisible()
    await expect(contentDiff.getByText("- Xóa")).toBeVisible()
    await expect(contentDiff.getByText("~ Sửa")).toBeVisible()
    await expect(
      contentDiff.getByText(
        'Đoạn năm mới thêm <script>window.__diffXss=1</script> dạng text thuần.'
      )
    ).toBeVisible()
    const diffXss = await page.evaluate(
      () => (window as unknown as { __diffXss?: number }).__diffXss ?? 0
    )
    expect(diffXss).toBe(0)

    // 4. Accessibility & layout at 1280px and 375px
    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Hàng chờ kiểm duyệt/, { settleLayout: true })

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Hàng chờ kiểm duyệt/, { settleLayout: true })

    runtime.assertClean()
  })
})
