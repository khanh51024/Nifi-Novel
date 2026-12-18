import { expect, type Locator, type Page, test } from "@playwright/test"

import {
  commentPageSchema,
  type CommentPage,
} from "../../src/lib/contracts/community"
import { contentStatusSchema } from "../../src/lib/contracts/content-status"
import {
  communityFixtureId,
  communityFixtureTime,
  communityUserFixtures,
} from "../../src/lib/contracts/fixtures/community"
import {
  studioChapterFixtures,
  studioNovelDetailFixtures,
} from "../../src/lib/contracts/fixtures/studio"
import {
  ratingPageSchema,
  ratingSchema,
} from "../../src/lib/contracts/rating"
import {
  studioChapterDetailSchema,
  studioChapterPageSchema,
  studioNovelDetailSchema,
  studioNovelPageSchema,
} from "../../src/lib/contracts/studio"
import { appealInputSchema } from "../../src/lib/schemas/moderation"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

const TINY_SVG_DATA_URI = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#2d4a6a"/></svg>'
)}`

async function signInSeedUser(
  page: Page,
  baseURL: string | undefined,
  email: string
) {
  const { origin } = resolveBaseOrigin(baseURL)
  const res = await page.request.post("/api/v1/auth/sign-in", {
    headers: { Origin: origin },
    data: { email, password: SEED_LOCAL_PASSWORD },
  })
  return { ok: res.ok(), origin }
}

async function signInMemberUser(
  page: Page,
  baseURL: string | undefined,
  email: string
) {
  const { origin } = resolveBaseOrigin(baseURL)
  const credentials = {
    headers: { Origin: origin },
    data: { email, password: SEED_LOCAL_PASSWORD },
  }
  let res = await page.request.post("/api/v1/auth/sign-in", credentials)
  if (res.status() === 401) {
    const signUpRes = await page.request.post("/api/v1/auth/sign-up", credentials)
    if (signUpRes.ok()) {
      res = await page.request.post("/api/v1/auth/sign-in", credentials)
    }
  }
  return { ok: res.ok(), origin }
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

async function waitForDialogStable(page: Page, dialog: Locator) {
  await expect(dialog).toBeVisible()
  await dialog.evaluate(async (el) => {
    await Promise.all(
      el
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined))
    )
  })
  await page
    .locator('[data-slot="sheet-overlay"], [data-slot="dialog-overlay"]')
    .evaluateAll(async (overlays) => {
      await Promise.all(
        overlays.flatMap((overlay) =>
          overlay
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished.catch(() => undefined))
        )
      )
    })
  await expect(dialog).toHaveCSS("opacity", "1")
}

test.describe("F20 ModerationNotice & Content Status (P5-10)", () => {
  test("Studio novels & chapters: lazy fetch, rejected chapter reason as plain text + one-time appeal, NOT_AVAILABLE, 429 vi-VN, MATURE_ONLY rule, Esc focus return", async ({
    page,
    baseURL,
  }) => {
    const auth = await signInSeedUser(
      page,
      baseURL,
      "seed-author@example.test"
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const runtime = await trackRuntimeErrors(page, { allowStatuses: [429] })

    const draftNovel = studioNovelDetailSchema.parse({
      ...studioNovelDetailFixtures[0]!,
      coverUrl: TINY_SVG_DATA_URI,
      coverPreviewUrl: TINY_SVG_DATA_URI,
    })

    // Approved mature novel with published chapters, not hidden, no pending revision:
    // Per spec, must NOT show ModerationNotice just because isMature is true.
    const approvedMatureNovel = studioNovelDetailSchema.parse({
      ...studioNovelDetailFixtures[2]!,
      id: "00000000-0000-4000-8000-000000008101",
      title: "Hành trình trưởng thành 18+",
      state: "approved",
      isHidden: false,
      isMature: true,
      pendingRevision: null,
      chapterCounts: { draft: 0, pending: 0, published: 5, rejected: 0 },
      coverUrl: TINY_SVG_DATA_URI,
      coverPreviewUrl: TINY_SVG_DATA_URI,
    })

    const targetNovel = studioNovelDetailSchema.parse({
      ...studioNovelDetailFixtures[2]!,
      coverUrl: TINY_SVG_DATA_URI,
      coverPreviewUrl: TINY_SVG_DATA_URI,
    })

    const baseChapters = studioChapterFixtures
      .filter((entry) => entry.novelId === targetNovel.id)
      .map((entry) => studioChapterDetailSchema.parse({ ...entry.detail }))

    const rejectedChapter = studioChapterDetailSchema.parse({
      ...(baseChapters[0] ?? studioChapterFixtures[0]!.detail),
      id: "00000000-0000-4000-8000-000000008201",
      number: 1,
      title: "Chương bị từ chối kiểm duyệt",
      state: "rejected",
      pendingRevision: null,
      lastDecision: {
        queueId: "00000000-0000-4000-8000-000000008301",
        approved: false,
        reason: '<script>alert("xss")</script> Nội dung chứa liên kết ngoài.',
        decidedAt: communityFixtureTime(5),
        canAppeal: true,
      },
    })

    const notAvailableChapter = studioChapterDetailSchema.parse({
      ...(baseChapters[1] ?? studioChapterFixtures[0]!.detail),
      id: "00000000-0000-4000-8000-000000008202",
      number: 2,
      title: "Chương không khả dụng",
      state: "draft",
      pendingRevision: null,
      lastDecision: null,
    })

    const rateLimitedChapter = studioChapterDetailSchema.parse({
      ...(baseChapters[2] ?? studioChapterFixtures[0]!.detail),
      id: "00000000-0000-4000-8000-000000008203",
      number: 3,
      title: "Chương kiểm tra giới hạn 429",
      state: "pending",
      pendingRevision: null,
      lastDecision: null,
    })

    const statusRequests: string[] = []
    const appealsSubmitted: Array<{ queueId: string; message: string }> = []
    let chapterAppealed = false

    await page.route(/\/api\/v1\/studio\/novels(\/.*)?(\?.*)?$/, async (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === "/api/v1/studio/novels") {
        const body = studioNovelPageSchema.parse({
          items: [draftNovel, approvedMatureNovel],
          nextCursor: null,
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(body),
        })
        return
      }
      if (url.pathname === `/api/v1/studio/novels/${targetNovel.id}`) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(targetNovel),
        })
        return
      }
      if (url.pathname === `/api/v1/studio/novels/${targetNovel.id}/chapters`) {
        const body = studioChapterPageSchema.parse({
          items: [rejectedChapter, notAvailableChapter, rateLimitedChapter],
          nextCursor: null,
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(body),
        })
        return
      }
      await route.continue()
    })

    await page.route("**/api/v1/content-status/*/*", async (route) => {
      const url = new URL(route.request().url())
      const parts = url.pathname.split("/")
      const type = parts[parts.length - 2] ?? ""
      const id = parts[parts.length - 1] ?? ""
      statusRequests.push(`${type}/${id}`)

      if (type === "novel" && id === draftNovel.id) {
        const payload = contentStatusSchema.parse({
          type: "novel",
          id,
          visible: false,
          reasons: [
            { code: "NOVEL_DRAFT", reason: null, queueId: null, canAppeal: false },
            { code: "MATURE_ONLY", reason: null, queueId: null, canAppeal: false },
          ],
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(payload),
        })
        return
      }

      if (type === "chapter" && id === rejectedChapter.id) {
        const payload = contentStatusSchema.parse({
          type: "chapter",
          id,
          visible: false,
          reasons: [
            {
              code: "CHAPTER_REJECTED",
              reason: '<script>alert("xss")</script> Nội dung chứa liên kết ngoài.',
              queueId: "00000000-0000-4000-8000-000000008301",
              canAppeal: !chapterAppealed,
            },
          ],
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(payload),
        })
        return
      }

      if (type === "chapter" && id === notAvailableChapter.id) {
        const payload = contentStatusSchema.parse({
          type: "chapter",
          id,
          visible: false,
          reasons: [
            {
              code: "NOT_AVAILABLE",
              reason: null,
              queueId: null,
              canAppeal: false,
            },
          ],
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(payload),
        })
        return
      }

      if (type === "chapter" && id === rateLimitedChapter.id) {
        await route.fulfill({
          status: 429,
          contentType: "application/problem+json",
          headers: { "Retry-After": "1200" },
          body: JSON.stringify({
            type: "/errors/rate-limited",
            title: "Quá giới hạn truy cập",
            status: 429,
            code: "RATE_LIMITED",
            retryAfter: 1200,
            requestId: "req-cs-429",
          }),
        })
        return
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          contentStatusSchema.parse({
            type: "novel",
            id,
            visible: false,
            reasons: [{ code: "NOT_AVAILABLE" }],
          })
        ),
      })
    })

    await page.route("**/api/v1/moderation/*/appeal", async (route) => {
      const url = new URL(route.request().url())
      const parts = url.pathname.split("/")
      const queueId = parts[parts.length - 2] ?? ""
      const raw = route.request().postDataJSON() as Record<string, unknown>
      const parsed = appealInputSchema.parse(raw)
      appealsSubmitted.push({ queueId, message: parsed.message })
      chapterAppealed = true
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          queueId: "00000000-0000-4000-8000-000000008399",
        }),
      })
    })

    try {
      // 1. UI-13 Studio Novels: lazy fetch + MATURE_ONLY rule + Esc focus return
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto("/studio")

      const draftCard = page
        .locator('[data-slot="card"]')
        .filter({ hasText: draftNovel.title })
        .first()
      await expect(draftCard).toBeVisible()

      const matureCard = page
        .locator('[data-slot="card"]')
        .filter({ hasText: approvedMatureNovel.title })
        .first()
      await expect(matureCard).toBeVisible()

      // Approved mature novel with published chapters must NOT show notice button
      await expect(
        matureCard.getByRole("button", { name: "Vì sao không hiển thị?" })
      ).toHaveCount(0)

      // Lazy fetch: zero content-status requests before clicking
      expect(statusRequests).toEqual([])

      const novelTrigger = draftCard.getByRole("button", {
        name: "Vì sao không hiển thị?",
      })
      await novelTrigger.click()

      const novelPopover = page.getByRole("dialog", {
        name: "Trạng thái hiển thị",
      })
      await expect(novelPopover).toBeVisible()
      await expect(
        novelPopover.getByText("Truyện đang là bản nháp, chưa gửi duyệt.")
      ).toBeVisible()
      await expect(
        novelPopover.getByText(
          "Truyện gắn nhãn 18+, chỉ hiện với người đã bật xem 18+."
        )
      ).toBeVisible()
      await expect(
        novelPopover.getByRole("button", { name: "Gửi duyệt" })
      ).toBeVisible()
      expect(statusRequests).toEqual([`novel/${draftNovel.id}`])

      // Escape closes Popover and returns focus to trigger button
      await page.keyboard.press("Escape")
      await expect(novelPopover).toBeHidden()
      await expect(novelTrigger).toBeFocused()

      // 2. UI-15 Studio Chapters: rejected chapter plain text + one-time appeal + NOT_AVAILABLE + 429
      await page.goto(`/studio/truyen/${targetNovel.id}/chuong`)
      const table = page.locator("table")
      await expect(table).toBeVisible()
      expect(statusRequests).toEqual([`novel/${draftNovel.id}`])

      // 2a. Rejected chapter: plain text reason + appeal once
      const rejectedRow = table
        .locator("tbody tr")
        .filter({ hasText: rejectedChapter.title! })
        .first()
      const rejectedTrigger = rejectedRow.getByRole("button", {
        name: "Vì sao không hiển thị?",
      })
      await rejectedTrigger.click()

      const chapterPopover = page.getByRole("dialog", {
        name: "Trạng thái hiển thị",
      })
      await expect(chapterPopover).toBeVisible()
      await expect(
        chapterPopover.getByText("Chương bị từ chối hoặc bị gỡ.")
      ).toBeVisible()
      // XSS payload rendered strictly as plain text, zero <script> elements inside dialog
      await expect(
        chapterPopover.getByText(
          '<script>alert("xss")</script> Nội dung chứa liên kết ngoài.'
        )
      ).toBeVisible()
      await expect(chapterPopover.locator("script")).toHaveCount(0)

      await chapterPopover.getByRole("button", { name: "Kháng nghị" }).click()
      const appealDialog = page.getByRole("dialog", {
        name: "Yêu cầu xem xét lại quyết định kiểm duyệt",
      })
      await expect(appealDialog).toBeVisible()
      await appealDialog
        .getByLabel(/Lý do yêu cầu xem xét lại/)
        .fill("Tôi đã gỡ bỏ toàn bộ liên kết ngoài khỏi chương này.")
      await appealDialog
        .getByRole("button", { name: "Gửi yêu cầu xem xét lại" })
        .click()
      await expect(appealDialog).toBeHidden()
      expect(appealsSubmitted).toHaveLength(1)

      // After appeal: button is hidden and "Đã gửi yêu cầu xem xét lại" is displayed
      await expect(
        chapterPopover.getByRole("button", { name: "Kháng nghị" })
      ).toHaveCount(0)
      await expect(
        chapterPopover.getByText("Đã gửi yêu cầu xem xét lại")
      ).toBeVisible()

      await dismissToasts(page)
      await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(0)
      await waitForDialogStable(page, chapterPopover)
      await assertAccessible(page, /Quản lý chương/)

      await page.keyboard.press("Escape")
      await expect(chapterPopover).toBeHidden()
      await expect(rejectedTrigger).toBeFocused()

      // 2b. NOT_AVAILABLE
      const notAvailRow = table
        .locator("tbody tr")
        .filter({ hasText: notAvailableChapter.title! })
        .first()
      await notAvailRow
        .getByRole("button", { name: "Vì sao không hiển thị?" })
        .click()
      await expect(
        chapterPopover.getByText("Không tìm thấy nội dung này.")
      ).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(chapterPopover).toBeHidden()

      // 2c. 429 with vi-VN formatted Retry-After (1.200 giây)
      const rateLimitRow = table
        .locator("tbody tr")
        .filter({ hasText: rateLimitedChapter.title! })
        .first()
      await rateLimitRow
        .getByRole("button", { name: "Vì sao không hiển thị?" })
        .click()
      await expect(
        chapterPopover.getByText(/thử lại sau 1\.200 giây/)
      ).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(chapterPopover).toBeHidden()

      await assertNoHorizontalOverflow(page)

      // 3. Mobile 375px Sheet behavior
      await page.setViewportSize({ width: 375, height: 812 })
      const mobileCard = page
        .locator('[data-slot="card"]')
        .filter({ hasText: rejectedChapter.title! })
        .first()
      const mobileTrigger = mobileCard.getByRole("button", {
        name: "Vì sao không hiển thị?",
      })
      await mobileTrigger.click()
      const mobileSheet = page.getByRole("dialog", {
        name: "Trạng thái hiển thị",
      })
      await expect(mobileSheet).toBeVisible()
      await expect(
        mobileSheet.getByText("Chương bị từ chối hoặc bị gỡ.")
      ).toBeVisible()
      await waitForDialogStable(page, mobileSheet)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page, /Quản lý chương/)

      await page.keyboard.press("Escape")
      await expect(mobileSheet).toBeHidden()
      await expect(mobileTrigger).toBeFocused()

      runtime.assertClean()
    } finally {
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })

  test("My hidden/pending comment and rating show lazy ModerationNotice with reasons & Esc focus return", async ({
    page,
    baseURL,
  }, testInfo) => {
    const auth = await signInMemberUser(
      page,
      baseURL,
      `e2e-cs-member-${testInfo.project.name}@example.test`
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA
    const viewer = communityUserFixtures[0]!
    const otherUser = communityUserFixtures[1]!

    const myRejectedCommentId = communityFixtureId(4101)
    const otherApprovedCommentId = communityFixtureId(4102)
    const myRejectedRatingId = communityFixtureId(4201)
    const statusRequests: string[] = []

    await page.route("**/api/v1/stickers", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ packs: [] }),
      })
    })

    await page.route("**/api/v1/comments*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue()
        return
      }
      const payload: CommentPage = commentPageSchema.parse({
        items: [
          {
            id: myRejectedCommentId,
            novelId: featuredNovel.id,
            chapterId: null,
            parentId: null,
            author: viewer,
            body: "Bình luận của tôi đang bị ẩn để kiểm tra notice.",
            gif: null,
            sticker: null,
            isSpoiler: false,
            isDeleted: false,
            moderationStatus: "rejected",
            hiddenReason: "Bình luận chưa phù hợp hướng dẫn cộng đồng.",
            isMine: true,
            canDelete: true,
            canAppeal: true,
            appealQueueId: communityFixtureId(4301),
            editableUntil: null,
            reactionCounts: {
              like: 0,
              love: 0,
              haha: 0,
              wow: 0,
              sad: 0,
              angry: 0,
            },
            reactionTotal: 0,
            myReaction: null,
            replyCount: 0,
            firstReplies: [],
            createdAt: communityFixtureTime(5),
            editedAt: null,
          },
          {
            id: otherApprovedCommentId,
            novelId: featuredNovel.id,
            chapterId: null,
            parentId: null,
            author: otherUser,
            body: "Bình luận công khai của độc giả khác.",
            gif: null,
            sticker: null,
            isSpoiler: false,
            isDeleted: false,
            moderationStatus: "approved",
            hiddenReason: null,
            isMine: false,
            canDelete: false,
            canAppeal: false,
            appealQueueId: null,
            editableUntil: null,
            reactionCounts: {
              like: 1,
              love: 0,
              haha: 0,
              wow: 0,
              sad: 0,
              angry: 0,
            },
            reactionTotal: 1,
            myReaction: null,
            replyCount: 0,
            firstReplies: [],
            createdAt: communityFixtureTime(4),
            editedAt: null,
          },
        ],
        nextCursor: null,
      })
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(payload),
      })
    })

    await page.route(
      `**/api/v1/novels/${featuredNovel.slug}/ratings*`,
      async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue()
          return
        }
        const myRating = ratingSchema.parse({
          id: myRejectedRatingId,
          novelId: featuredNovel.id,
          user: viewer,
          score: 4,
          review: "Nhận xét của tôi đang bị ẩn để kiểm tra trạng thái.",
          moderationStatus: "rejected",
          isMine: true,
          createdAt: communityFixtureTime(5),
          updatedAt: communityFixtureTime(5),
        })
        const pageBody = ratingPageSchema.parse({
          items: [myRating],
          nextCursor: null,
          mine: myRating,
        })
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(pageBody),
        })
      }
    )

    await page.route("**/api/v1/content-status/*/*", async (route) => {
      const url = new URL(route.request().url())
      const parts = url.pathname.split("/")
      const type = parts[parts.length - 2] ?? ""
      const id = parts[parts.length - 1] ?? ""
      statusRequests.push(`${type}/${id}`)

      if (type === "comment" && id === myRejectedCommentId) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            contentStatusSchema.parse({
              type: "comment",
              id,
              visible: false,
              reasons: [
                {
                  code: "COMMENT_REJECTED",
                  reason: "Ngôn từ công kích cá nhân.",
                  queueId: communityFixtureId(4301),
                  canAppeal: true,
                },
              ],
            })
          ),
        })
        return
      }

      if (type === "rating" && id === myRejectedRatingId) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            contentStatusSchema.parse({
              type: "rating",
              id,
              visible: false,
              reasons: [
                {
                  code: "RATING_REJECTED",
                  reason: "Nhận xét chứa quảng cáo.",
                  queueId: communityFixtureId(4302),
                  canAppeal: true,
                },
              ],
            })
          ),
        })
        return
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          contentStatusSchema.parse({
            type: "comment",
            id,
            visible: false,
            reasons: [{ code: "NOT_AVAILABLE" }],
          })
        ),
      })
    })

    try {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(`/truyen/${featuredNovel.slug}#ratings-section`)

      const myRatingCard = page.getByTestId("my-rating-card")
      await expect(myRatingCard).toBeVisible()

      const commentsSection = page.locator("#comments-section")
      await commentsSection.scrollIntoViewIfNeeded()

      const myComment = commentsSection.locator(`#comment-${myRejectedCommentId}`)
      const otherComment = commentsSection.locator(
        `#comment-${otherApprovedCommentId}`
      )
      await expect(myComment).toBeVisible()
      await expect(otherComment).toBeVisible()

      // Other user's approved comment has no ModerationNotice button
      await expect(
        otherComment.getByRole("button", { name: "Vì sao không hiển thị?" })
      ).toHaveCount(0)

      // Lazy fetch: still zero requests before clicking
      expect(statusRequests).toEqual([])

      // 1. Open notice on own hidden comment
      const commentNoticeBtn = myComment.getByRole("button", {
        name: "Vì sao không hiển thị?",
      })
      await commentNoticeBtn.click()
      const dialog = page.getByRole("dialog", { name: "Trạng thái hiển thị" })
      await expect(dialog).toBeVisible()
      await expect(
        dialog.getByText("Bình luận bị từ chối hoặc bị gỡ.")
      ).toBeVisible()
      await expect(
        dialog.getByText("Ngôn từ công kích cá nhân.")
      ).toBeVisible()
      expect(statusRequests).toEqual([`comment/${myRejectedCommentId}`])

      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await expect(commentNoticeBtn).toBeFocused()

      // 2. Open notice on own rejected rating
      await myRatingCard.scrollIntoViewIfNeeded()
      const ratingNoticeBtn = myRatingCard.getByRole("button", {
        name: "Vì sao không hiển thị?",
      })
      await ratingNoticeBtn.click()
      await expect(dialog).toBeVisible()
      await expect(
        dialog.getByText("Đánh giá bị từ chối hoặc bị gỡ.")
      ).toBeVisible()
      await expect(dialog.getByText("Nhận xét chứa quảng cáo.")).toBeVisible()
      expect(statusRequests).toEqual([
        `comment/${myRejectedCommentId}`,
        `rating/${myRejectedRatingId}`,
      ])

      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await expect(ratingNoticeBtn).toBeFocused()

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      runtime.assertClean()
    } finally {
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })
})
