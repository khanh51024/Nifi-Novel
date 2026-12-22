import { expect, test } from "@playwright/test"

import { chapterPayloadSchema } from "../../src/lib/contracts/catalog"
import { commentSchema } from "../../src/lib/contracts/community"
import {
  glossaryTermCreatedSchema,
  novelGlossarySchema,
} from "../../src/lib/contracts/glossary"
import { ratingSchema } from "../../src/lib/contracts/rating"
import {
  chapterCreateResultSchema,
  novelCreatedSchema,
} from "../../src/lib/contracts/studio"
import {
  translationEventSchema,
  type TranslationEvent,
} from "../../src/lib/contracts/translation"
import { uuidSchema } from "../../src/lib/schemas/common"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import {
  resolveBaseOrigin,
  waitForHydratedReader,
} from "./helpers/reading-flow"
import { trackRuntimeErrors } from "./helpers/runtime"
import {
  ALL_XSS_PAYLOADS,
  assertNoXssInDom,
  assertSecurityHeaders,
  combineXssPayloads,
  makeSecurityTag,
  signInSeedAccount,
  signUpAndSignInTempMember,
  trackDialogs,
  XSS_PAYLOADS,
} from "./helpers/security"

test.describe("Display security: XSS plain-text rendering & §9.4 headers (P6-01b)", () => {
  test("returns required §9.4 security headers and CSP (with nonce on auth/private routes) without X-Powered-By", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const { featuredNovel } = CATALOG_E2E_DATA

    const publicRoutes: Array<{ path: string; expectNonce: boolean }> = [
      { path: "/", expectNonce: false },
      { path: `/truyen/${featuredNovel.slug}`, expectNonce: false },
      {
        path: `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`,
        expectNonce: false,
      },
      { path: "/dang-nhap", expectNonce: true },
    ]

    for (const route of publicRoutes) {
      const response = await page.request.get(route.path, { maxRedirects: 0 })
      assertSecurityHeaders(response, {
        routeLabel: route.path,
        expectNonce: route.expectNonce,
        expectedStatus: 200,
      })
    }

    const auth = await signUpAndSignInTempMember(
      page.request,
      origin,
      "hdr",
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    try {
      // /me does not have an index page yet (404), but proxy must still attach §9.4 headers + CSP nonce.
      const meResponse = await page.request.get("/me", { maxRedirects: 0 })
      assertSecurityHeaders(meResponse, {
        routeLabel: "/me",
        expectNonce: true,
      })

      // /me/lich-su returns 200 for an authenticated member with full §9.4 headers + CSP nonce.
      const historyResponse = await page.request.get("/me/lich-su", {
        maxRedirects: 0,
      })
      assertSecurityHeaders(historyResponse, {
        routeLabel: "/me/lich-su",
        expectNonce: true,
        expectedStatus: 200,
      })
    } finally {
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })

  test("renders XSS and javascript: payloads as plain text in comments, replies, and ratings", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const { featuredNovel } = CATALOG_E2E_DATA
    const tag = makeSecurityTag(testInfo.project.name)

    const auth = await signUpAndSignInTempMember(
      page.request,
      origin,
      "comm",
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const runtime = await trackRuntimeErrors(page)
    const dialogs = trackDialogs(page)

    const rootCommentBody = combineXssPayloads(`${tag}-root`)
    const replyCommentBody = combineXssPayloads(`${tag}-reply`)
    const chapterCommentBody = combineXssPayloads(`${tag}-chapter`)
    const reviewBody = combineXssPayloads(`${tag}-review`)

    let rootCommentId: string | null = null
    let replyCommentId: string | null = null
    let chapterCommentId: string | null = null
    let createdRating = false

    try {
      // 1. Create novel root comment.
      const rootRes = await page.request.post("/api/v1/comments", {
        headers: {
          Origin: origin,
          "Idempotency-Key": crypto.randomUUID(),
        },
        data: {
          novelId: featuredNovel.id,
          chapterId: null,
          parentId: null,
          body: rootCommentBody,
          gif: null,
          stickerId: null,
          isSpoiler: false,
        },
      })
      expect(rootRes.status(), await rootRes.text()).toBe(201)
      const rootComment = commentSchema.parse(await rootRes.json())
      rootCommentId = rootComment.id

      // 2. Create reply under that root comment.
      const replyRes = await page.request.post("/api/v1/comments", {
        headers: {
          Origin: origin,
          "Idempotency-Key": crypto.randomUUID(),
        },
        data: {
          novelId: featuredNovel.id,
          chapterId: null,
          parentId: rootCommentId,
          body: replyCommentBody,
          gif: null,
          stickerId: null,
          isSpoiler: false,
        },
      })
      expect(replyRes.status(), await replyRes.text()).toBe(201)
      const replyComment = commentSchema.parse(await replyRes.json())
      replyCommentId = replyComment.id

      // 3. Create chapter comment.
      const chapterRes = await page.request.post("/api/v1/comments", {
        headers: {
          Origin: origin,
          "Idempotency-Key": crypto.randomUUID(),
        },
        data: {
          novelId: featuredNovel.id,
          chapterId: featuredNovel.firstChapter.id,
          parentId: null,
          body: chapterCommentBody,
          gif: null,
          stickerId: null,
          isSpoiler: false,
        },
      })
      expect(chapterRes.status(), await chapterRes.text()).toBe(201)
      const chapterComment = commentSchema.parse(await chapterRes.json())
      chapterCommentId = chapterComment.id

      // 4. Create novel rating with review.
      const ratingRes = await page.request.put(
        `/api/v1/novels/${featuredNovel.slug}/rating`,
        {
          headers: { Origin: origin },
          data: {
            score: 5,
            review: reviewBody,
          },
        }
      )
      expect(ratingRes.status(), await ratingRes.text()).toBe(200)
      ratingSchema.parse(await ratingRes.json())
      createdRating = true

      // Verify on novel detail page (/truyen/<slug>): ratings + novel comments + reply.
      // Navigating with #ratings-section triggers RatingsSection immediately without relying on IntersectionObserver timing.
      await page.goto(`/truyen/${featuredNovel.slug}#ratings-section`)

      const ratingsSection = page.locator("#ratings-section")
      await ratingsSection.scrollIntoViewIfNeeded()
      await expect(ratingsSection.getByText(`${tag}-review`)).toBeVisible({
        timeout: 20_000,
      })
      await assertNoXssInDom(page, {
        scope: ratingsSection,
        expectedTexts: [...ALL_XSS_PAYLOADS, `${tag}-review`],
      })

      const commentsSection = page.locator("#comments-section")
      await commentsSection.scrollIntoViewIfNeeded()
      await commentsSection.getByRole("button", { name: "Mới nhất" }).click()
      await expect(commentsSection.getByText(`${tag}-root`)).toBeVisible({
        timeout: 20_000,
      })
      await expect(commentsSection.getByText(`${tag}-reply`)).toBeVisible({
        timeout: 20_000,
      })
      await assertNoXssInDom(page, {
        scope: commentsSection,
        expectedTexts: [...ALL_XSS_PAYLOADS, `${tag}-root`, `${tag}-reply`],
      })

      // Verify on chapter reader page (/truyen/<slug>/chuong-1): chapter comment.
      await page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}#comments-section`
      )
      await page
        .locator('[data-reader-root="true"][data-hydrated="true"]:visible')
        .waitFor({ state: "visible", timeout: 15_000 })
      await waitForHydratedReader(page)

      const chapterCommentsSection = page.locator("#comments-section")
      await chapterCommentsSection.scrollIntoViewIfNeeded()
      await expect(
        chapterCommentsSection.getByText(`${tag}-chapter`)
      ).toBeVisible({ timeout: 20_000 })
      await assertNoXssInDom(page, {
        scope: chapterCommentsSection,
        expectedTexts: [...ALL_XSS_PAYLOADS, `${tag}-chapter`],
      })

      dialogs.assertNone()
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      if (replyCommentId) {
        await page.request
          .delete(`/api/v1/comments/${replyCommentId}`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      if (rootCommentId) {
        await page.request
          .delete(`/api/v1/comments/${rootCommentId}`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      if (chapterCommentId) {
        await page.request
          .delete(`/api/v1/comments/${chapterCommentId}`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      if (createdRating) {
        await page.request
          .delete(`/api/v1/novels/${featuredNovel.slug}/rating`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })

  test("renders XSS and javascript: payloads as plain text in Studio (draft novel, chapter preview, glossary proposal, translation feedback)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(60_000)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const { featuredNovel, lanternNovel } = CATALOG_E2E_DATA
    const tag = makeSecurityTag(testInfo.project.name)

    const authorAuth = await signInSeedAccount(
      page.request,
      origin,
      "seed-author@example.test"
    )
    test.skip(!authorAuth.ok, "Local Supabase auth is not running")

    const memberReq = await playwright.request.newContext({ baseURL: origin })
    const runtime = await trackRuntimeErrors(page)
    const dialogs = trackDialogs(page)

    let draftNovelId: string | null = null
    let draftChapterId: string | null = null
    let proposedTermId: string | null = null
    let feedbackId: string | null = null

    try {
      const memberAuth = await signUpAndSignInTempMember(
        memberReq,
        origin,
        "studio",
        testInfo.project.name
      )
      expect(memberAuth.ok).toBe(true)

      // 1. Seed-author creates draft novel with XSS payloads.
      const novelTitle = `${XSS_PAYLOADS.scriptTag} ${tag}`
      const novelTitleOriginal = `${XSS_PAYLOADS.imgOnerror} ${tag}`
      const novelAuthor = `${XSS_PAYLOADS.svgOnload} ${tag}`
      const novelDescription = combineXssPayloads(`${tag}-desc`)

      const createNovelRes = await page.request.post("/api/v1/novels", {
        headers: { Origin: origin },
        data: {
          title: novelTitle,
          titleOriginal: novelTitleOriginal,
          altTitles: [XSS_PAYLOADS.markdownJsLink, XSS_PAYLOADS.javascriptUri],
          authorName: novelAuthor,
          sourceLang: "vi",
          originLang: null,
          description: novelDescription,
          genres: [lanternNovel.genreSlug],
          isMature: false,
          status: "ongoing",
          rightsConfirmed: true,
        },
      })
      expect(createNovelRes.status(), await createNovelRes.text()).toBe(201)
      const createdNovel = novelCreatedSchema.parse(await createNovelRes.json())
      draftNovelId = createdNovel.id

      // 2. Seed-author creates draft chapter with XSS payloads.
      const chapterTitle = `${XSS_PAYLOADS.imgOnerror} ${tag}-ch`
      const chapterLabel = XSS_PAYLOADS.javascriptUri
      const chapterParagraph1 = `${XSS_PAYLOADS.scriptTag} ${XSS_PAYLOADS.svgOnload} ${tag}-p1`
      const chapterParagraph2 = `${XSS_PAYLOADS.markdownJsLink} ${XSS_PAYLOADS.javascriptUri} ${tag}-p2`

      const createChapterRes = await page.request.post(
        `/api/v1/novels/${draftNovelId}/chapters`,
        {
          headers: { Origin: origin },
          data: {
            chapters: [
              {
                title: chapterTitle,
                label: chapterLabel,
                volume: null,
                content: `${chapterParagraph1}\n\n${chapterParagraph2}`,
              },
            ],
          },
        }
      )
      expect(createChapterRes.status(), await createChapterRes.text()).toBe(201)
      const createdChapters = chapterCreateResultSchema.parse(
        await createChapterRes.json()
      )
      draftChapterId = createdChapters.ids[0] ?? null
      expect(draftChapterId).toBeTruthy()

      // 3. Temp member proposes a glossary term with XSS payloads on featuredNovel.
      const glossaryMetaRes = await page.request.get(
        `/api/v1/novels/${featuredNovel.slug}/glossary`
      )
      expect(glossaryMetaRes.ok()).toBe(true)
      const glossaryMeta = novelGlossarySchema.parse(
        await glossaryMetaRes.json()
      )
      const targetGlossaryOrNovelId =
        glossaryMeta.glossaryId ?? featuredNovel.id

      const termSource = `${XSS_PAYLOADS.scriptTag} ${tag}`
      const termTarget = `${XSS_PAYLOADS.imgOnerror} ${tag}`
      const termNote = `${XSS_PAYLOADS.markdownJsLink} ${tag}-note`

      const proposeTermRes = await memberReq.post(
        `/api/v1/glossaries/${targetGlossaryOrNovelId}/terms`,
        {
          headers: { Origin: origin },
          data: {
            sourceTerm: termSource,
            targetTerm: termTarget,
            termType: "other",
            aliases: [XSS_PAYLOADS.javascriptUri, XSS_PAYLOADS.svgOnload],
            priority: 50,
            note: termNote,
          },
        }
      )
      expect(proposeTermRes.status(), await proposeTermRes.text()).toBe(201)
      const createdTerm = glossaryTermCreatedSchema.parse(
        await proposeTermRes.json()
      )
      proposedTermId = createdTerm.id

      // 4. Temp member submits translation feedback with XSS payloads on featuredNovel chapter 1.
      const ch1Res = await memberReq.get(
        `/api/v1/novels/${featuredNovel.slug}/chapters/${featuredNovel.firstChapter.number}`
      )
      expect(ch1Res.ok()).toBe(true)
      const ch1Payload = chapterPayloadSchema.parse(await ch1Res.json())
      expect(ch1Payload.translation?.id).toBeTruthy()

      const feedbackMessage = combineXssPayloads(`${tag}-fb`)
      const feedbackRes = await memberReq.post(
        `/api/v1/translations/${ch1Payload.translation!.id}/feedback`,
        {
          headers: {
            Origin: origin,
            "Idempotency-Key": crypto.randomUUID(),
          },
          data: {
            paragraphIndex: 0,
            message: feedbackMessage,
          },
        }
      )
      expect(feedbackRes.status(), await feedbackRes.text()).toBe(201)
      const feedbackBody = (await feedbackRes.json()) as { id?: unknown }
      feedbackId = uuidSchema.parse(feedbackBody.id)

      // Check A: Studio draft novel edit page (/studio/truyen/[id]).
      await page.goto(`/studio/truyen/${draftNovelId}`)
      const titleInput = page.locator("#novel-title")
      await expect(titleInput).toHaveValue(novelTitle, { timeout: 20_000 })
      await expect(page.locator("#novel-title-original")).toHaveValue(
        novelTitleOriginal
      )
      await expect(page.locator("#novel-author-name")).toHaveValue(novelAuthor)
      await expect(page.locator("#novel-description")).toHaveValue(
        novelDescription
      )
      await assertNoXssInDom(page, {
        expectedTexts: [XSS_PAYLOADS.markdownJsLink, XSS_PAYLOADS.javascriptUri],
      })

      // Check B: Studio draft chapter editor & Preview tab (/studio/chuong/[id]?novel=[novelId]).
      await page.goto(
        `/studio/chuong/${draftChapterId!}?novel=${draftNovelId}`
      )
      await expect(page.locator("#chapter-title")).toHaveValue(chapterTitle, {
        timeout: 20_000,
      })
      const previewTab = page.getByRole("tab", { name: "Xem trước" })
      await previewTab.click()
      const previewPanel = page.getByRole("tabpanel", { name: "Xem trước" })
      await expect(previewPanel).toBeVisible()
      await assertNoXssInDom(page, {
        scope: previewPanel,
        expectedTexts: [
          chapterTitle,
          chapterLabel,
          chapterParagraph1,
          chapterParagraph2,
        ],
      })

      // Check C: Studio glossary workspace filtered by "Chờ duyệt" (/studio/truyen/[featuredId]/thuat-ngu).
      await page.evaluate(() =>
        window.sessionStorage.removeItem("nifinovel:announcements-cache")
      )
      await page.goto(`/studio/truyen/${featuredNovel.id}/thuat-ngu`, {
        waitUntil: "load",
      })
      await expect(
        page.getByRole("heading", { name: "Bảng thuật ngữ dịch" })
      ).toBeVisible()
      // Let sibling Suspense boundaries (AnnouncementBannerBar) hydrate before Radix Select sets aria-hidden on body siblings.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              window.sessionStorage.getItem("nifinovel:announcements-cache") !==
              null
          )
        )
        .toBe(true)
      await page.getByPlaceholder(/Tìm theo từ gốc/).fill(tag)
      const statusTrigger = page.getByRole("combobox", {
        name: "Lọc theo trạng thái",
      })
      await statusTrigger.click()
      await page.getByRole("option", { name: "Chờ duyệt" }).click()

      const proposedRow = page.locator("tbody tr", { hasText: tag }).first()
      await expect(proposedRow).toBeVisible({ timeout: 15_000 })
      await assertNoXssInDom(page, {
        scope: proposedRow,
        expectedTexts: [
          termSource,
          termTarget,
          XSS_PAYLOADS.javascriptUri,
          XSS_PAYLOADS.svgOnload,
          termNote,
        ],
      })

      // Check D: Studio translation feedback queue (/studio/truyen/[featuredId]/bao-loi-dich).
      await page.goto(`/studio/truyen/${featuredNovel.id}/bao-loi-dich`)
      const feedbackCard = page
        .locator("article", { hasText: `${tag}-fb` })
        .first()
      await expect(feedbackCard).toBeVisible({ timeout: 15_000 })
      await assertNoXssInDom(page, {
        scope: feedbackCard,
        expectedTexts: [...ALL_XSS_PAYLOADS, `${tag}-fb`],
      })

      dialogs.assertNone()
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      if (proposedTermId) {
        await page.request
          .delete(`/api/v1/terms/${proposedTermId}`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      if (feedbackId) {
        await page.request
          .patch(`/api/v1/translation-feedback/${feedbackId}`, {
            headers: { Origin: origin },
            data: { status: "dismissed" },
          })
          .catch(() => {})
      }
      if (draftChapterId) {
        await page.request
          .delete(`/api/v1/chapters/${draftChapterId}`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      if (draftNovelId) {
        await page.request
          .delete(`/api/v1/novels/${draftNovelId}`, {
            headers: { Origin: origin },
          })
          .catch(() => {})
      }
      await memberReq
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
      await memberReq.dispose().catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })

  test("renders XSS and javascript: payloads in streamed AI translation NDJSON output as plain text", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const { featuredNovel } = CATALOG_E2E_DATA
    const tag = makeSecurityTag(testInfo.project.name)

    const auth = await signUpAndSignInTempMember(
      page.request,
      origin,
      "ai",
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const runtime = await trackRuntimeErrors(page)
    const dialogs = trackDialogs(page)

    const fakeTranslationId = crypto.randomUUID()
    const translatedTitle = `${XSS_PAYLOADS.scriptTag} ${tag}-title`
    const translatedP0 = `${XSS_PAYLOADS.imgOnerror} ${XSS_PAYLOADS.javascriptUri} ${tag}-p0`
    const translatedP1Draft = `${XSS_PAYLOADS.svgOnload} ${tag}-p1-draft`
    const translatedP1Final = `${XSS_PAYLOADS.svgOnload} ${XSS_PAYLOADS.markdownJsLink} ${tag}-p1-final`

    const events: TranslationEvent[] = [
      {
        type: "meta",
        translationId: fakeTranslationId,
        status: "started",
        totalParagraphs: 2,
        nextIndex: 0,
        stale: false,
      },
      { type: "title", text: translatedTitle },
      { type: "paragraph", index: 0, text: translatedP0 },
      { type: "paragraph", index: 1, text: translatedP1Draft },
      { type: "replace", index: 1, text: translatedP1Final },
      { type: "done", translationId: fakeTranslationId },
    ]
    for (const event of events) {
      translationEventSchema.parse(event)
    }

    try {
      await page.route(`**/api/v1/me/progress/${featuredNovel.id}`, async (route) => {
        await route.fulfill({ status: 204 })
      })

      await page.route(
        `**/api/v1/chapters/${featuredNovel.thirdChapter.id}/translations`,
        async (route) => {
          if (route.request().method() !== "POST") {
            await route.continue()
            return
          }
          await route.fulfill({
            status: 200,
            headers: {
              "Content-Type": "application/x-ndjson; charset=utf-8",
              "Cache-Control": "no-store",
            },
            body: `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
          })
        }
      )

      await page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.thirdChapter.number}`
      )
      await page
        .locator('[data-reader-root="true"][data-hydrated="true"]:visible')
        .waitFor({ state: "visible", timeout: 15_000 })
      const reader = await waitForHydratedReader(page)

      const translateButton = reader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(translateButton).toBeVisible({ timeout: 15_000 })
      await translateButton.click()

      await expect(
        reader.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText(`${tag}-p0`, { timeout: 15_000 })
      await expect(
        reader.locator('[data-paragraph-index="1"][data-reader-part="translation"]')
      ).toContainText(`${tag}-p1-final`, { timeout: 15_000 })

      await assertNoXssInDom(page, {
        scope: reader,
        expectedTexts: [
          translatedTitle,
          translatedP0,
          translatedP1Final,
          ...ALL_XSS_PAYLOADS,
        ],
      })

      dialogs.assertNone()
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })
})
