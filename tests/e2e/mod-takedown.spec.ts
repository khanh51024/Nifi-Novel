import { createHmac } from "node:crypto"
import { expect, test, type Cookie, type Page, type Route } from "@playwright/test"

import type {
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaStatusResponse,
} from "../../src/lib/contracts/account"
import { novelCardSchema, type NovelCard } from "../../src/lib/contracts/catalog"
import { communityFixtureId, communityFixtureTime } from "../../src/lib/contracts/fixtures/community"
import { modTakedownFixtures } from "../../src/lib/contracts/fixtures/takedown"
import type { ModTakedown } from "../../src/lib/contracts/takedown"
import { takedownDecisionInputSchema } from "../../src/lib/schemas/takedown"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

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

const SEARCHABLE_NOVELS: NovelCard[] = [
  novelCardSchema.parse({
    id: communityFixtureId(4101),
    slug: "ga-dem",
    title: "Ga đêm",
    titleOriginal: "Night Station",
    coverUrl: null,
    genres: ["huyen-huyen"],
    status: "ongoing",
    sourceLang: "en",
    chapterCount: 12,
    favoriteCount: 34,
    ratingAvg: 4.5,
    isMature: false,
    hasVietnamese: true,
    updatedAt: communityFixtureTime(100),
  }),
  novelCardSchema.parse({
    id: communityFixtureId(4102),
    slug: "ben-bo-phia-tay",
    title: "Bên bờ phía Tây",
    titleOriginal: null,
    coverUrl: null,
    genres: ["do-thi"],
    status: "completed",
    sourceLang: "vi",
    chapterCount: 8,
    favoriteCount: 10,
    ratingAvg: null,
    isMature: false,
    hasVietnamese: true,
    updatedAt: communityFixtureTime(101),
  }),
]

test.describe("Moderation takedown access control (guest & reader)", () => {
  test("guest is redirected to sign-in and aal2 reader sees friendly 403 on /mod/ban-quyen", async ({
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    // 1. Guest -> /dang-nhap?next=%2Fmod%2Fban-quyen
    await page.goto("/mod/ban-quyen")
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fmod%2Fban-quyen/)

    // 2. Register disposable reader account
    const readerEmail = `e2e-takedown-reader-${testInfo.project.name}-${Date.now()}@example.test`
    const signedIn = await signInLocal(page, baseURL, readerEmail, {
      allowSignUp: true,
    })
    expect(signedIn.ok).toBe(true)

    // At aal1, proxy redirects /mod/ban-quyen -> /xac-minh-mfa
    await page.goto("/mod/ban-quyen")
    await expect(page).toHaveURL(/\/xac-minh-mfa\?next=%2Fmod%2Fban-quyen/)

    // Elevate disposable reader to aal2 so request hits layout/page role check
    const elevated = await elevateSessionToAal2(page, signedIn.origin)
    expect(elevated.ok).toBe(true)

    await page.goto("/mod/ban-quyen")
    await expect(
      page.getByRole("heading", {
        name: "Bạn không có quyền truy cập khu kiểm duyệt",
      })
    ).toBeVisible()
    await expect(
      page.getByRole("navigation", { name: "Điều hướng khu kiểm duyệt" })
    ).toHaveCount(0)
    await assertNoHorizontalOverflow(page)

    runtime.assertClean()
  })
})

test.describe.serial("Moderation UI-28 /mod/ban-quyen stubbed flows (staff aal2)", () => {
  let staffCookies: Cookie[] = []
  let skipReason: string | null = null

  test.beforeAll(async ({ browser, baseURL }, testInfo) => {
    if (testInfo.project.name !== "chromium") {
      skipReason =
        "Chỉ chạy luồng staff MFA trên Chromium để tránh tranh chấp factor giữa các trình duyệt."
      return
    }

    // mod.spec.ts nâng aal2 cho seed-moderator; dùng riêng seed-admin để hai spec không tranh factor TOTP.
    const candidates = ["seed-admin@example.test"]
    let lastReason = "Không đăng nhập được tài khoản kiểm duyệt trên Supabase local."

    for (const email of candidates) {
      const context = await browser.newContext({
        baseURL,
        locale: "vi-VN",
        timezoneId: "Asia/Ho_Chi_Minh",
      })
      const page = await context.newPage()
      const signedIn = await signInLocal(page, baseURL, email)
      if (!signedIn.ok) {
        lastReason = `Không đăng nhập được ${email} trên Supabase local.`
        await context.close()
        continue
      }

      const elevated = await elevateSessionToAal2(page, signedIn.origin)
      if (!elevated.ok) {
        lastReason = elevated.reason
        await context.close()
        continue
      }

      staffCookies = await context.cookies()
      await context.close()
      return
    }

    skipReason = lastReason
  })

  test("UI-28 /mod/ban-quyen: validation, novel picker, confirm remove, dismiss, strict 3-key payload, MFA 403, 429 no auto-retry, a11y & 375px/1280px", async ({
    page,
  }) => {
    test.skip(Boolean(skipReason), skipReason ?? undefined)
    await page.context().addCookies(staffCookies)

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 429],
    })

    await page.route("**/api/v1/announcements", async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      })
    })

    let takedowns: ModTakedown[] = modTakedownFixtures.map((entry, idx) =>
      idx === 0
        ? {
            ...structuredClone(entry),
            description: `<img src=x onerror="window.__takedownXss=1"> ${entry.description}`,
          }
        : structuredClone(entry)
    )

    const unlinkedOpenItem = takedowns[0]
    const linkedOpenItemA = takedowns[3]
    const linkedOpenItemB = takedowns[4]

    const capturedDecisions: Array<{
      id: string
      rawKeys: string[]
      remove: boolean
      note: string
      novelId: string | null
    }> = []

    let forceMfa403 = false
    let forceList429 = false
    let listGetCount = 0

    await page.route("**/api/v1/novels**", async (route: Route) => {
      const url = new URL(route.request().url())
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase()
      const matched = SEARCHABLE_NOVELS.filter((novel) =>
        novel.title.toLowerCase().includes(q)
      )
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: matched, nextCursor: null }),
      })
    })

    await page.route(
      "**/api/v1/mod/takedown-requests**",
      async (route: Route) => {
        const url = new URL(route.request().url())

        if (
          route.request().method() === "POST" &&
          url.pathname.endsWith("/decision")
        ) {
          const parts = url.pathname.split("/")
          const takedownId = parts[parts.length - 2] ?? ""
          const rawBody = route.request().postDataJSON() as Record<
            string,
            unknown
          >
          const rawKeys = Object.keys(rawBody).toSorted()
          expect(rawKeys).toEqual(["note", "novelId", "remove"])
          const parsed = takedownDecisionInputSchema.parse(rawBody)

          if (forceMfa403) {
            forceMfa403 = false
            await route.fulfill({
              status: 403,
              contentType: "application/problem+json",
              body: JSON.stringify({
                type: "/errors/mfa-required",
                title: "Bạn cần xác thực hai lớp để thực hiện thao tác này.",
                status: 403,
                code: "MFA_REQUIRED",
                detail: "Bạn cần xác thực hai lớp để thực hiện thao tác này.",
                requestId: "req-td-mfa",
              }),
            })
            return
          }

          capturedDecisions.push({
            id: takedownId,
            rawKeys,
            remove: parsed.remove,
            note: parsed.note,
            novelId: parsed.novelId,
          })

          takedowns = takedowns.map((entry) =>
            entry.id === takedownId
              ? {
                  ...entry,
                  status: parsed.remove ? "resolved" : "dismissed",
                  note: parsed.note,
                  handledAt: new Date().toISOString(),
                }
              : entry
          )

          await route.fulfill({ status: 204 })
          return
        }

        if (route.request().method() === "GET") {
          listGetCount += 1
          if (forceList429) {
            await route.fulfill({
              status: 429,
              headers: { "Retry-After": "30" },
              contentType: "application/problem+json",
              body: JSON.stringify({
                type: "/errors/rate-limited",
                title: "Bạn thao tác hơi nhanh. Vui lòng thử lại sau.",
                status: 429,
                code: "RATE_LIMITED",
                detail: "Bạn thao tác hơi nhanh. Vui lòng thử lại sau.",
                requestId: "req-td-429",
              }),
            })
            return
          }

          const status = url.searchParams.get("status") ?? undefined
          const filtered = takedowns.filter(
            (entry) => !status || entry.status === status
          )
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ items: filtered, nextCursor: null }),
          })
          return
        }

        await route.continue()
      }
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/mod/ban-quyen")

    await expect(
      page.getByRole("heading", { name: "Yêu cầu gỡ bản quyền" })
    ).toBeVisible()
    await expect(
      page
        .getByRole("navigation", { name: "Điều hướng khu kiểm duyệt" })
        .getByRole("link", { name: "Bản quyền" })
    ).toHaveAttribute("aria-current", "page")

    // 1. Verify email, safe URL link attributes, and plain-text XSS rendering
    const unlinkedCard = page.getByTestId(
      `mod-takedown-item-${unlinkedOpenItem.id}`
    )
    await expect(unlinkedCard).toBeVisible()
    await expect(unlinkedCard.getByText(unlinkedOpenItem.email)).toBeVisible()
    const urlLink = unlinkedCard.getByRole("link", {
      name: "Mở đường dẫn bị khiếu nại trong tab mới",
    })
    await expect(urlLink).toHaveAttribute("href", unlinkedOpenItem.url)
    await expect(urlLink).toHaveAttribute("target", "_blank")
    await expect(urlLink).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow"
    )
    await expect(
      unlinkedCard.getByText('<img src=x onerror="window.__takedownXss=1">')
    ).toBeVisible()
    const xssCount = await page.evaluate(
      () => (window as unknown as { __takedownXss?: number }).__takedownXss ?? 0
    )
    expect(xssCount).toBe(0)

    // 2. Unlinked card: missing novel blocked -> search empty hint -> pick novel -> missing note blocked -> confirm remove
    await unlinkedCard.getByRole("button", { name: "Gỡ truyện" }).click()
    await expect(
      unlinkedCard.getByText(
        "Cần chọn một truyện cụ thể trước khi thực hiện gỡ truyện."
      )
    ).toBeVisible()
    expect(capturedDecisions).toHaveLength(0)

    const pickerInput = unlinkedCard.getByRole("searchbox", {
      name: "Tìm và chọn truyện cần gỡ",
    })
    await pickerInput.fill("khongtontai")
    await expect(
      unlinkedCard.getByText("Không tìm thấy truyện phù hợp")
    ).toBeVisible()
    await expect(
      unlinkedCard.getByText("Tìm kiếm chỉ hiển thị truyện đang công khai.", {
        exact: false,
      })
    ).toBeVisible()

    await pickerInput.fill("Ga đêm")
    await expect(unlinkedCard.getByText("Tìm thấy 1 truyện phù hợp.")).toBeVisible()
    await unlinkedCard.getByRole("button", { name: "Chọn" }).click()
    await expect(
      unlinkedCard.getByTestId("mod-takedown-selected-novel")
    ).toContainText("Ga đêm")

    // Missing note still blocked
    await unlinkedCard.getByRole("button", { name: "Gỡ truyện" }).click()
    await expect(
      unlinkedCard.getByText(
        "Vui lòng nhập ghi chú xử lý trước khi thực hiện (1–1.000 ký tự)."
      )
    ).toBeVisible()
    expect(capturedDecisions).toHaveLength(0)

    // Fill note & confirm remove via ConfirmDialog naming the novel
    await unlinkedCard
      .getByLabel(/Ghi chú xử lý/)
      .fill("Đã xác minh hồ sơ bản quyền hợp lệ.")
    await unlinkedCard.getByRole("button", { name: "Gỡ truyện" }).click()

    const confirmDialog = page.getByRole("alertdialog")
    await expect(confirmDialog).toBeVisible()
    await expect(
      confirmDialog.getByText('Xác nhận gỡ truyện "Ga đêm"?')
    ).toBeVisible()
    await confirmDialog
      .getByRole("button", { name: "Xác nhận gỡ truyện" })
      .click()

    await expect(unlinkedCard).toHaveCount(0)
    expect(capturedDecisions[0]).toEqual({
      id: unlinkedOpenItem.id,
      rawKeys: ["note", "novelId", "remove"],
      remove: true,
      note: "Đã xác minh hồ sơ bản quyền hợp lệ.",
      novelId: SEARCHABLE_NOVELS[0].id,
    })

    // 3. Linked card A: 403 MFA_REQUIRED alert with /xac-minh-mfa link, then dismiss sends novelId: null
    const linkedCardA = page.getByTestId(
      `mod-takedown-item-${linkedOpenItemA.id}`
    )
    await expect(linkedCardA).toBeVisible()
    await linkedCardA
      .getByLabel(/Ghi chú xử lý/)
      .fill("Thiếu căn cứ chứng minh quyền sở hữu.")

    forceMfa403 = true
    await linkedCardA.getByRole("button", { name: "Bác bỏ" }).click()
    await expect(
      linkedCardA.getByRole("link", { name: "Xác thực hai lớp ngay" })
    ).toHaveAttribute("href", "/xac-minh-mfa?next=%2Fmod%2Fban-quyen")

    await linkedCardA.getByRole("button", { name: "Bác bỏ" }).click()
    await expect(linkedCardA).toHaveCount(0)
    expect(capturedDecisions[1]).toEqual({
      id: linkedOpenItemA.id,
      rawKeys: ["note", "novelId", "remove"],
      remove: false,
      note: "Thiếu căn cứ chứng minh quyền sở hữu.",
      novelId: null,
    })

    // 4. Accessibility & layout at 1280px and 375px while open card B is still visible
    const linkedCardB = page.getByTestId(
      `mod-takedown-item-${linkedOpenItemB.id}`
    )
    await expect(linkedCardB).toBeVisible()

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Yêu cầu gỡ bản quyền/, { settleLayout: true })

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Yêu cầu gỡ bản quyền/, { settleLayout: true })

    // 5. Linked card B: remove keeping existing novel sends novelId: null
    await page.setViewportSize({ width: 1280, height: 800 })
    await linkedCardB
      .getByLabel(/Ghi chú xử lý/)
      .fill("Gỡ truyện đã liên kết sẵn.")
    await linkedCardB.getByRole("button", { name: "Gỡ truyện" }).click()
    const confirmLinked = page.getByRole("alertdialog")
    await expect(
      confirmLinked.getByText(
        `Xác nhận gỡ truyện "${linkedOpenItemB.novel!.title}"?`
      )
    ).toBeVisible()
    await confirmLinked
      .getByRole("button", { name: "Xác nhận gỡ truyện" })
      .click()
    await expect(linkedCardB).toHaveCount(0)
    expect(capturedDecisions[2]).toEqual({
      id: linkedOpenItemB.id,
      rawKeys: ["note", "novelId", "remove"],
      remove: true,
      note: "Gỡ truyện đã liên kết sẵn.",
      novelId: null,
    })

    // 6. Status filter shows handled items, then 429 RATE_LIMITED without auto-retry
    await page.getByLabel("Trạng thái yêu cầu").click()
    await page.getByRole("option", { name: "Đã gỡ truyện" }).click()
    await expect(
      page.getByText("Đã xác minh hồ sơ bản quyền hợp lệ.", { exact: false })
    ).toBeVisible()

    forceList429 = true
    const countBefore429 = listGetCount
    await page.getByLabel("Trạng thái yêu cầu").click()
    await page.getByRole("option", { name: "Đã bác bỏ" }).click()
    await expect(
      page.getByText("Bạn thao tác quá nhanh. Vui lòng thử lại sau 30 giây.")
    ).toBeVisible()
    await page.waitForTimeout(800)
    expect(listGetCount).toBe(countBefore429 + 1)

    runtime.assertClean()
  })
})
