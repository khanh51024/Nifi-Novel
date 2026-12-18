import { expect, type Page, test } from "@playwright/test"

import {
  ratingPageSchema,
  ratingSchema,
  type Rating,
} from "../../src/lib/contracts/rating"
import {
  communityFixtureId,
  communityFixtureTime,
  communityUserFixtures,
} from "../../src/lib/contracts/fixtures/community"
import { reportInputSchema } from "../../src/lib/schemas/community"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

const LIVE_NOVEL_POOL = [
  CATALOG_E2E_DATA.lanternNovel.slug,
  CATALOG_E2E_DATA.vietnameseNovel.slug,
  CATALOG_E2E_DATA.novelLifecycle.redirectTargetSlug,
  CATALOG_E2E_DATA.featuredNovel.slug,
] as const

const PROJECT_NOVEL_OFFSET: Record<string, number> = {
  chromium: 0,
  firefox: 1,
  webkit: 2,
  mobile: 3,
}

function selectLiveNovelSlug(projectName: string, repeatEachIndex: number): string {
  const offset = PROJECT_NOVEL_OFFSET[projectName] ?? 0
  return LIVE_NOVEL_POOL[(offset + repeatEachIndex) % LIVE_NOVEL_POOL.length]
}

async function stubMissingLocalStickers(page: Page) {
  // Local Supabase Storage does not seed .webp files for stickers (see comments.spec.ts:1407);
  // without this, p110-lantern's seeded sticker comment triggers HTTP 400 from local Storage in WebKit.
  await page.route("**/storage/v1/object/public/stickers/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/webp",
      body: Buffer.from("invalid-webp-for-fallback-test"),
    })
  })
}

async function dismissToasts(page: Page) {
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

async function signInTempRatingsMember(
  page: Page,
  baseURL: string | undefined,
  emailPrefix: string
) {
  const { origin } = resolveBaseOrigin(baseURL)
  const credentials = {
    headers: { Origin: origin },
    data: {
      email: `${emailPrefix}@example.test`,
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
  return { origin }
}

async function readRatingCountFromSummary(page: Page): Promise<number> {
  const summary = page.getByTestId("ratings-summary")
  await expect(summary).toBeVisible()
  const countNode = summary.getByTestId("ratings-count")
  if ((await countNode.count()) === 0) {
    return 0
  }
  const text = (await countNode.textContent()) ?? ""
  const match = text.match(/([\d.,]+)\s*lượt đánh giá/)
  expect(match, `Expected rating count in summary text: "${text}"`).not.toBeNull()
  return Number(match![1].replace(/[.,]/g, ""))
}

function makeStubRating(overrides: Partial<Rating> & { id: string }): Rating {
  return ratingSchema.parse({
    id: overrides.id,
    novelId: overrides.novelId ?? CATALOG_E2E_DATA.lanternNovel.id,
    user:
      overrides.user === undefined
        ? communityUserFixtures[1]
        : overrides.user,
    score: overrides.score ?? 5,
    review: overrides.review === undefined ? "Nhận xét mẫu." : overrides.review,
    moderationStatus: overrides.moderationStatus ?? "approved",
    isMine: overrides.isMine ?? false,
    createdAt: overrides.createdAt ?? communityFixtureTime(2),
    updatedAt: overrides.updatedAt ?? communityFixtureTime(2),
  })
}

test.describe("Ratings UI (P4-06)", () => {
  test("guest prompt, header anchor, keyboard star rating, edit, delete, and summary refresh (live API)", async ({
    page,
    baseURL,
    browserName,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)
    await stubMissingLocalStickers(page)
    const { lanternNovel } = CATALOG_E2E_DATA
    const liveSlug = selectLiveNovelSlug(
      testInfo.project.name,
      testInfo.repeatEachIndex
    )

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 720 })
    }

    // 1. Guest opens novel page, jumps via header rating link to #ratings-section.
    await page.goto(`/truyen/${lanternNovel.slug}`)

    const headerRatingLink = page.locator('a[href="#ratings-section"]')
    await expect(headerRatingLink).toBeVisible()
    await headerRatingLink.click()

    const ratingsSection = page.locator("#ratings-section")
    await expect(
      ratingsSection.getByRole("heading", { level: 2, name: "Đánh giá" })
    ).toBeVisible()

    // Guest sees sign-in CTA and no star radio form.
    await expect(
      ratingsSection.getByRole("link", { name: "Đăng nhập để đánh giá" })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(`/truyen/${lanternNovel.slug}`)}`
    )
    await expect(ratingsSection.getByRole("radiogroup")).toHaveCount(0)

    // Seeded public ratings render as plain text.
    await expect(
      ratingsSection.getByText("Kết truyện gọn và ấm áp.")
    ).toBeVisible()

    await assertNoHorizontalOverflow(page)
    // Firefox renderer intermittently crashes in axe.analyze() on novel pages (tracked in P6).
    if (browserName !== "firefox") {
      await assertAccessible(page, undefined, { settleLayout: true })
    }

    // 2. Signed-in member creates (keyboard, score-only), edits (with review), and deletes on project-isolated novel.
    // Fresh local account per run avoids hitting the per-user 20/hour rating rate limit across repeated E2E runs.
    const uniqueSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const { origin } = await signInTempRatingsMember(
      page,
      baseURL,
      `e2e-ratings-live-${testInfo.project.name}-${uniqueSuffix}`
    )

    try {
      if (new URL(page.url()).pathname === `/truyen/${liveSlug}`) {
        await page.reload()
      } else {
        await page.goto(`/truyen/${liveSlug}#ratings-section`)
      }
      await expect(
        ratingsSection.getByRole("heading", { level: 3, name: "Đánh giá truyện này" })
      ).toBeVisible()

      const initialCount = await readRatingCountFromSummary(page)

      // Star radio group keyboard navigation (ArrowRight) & >= 24x24px hit targets.
      const star1 = ratingsSection.getByRole("radio", { name: /1 sao/ })
      const star5 = ratingsSection.getByRole("radio", { name: /5 sao/ })
      await expect(star1).toBeVisible()

      const box = await star1.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.width).toBeGreaterThanOrEqual(24)
      expect(box!.height).toBeGreaterThanOrEqual(24)

      await star1.focus()
      await expect(star1).toBeFocused()
      for (const nextStar of [2, 3, 4, 5]) {
        await page.keyboard.press("ArrowRight")
        const target = ratingsSection.getByRole("radio", {
          name: new RegExp(`${nextStar} sao`),
        })
        await expect(target).toBeFocused()
        await expect(target).toHaveAttribute("aria-checked", "true")
      }
      await expect(star5).toBeFocused()
      await expect(star5).toHaveAttribute("aria-checked", "true")

      // Submit score-only rating (review: null so async AI moderation does not run) -> verify router.refresh() updates summary.
      const putCreatePromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/novels/${liveSlug}/rating`) &&
          res.request().method() === "PUT"
      )
      await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
      const putCreateRes = await putCreatePromise
      expect(putCreateRes.status()).toBe(200)

      const myCard = ratingsSection.getByTestId("my-rating-card")
      await expect(myCard).toBeVisible()
      await expect(myCard.getByRole("img", { name: "5 trên 5 sao" })).toBeVisible()
      await expect(
        myCard.getByText("Chỉ chấm điểm, không kèm nhận xét.")
      ).toBeVisible()

      await expect
        .poll(() => readRatingCountFromSummary(page), { timeout: 10_000 })
        .toBe(initialCount + 1)

      // Edit rating: change to 4 stars via ArrowLeft and add plain-text review.
      await myCard.getByRole("button", { name: "Chỉnh sửa" }).click()
      const editStar5 = ratingsSection.getByRole("radio", { name: /5 sao/ })
      const editStar4 = ratingsSection.getByRole("radio", { name: /4 sao/ })
      await editStar5.focus()
      await page.keyboard.press("ArrowLeft")
      await expect(editStar4).toBeFocused()
      await expect(editStar4).toHaveAttribute("aria-checked", "true")

      const reviewText = "Cốt truyện cuốn hút, dịch tự nhiên và dễ đọc."
      const reviewField = ratingsSection.getByLabel(/Nhận xét/)
      await reviewField.fill(reviewText)
      await expect(
        ratingsSection.getByText(`${reviewText.length} / 1.000 ký tự`)
      ).toBeVisible()

      const putEditPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/novels/${liveSlug}/rating`) &&
          res.request().method() === "PUT"
      )
      const editRefreshPromise = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname === `/truyen/${liveSlug}` &&
          res.request().headers()["rsc"] === "1"
      )
      await ratingsSection.getByRole("button", { name: "Lưu thay đổi" }).click()
      const putEditRes = await putEditPromise
      expect(putEditRes.status()).toBe(200)
      await (await editRefreshPromise).finished()

      await expect(myCard).toBeVisible()
      await expect(myCard.getByRole("img", { name: "4 trên 5 sao" })).toBeVisible()
      await expect(myCard.getByText(reviewText)).toBeVisible()

      // Delete rating via ConfirmDialog -> verify form returns and summary refreshes back to initialCount.
      await myCard.getByRole("button", { name: "Xóa đánh giá" }).click()
      const confirmDialog = page.getByRole("alertdialog")
      await expect(confirmDialog).toBeVisible()
      await expect(
        confirmDialog.getByRole("button", { name: "Hủy" })
      ).toBeFocused()

      const deletePromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/novels/${liveSlug}/rating`) &&
          res.request().method() === "DELETE"
      )
      await confirmDialog.getByRole("button", { name: "Xóa đánh giá" }).click()
      const deleteRes = await deletePromise
      expect(deleteRes.status()).toBe(204)

      await expect(myCard).toHaveCount(0)
      await expect(
        ratingsSection.getByRole("heading", { level: 3, name: "Đánh giá truyện này" })
      ).toBeVisible()

      await expect
        .poll(() => readRatingCountFromSummary(page), { timeout: 10_000 })
        .toBe(initialCount)

      // Check 375px mobile layout & axe.
      await dismissToasts(page)
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
      }
      await assertNoHorizontalOverflow(page)
      if (browserName !== "firefox") {
        await assertAccessible(page)
      }
    } finally {
      await page.request.delete(`/api/v1/novels/${liveSlug}/rating`, {
        headers: { Origin: origin },
      })
    }

    runtime.assertClean()
  })

  test("author viewing their own novel sees notice instead of rating form (live API)", async ({
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page)
    await stubMissingLocalStickers(page)
    const { origin } = resolveBaseOrigin(baseURL)
    const { lanternNovel } = CATALOG_E2E_DATA

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 720 })
    }

    const signInRes = await page.request.post("/api/v1/auth/sign-in", {
      headers: { Origin: origin },
      data: {
        email: "seed-author@example.test",
        password: SEED_LOCAL_PASSWORD,
      },
    })
    expect(signInRes.ok()).toBe(true)

    await page.goto(`/truyen/${lanternNovel.slug}#ratings-section`)
    const ratingsSection = page.locator("#ratings-section")
    await expect(
      ratingsSection.getByText(/không thể tự đánh giá tác phẩm của mình/i)
    ).toBeVisible()
    await expect(ratingsSection.getByRole("radiogroup")).toHaveCount(0)
    await expect(
      ratingsSection.getByRole("button", { name: "Gửi đánh giá" })
    ).toHaveCount(0)

    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })

  test("handles 422, 403 muted (ISO & infinity), 403 self-rating, 404, 429 without auto-retry, AI moderation refetch, cursor pagination, and report dialog", async ({
    page,
    baseURL,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 404, 422, 429],
    })
    const { lanternNovel } = CATALOG_E2E_DATA

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 720 })
    }

    await signInTempRatingsMember(
      page,
      baseURL,
      `e2e-ratings-stub-${testInfo.project.name}`
    )

    const otherRating1 = makeStubRating({
      id: communityFixtureId(601),
      score: 5,
      review: "Nhận xét công khai trang một.",
      user: {
        ...communityUserFixtures[1],
        displayName: "Độc giả Minh Anh",
        username: "minh_anh",
      },
    })
    const hiddenOtherRating = makeStubRating({
      id: communityFixtureId(602),
      score: 1,
      review: "Nội dung bị ẩn không được lộ ra.",
      moderationStatus: "rejected",
      user: {
        ...communityUserFixtures[2],
        displayName: "Độc giả Bị Ẩn",
        username: "bi_an",
      },
    })
    const otherRatingPage2 = makeStubRating({
      id: communityFixtureId(603),
      score: 4,
      review: "Nhận xét công khai trang hai.",
      user: {
        ...communityUserFixtures[2],
        displayName: "Độc giả Hải Nam",
        username: "hai_nam",
      },
    })

    const myApprovedRating = makeStubRating({
      id: communityFixtureId(610),
      score: 5,
      review: "Nhận xét sẽ bị kiểm duyệt AI gắn cờ sau khi lưu.",
      moderationStatus: "approved",
      isMine: true,
      user: communityUserFixtures[0],
    })
    const myRejectedRating = makeStubRating({
      ...myApprovedRating,
      moderationStatus: "rejected",
    })

    let listMode: "initial" | "after_ai_reject" | "rate_limited_once" = "initial"
    let getListCalls = 0
    let putMode:
      | "422"
      | "403_muted_iso"
      | "403_muted_infinity"
      | "403_self"
      | "404"
      | "429_then_ok" = "422"
    let put429Calls = 0
    let capturedReportPayload: unknown = null

    await page.route("**/api/v1/comments*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], nextCursor: null }),
      })
    })

    await page.route(
      `**/api/v1/novels/${lanternNovel.slug}/ratings*`,
      async (route) => {
        getListCalls += 1
        const url = new URL(route.request().url())
        const cursor = url.searchParams.get("cursor")

        if (listMode === "rate_limited_once") {
          listMode = "after_ai_reject"
          await route.fulfill({
            status: 429,
            contentType: "application/problem+json",
            headers: { "Retry-After": "15" },
            body: JSON.stringify({
              type: "about:blank",
              title: "Too Many Requests",
              status: 429,
              code: "RATE_LIMITED",
              retryAfter: 15,
            }),
          })
          return
        }

        if (cursor === "cursor-page-2") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(
              ratingPageSchema.parse({
                items: [otherRatingPage2],
                nextCursor: null,
                mine: listMode === "after_ai_reject" ? myRejectedRating : null,
              })
            ),
          })
          return
        }

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            ratingPageSchema.parse({
              items: [otherRating1, hiddenOtherRating],
              nextCursor: "cursor-page-2",
              mine: listMode === "after_ai_reject" ? myRejectedRating : null,
            })
          ),
        })
      }
    )

    await page.route(
      `**/api/v1/novels/${lanternNovel.slug}/rating`,
      async (route) => {
        if (route.request().method() !== "PUT") {
          await route.fallback()
          return
        }
        if (putMode === "422") {
          await route.fulfill({
            status: 422,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              code: "CONTENT_BLOCKED",
              reason: "Nhận xét chứa từ ngữ bị cấm",
            }),
          })
          return
        }
        if (putMode === "403_muted_iso") {
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "about:blank",
              title: "Forbidden",
              status: 403,
              code: "FORBIDDEN",
              detail: "Bạn đang bị hạn chế viết bình luận, nhận xét",
              mutedUntil: "2026-12-20T10:30:00+07:00",
            }),
          })
          return
        }
        if (putMode === "403_muted_infinity") {
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "about:blank",
              title: "Forbidden",
              status: 403,
              code: "FORBIDDEN",
              detail: "Bạn đang bị hạn chế viết bình luận, nhận xét",
              mutedUntil: "infinity",
            }),
          })
          return
        }
        if (putMode === "403_self") {
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "about:blank",
              title: "Forbidden",
              status: 403,
              code: "FORBIDDEN",
              detail: "Không tự đánh giá truyện của mình",
            }),
          })
          return
        }
        if (putMode === "404") {
          await route.fulfill({
            status: 404,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "FORBIDDEN",
              detail: "Không tìm thấy truyện",
            }),
          })
          return
        }

        put429Calls += 1
        if (put429Calls === 1) {
          await route.fulfill({
            status: 429,
            contentType: "application/problem+json",
            headers: { "Retry-After": "12" },
            body: JSON.stringify({
              type: "about:blank",
              title: "Too Many Requests",
              status: 429,
              code: "RATE_LIMITED",
              retryAfter: 12,
            }),
          })
          return
        }

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(myApprovedRating),
        })
      }
    )

    await page.route("**/api/v1/reports", async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback()
        return
      }
      capturedReportPayload = route.request().postDataJSON()
      const parsed = reportInputSchema.parse(capturedReportPayload)
      expect(parsed.targetType).toBe("rating")
      expect(parsed.targetId).toBe(otherRating1.id)
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: communityFixtureId(799) }),
      })
    })

    await page.goto(`/truyen/${lanternNovel.slug}#ratings-section`)
    const ratingsSection = page.locator("#ratings-section")

    // Defense-in-depth: approved public review renders; rejected review of others does NOT render.
    await expect(
      ratingsSection.getByText("Nhận xét công khai trang một.")
    ).toBeVisible()
    await expect(
      ratingsSection.getByText("Nội dung bị ẩn không được lộ ra.")
    ).toHaveCount(0)

    // Report another reader's review via shared ReportDialog (targetType: "rating").
    await ratingsSection
      .getByRole("button", { name: "Báo cáo nhận xét của Độc giả Minh Anh" })
      .click()
    const reportDialog = page.getByRole("dialog", { name: "Báo cáo vi phạm" })
    await expect(reportDialog).toBeVisible()
    await reportDialog.getByText("Spam, quảng cáo hoặc liên kết rác").click()
    await reportDialog
      .getByLabel(/Chi tiết bổ sung/)
      .fill("Quảng cáo đường dẫn không liên quan.")
    await reportDialog.getByRole("button", { name: "Gửi báo cáo" }).click()
    await expect(reportDialog).toHaveCount(0)
    expect(capturedReportPayload).toEqual({
      targetType: "rating",
      targetId: otherRating1.id,
      reason: "spam",
      detail: "Quảng cáo đường dẫn không liên quan.",
    })

    // Select 5 stars and write a review to test mutation error states.
    await ratingsSection.getByRole("radio", { name: /5 sao/ }).click()
    const reviewField = ratingsSection.getByLabel(/Nhận xét/)
    await reviewField.fill("Nhận xét thử nghiệm.")

    // 422 CONTENT_BLOCKED -> field error & focus on textarea.
    putMode = "422"
    await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(
      ratingsSection.getByText("Nhận xét chứa từ ngữ bị cấm")
    ).toBeVisible()
    await expect(reviewField).toBeFocused()

    // 403 muted with ISO mutedUntil -> formatted in vi-VN (Asia/Ho_Chi_Minh).
    putMode = "403_muted_iso"
    await reviewField.fill("Nhận xét khi bị hạn chế tạm thời.")
    await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(
      ratingsSection.getByRole("alert").filter({ hasText: /10:30/ })
    ).toContainText(/20\/12\/2026|20\/12\/26/)

    // 403 muted with "infinity".
    putMode = "403_muted_infinity"
    await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(
      ratingsSection.getByText(/hạn chế viết nhận xét vô thời hạn/i)
    ).toBeVisible()

    // 403 other (author self-rating detail from server).
    putMode = "403_self"
    await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(
      ratingsSection.getByText("Không tự đánh giá truyện của mình")
    ).toBeVisible()

    // 404 (code FORBIDDEN) -> novel unavailable.
    putMode = "404"
    await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(
      ratingsSection.getByText(/không còn tồn tại hoặc hiện không khả dụng/i)
    ).toBeVisible()

    // 429 RATE_LIMITED on PUT -> no automatic retry, manual retry succeeds.
    putMode = "429_then_ok"
    await ratingsSection.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(
      ratingsSection.getByText(/thử lại sau 12 giây/i)
    ).toBeVisible()
    expect(put429Calls).toBe(1)

    const refreshAfterSavePromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === `/truyen/${lanternNovel.slug}` &&
        res.request().headers()["rsc"] === "1"
    )
    await ratingsSection.getByRole("button", { name: "Thử lại" }).click()
    expect(put429Calls).toBe(2)
    await expect(ratingsSection.getByTestId("my-rating-card")).toBeVisible()
    await (await refreshAfterSavePromise).finished()
    await page.waitForLoadState("networkidle")

    // Simulate GET 429 (no auto-retry) + refetch after async AI moderation flips mine -> rejected + cursor pagination.
    listMode = "rate_limited_once"
    getListCalls = 0
    await page.reload()
    await expect(
      ratingsSection.getByText(/thử lại sau 15 giây/i)
    ).toBeVisible()
    expect(getListCalls).toBe(1)

    await ratingsSection.getByRole("button", { name: "Thử lại" }).click()
    const myCard = ratingsSection.getByTestId("my-rating-card")
    await expect(myCard).toBeVisible()
    await expect(myCard.getByText("Bị từ chối")).toBeVisible()
    await expect(myCard.getByText("Nhận xét bị ẩn")).toBeVisible()
    await expect(
      myCard.getByRole("button", { name: /kháng nghị/i })
    ).toHaveCount(0)

    // Cursor pagination ("Xem thêm đánh giá").
    await ratingsSection
      .getByRole("button", { name: "Xem thêm đánh giá" })
      .click()
    await expect(
      ratingsSection.getByText("Nhận xét công khai trang hai.")
    ).toBeVisible()

    runtime.assertClean()
  })
})
