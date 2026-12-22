import { expect, type Page, type Route, test } from "@playwright/test"

import {
  commentPageSchema,
  commentSchema,
  replyPageSchema,
  type Comment,
  type ReactionCounts,
  type ReactionType,
  type Reply,
  type RootComment,
} from "../../src/lib/contracts/community"
import {
  communityChapterFixture,
  communityFixtureId,
  communityNovelFixture,
  communityUserFixtures,
  gifFixture,
  mockCommentPage,
  mockReplies,
  stickerListFixture,
} from "../../src/lib/contracts/fixtures/community"
import {
  COMMENT_IDEMPOTENCY_HEADER,
  commentCreateInputSchema,
  commentEditInputSchema,
  reactionInputSchema,
  reportInputSchema,
} from "../../src/lib/schemas/community"
import { appealInputSchema } from "../../src/lib/schemas/moderation"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  resolveBaseOrigin,
  waitForHydratedReader,
} from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  dismissToasts,
  trackRuntimeErrors,
  waitForOverlaysSettled,
} from "./helpers/runtime"

// Tiny 1x1 transparent GIF payload so stubbed media*.giphy.com URLs render cleanly without external network calls.
const TINY_GIF_BYTES = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
)

const STUB_EMOJIBASE_DATA = [
  {
    emoji: "😀",
    label: "mặt cười toe toét",
    group: 0,
    subgroup: 0,
    version: 1,
    tags: ["cuoi", "vui", "smile"],
  },
  {
    emoji: "🥹",
    label: "mặt rưng rưng xúc động",
    group: 0,
    subgroup: 0,
    version: 1,
    tags: ["xuc dong", "cuoi"],
  },
  {
    emoji: "👍",
    label: "giơ ngón tay cái",
    group: 1,
    subgroup: 1,
    version: 1,
    tags: ["thich", "ok"],
    skins: [
      { tone: 1, emoji: "👍🏻" },
      { tone: 2, emoji: "👍🏼" },
      { tone: 3, emoji: "👍🏽" },
      { tone: 4, emoji: "👍🏾" },
      { tone: 5, emoji: "👍🏿" },
    ],
  },
  {
    emoji: "👏",
    label: "vỗ tay",
    group: 1,
    subgroup: 1,
    version: 1,
    tags: ["vo tay", "hay"],
  },
]

const STUB_EMOJIBASE_MESSAGES = {
  groups: [
    { order: 0, key: "smileys-emotion", message: "mặt cười & cảm xúc" },
    { order: 1, key: "people-body", message: "con người & cơ thể" },
  ],
  subgroups: [
    { order: 0, key: "face-smiling", message: "mặt cười" },
    { order: 1, key: "hand-fingers-closed", message: "bàn tay" },
  ],
  skinTones: [
    { key: "light", message: "da sáng" },
    { key: "medium-light", message: "da sáng vừa" },
    { key: "medium", message: "da trung bình" },
    { key: "medium-dark", message: "da ngăm vừa" },
    { key: "dark", message: "da đậm" },
  ],
}

async function signInCommentsMember(
  page: Page,
  baseURL: string | undefined,
  projectName: string
) {
  const { origin } = resolveBaseOrigin(baseURL)
  const credentials = {
    headers: { Origin: origin },
    data: {
      email: `e2e-comments-${projectName}@example.test`,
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
  return { ok: res.ok(), origin }
}

async function stubEmojibaseCdn(
  page: Page,
  options?: { failNextCount?: number }
) {
  let remainingFailures = options?.failNextCount ?? 0

  await page.route(
    "https://cdn.jsdelivr.net/npm/emojibase-data**",
    async (route: Route) => {
      if (remainingFailures > 0) {
        remainingFailures -= 1
        // Return non-JSON with 200 so defaultEmojiDataResolver fails cleanly without browser console network error.
        await route.fulfill({
          status: 200,
          contentType: "text/plain",
          body: "unavailable",
        })
        return
      }

      const url = route.request().url()
      if (route.request().method() === "HEAD") {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            ETag: '"e2e-emoji-v1"',
          },
          body: "",
        })
        return
      }

      const payload = url.endsWith("/messages.json")
        ? STUB_EMOJIBASE_MESSAGES
        : STUB_EMOJIBASE_DATA

      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ETag: '"e2e-emoji-v1"',
        },
        body: JSON.stringify(payload),
      })
    }
  )
}

async function stubGiphyRoutes(
  page: Page,
  modeRef: { mode: "ok" | "rate-limit" } = { mode: "ok" }
) {
  await page.route("https://api.giphy.com/**", async (route: Route) => {
    if (modeRef.mode === "rate-limit") {
      await route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ meta: { status: 429, msg: "Rate limit exceeded" } }),
      })
      return
    }

    const url = new URL(route.request().url())
    const query = url.searchParams.get("q") ?? ""
    expect(url.searchParams.get("rating")).toBe("pg-13")

    const items = query
      ? [
          {
            id: "e2eSearchGif01",
            title: `Kết quả GIF ${query}`,
            images: {
              fixed_width_small: {
                url: "https://media1.giphy.com/media/e2eSearchGif01/100w.gif",
                width: "100",
                height: "80",
              },
              fixed_height: {
                url: "https://media1.giphy.com/media/e2eSearchGif01/200.gif",
                width: "240",
                height: "180",
              },
            },
          },
        ]
      : [
          {
            id: gifFixture.id,
            title: "Tàu đêm khởi hành",
            images: {
              fixed_width_small: {
                url: gifFixture.url,
                width: String(gifFixture.width),
                height: String(gifFixture.height),
              },
              fixed_height: {
                url: gifFixture.url,
                width: String(gifFixture.width),
                height: String(gifFixture.height),
              },
            },
          },
        ]

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: items,
        meta: { status: 200, msg: "OK" },
      }),
    })
  })

  await page.route(/^https:\/\/media[0-9]*\.giphy\.com\//, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/gif",
      body: TINY_GIF_BYTES,
    })
  })
}

function createCommentStubState(options: {
  novelId: string
  chapterId: string
  isAuthenticated: boolean
}) {
  const viewer = communityUserFixtures[0]
  const page1 = mockCommentPage({
    novelId: communityNovelFixture.id,
    sort: "newest",
    limit: 20,
  })
  const page2 = mockCommentPage({
    novelId: communityNovelFixture.id,
    sort: "newest",
    cursor: page1.nextCursor ?? undefined,
    limit: 20,
  })

  const baseRoots = [...page1.items, ...page2.items].map((item) => {
    const mapped: RootComment = {
      ...item,
      novelId: options.novelId,
      chapterId: null,
      isMine: options.isAuthenticated ? item.isMine : false,
      canDelete: options.isAuthenticated ? item.canDelete : false,
      canAppeal: options.isAuthenticated ? item.canAppeal : false,
      appealQueueId: options.isAuthenticated ? item.appealQueueId : null,
      hiddenReason: options.isAuthenticated ? item.hiddenReason : null,
      editableUntil:
        options.isAuthenticated && item.isMine
          ? new Date(Date.now() + 14 * 60 * 1000).toISOString()
          : null,
      firstReplies: item.firstReplies.map((reply) => ({
        ...reply,
        novelId: options.novelId,
        chapterId: null,
      })),
    }

    return mapped
  })

  const sampleLinkIndex = baseRoots.findIndex(
    (item) =>
      item.moderationStatus === "approved" && !item.isDeleted && !item.isSpoiler
  )
  if (sampleLinkIndex >= 0) {
    baseRoots[sampleLinkIndex].body =
      'Xem ghi chú tại https://example.com/notes/1 và thử <script>alert("xss")</script>.'
  }

  const chapterRoots: RootComment[] = mockCommentPage({
    novelId: communityNovelFixture.id,
    chapterId: communityChapterFixture.id,
    sort: "newest",
    limit: 20,
  }).items.map((item) => ({
    ...item,
    novelId: options.novelId,
    chapterId: options.chapterId,
    isMine: false,
    canDelete: false,
    canAppeal: false,
    appealQueueId: null,
    hiddenReason: null,
    editableUntil: null,
  }))

  // Keep >20 approved novel comments even for guests so cursor pagination ("Xem thêm") is always exercisable.
  const extraGuestApprovedRoots: RootComment[] = !options.isAuthenticated
    ? baseRoots
        .filter((item) => item.moderationStatus === "approved" && !item.isDeleted)
        .slice(0, 2)
        .map((item, idx) => ({
          ...item,
          id: communityFixtureId(801 + idx),
          createdAt: `2026-12-11T08:0${idx}:00.000Z`,
          firstReplies: [],
          replyCount: 0,
        }))
    : []

  const roots: RootComment[] = [
    ...baseRoots,
    ...extraGuestApprovedRoots,
    ...chapterRoots,
  ].filter((item) =>
    options.isAuthenticated ? true : item.moderationStatus === "approved"
  )

  const repliesByParent = new Map<string, Reply[]>()
  for (const root of roots) {
    const fixtureReplies = mockReplies(root.id, { limit: 50 }).items.map(
      (reply) => ({
        ...reply,
        novelId: root.novelId,
        chapterId: root.chapterId,
      })
    )
    repliesByParent.set(
      root.id,
      fixtureReplies.length > 0 ? fixtureReplies : [...root.firstReplies]
    )
  }

  const reportedKeys = new Set<string>()
  const seenIdempotencyKeys = new Map<string, Comment>()
  const capturedCreateKeys: string[] = []
  let listRequestCount = 0
  let nextIdCounter = 900
  let forceNextCreateMuted = false
  let forceNextListRateLimited = false

  function applyReactionUpdate(
    target: Comment,
    nextReaction: ReactionType | null
  ) {
    const counts: ReactionCounts = { ...target.reactionCounts }
    let total = target.reactionTotal
    if (target.myReaction) {
      counts[target.myReaction] = Math.max(0, counts[target.myReaction] - 1)
      total = Math.max(0, total - 1)
    }
    if (nextReaction) {
      counts[nextReaction] = counts[nextReaction] + 1
      total = total + 1
    }
    target.reactionCounts = counts
    target.reactionTotal = total
    target.myReaction = nextReaction
  }

  return {
    capturedCreateKeys,
    getListRequestCount() {
      return listRequestCount
    },
    setForceNextCreateMuted(value: boolean) {
      forceNextCreateMuted = value
    },
    setForceNextListRateLimited(value: boolean) {
      forceNextListRateLimited = value
    },
    async installRoutes(page: Page) {
      // Sticker storage fallback check: return invalid image bytes with 200 so <img> fires onError cleanly without console 404/ERR_FAILED.
      await page.route("**/storage/v1/object/public/stickers/**", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "image/webp",
          body: Buffer.from("invalid-webp-for-fallback-test"),
        })
      })

      await page.route("**/api/v1/stickers", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(stickerListFixture),
        })
      })

      await page.route("**/api/v1/reports", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue()
          return
        }
        const parsed = reportInputSchema.parse(route.request().postDataJSON())
        const dedupeKey = `${parsed.targetType}:${parsed.targetId}`
        if (reportedKeys.has(dedupeKey)) {
          await route.fulfill({
            status: 409,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/conflict",
              title: "Dữ liệu bị trùng hoặc đã thay đổi.",
              status: 409,
              code: "VALIDATION_FAILED",
              detail: "Bạn đã báo cáo nội dung này rồi.",
              requestId: "req-e2e-report-409",
            }),
          })
          return
        }
        reportedKeys.add(dedupeKey)
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: communityFixtureId(++nextIdCounter) }),
        })
      })

      await page.route("**/api/v1/moderation/*/appeal", async (route) => {
        appealInputSchema.parse(route.request().postDataJSON())
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ queueId: communityFixtureId(++nextIdCounter) }),
        })
      })

      await page.route("**/api/v1/comments/**", async (route) => {
        const url = new URL(route.request().url())
        const path = url.pathname
        const method = route.request().method()

        const repliesMatch = /^\/api\/v1\/comments\/([^/]+)\/replies$/.exec(path)
        if (repliesMatch && method === "GET") {
          const parentId = decodeURIComponent(repliesMatch[1])
          const allReplies = repliesByParent.get(parentId) ?? []
          const cursor = url.searchParams.get("cursor") ?? undefined
          const limit = Number(url.searchParams.get("limit") ?? "20")
          const startIdx = cursor
            ? allReplies.findIndex((r) => `stub-${r.id}` === cursor) + 1
            : 0
          const slice = allReplies.slice(startIdx, startIdx + limit)
          const nextCursor =
            startIdx + slice.length < allReplies.length && slice.length > 0
              ? `stub-${slice.at(-1)!.id}`
              : null
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(
              replyPageSchema.parse({ items: slice, nextCursor })
            ),
          })
          return
        }

        const reactionMatch = /^\/api\/v1\/comments\/([^/]+)\/reaction$/.exec(path)
        if (reactionMatch) {
          const id = decodeURIComponent(reactionMatch[1])
          const target: Comment | undefined =
            roots.find((r) => r.id === id) ??
            Array.from(repliesByParent.values())
              .flat()
              .find((r) => r.id === id)
          if (!target) {
            await route.fulfill({ status: 404, body: "{}" })
            return
          }
          if (method === "PUT") {
            const { reaction } = reactionInputSchema.parse(
              route.request().postDataJSON()
            )
            applyReactionUpdate(target, reaction)
          } else if (method === "DELETE") {
            applyReactionUpdate(target, null)
          }
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              reactionCounts: target.reactionCounts,
              reactionTotal: target.reactionTotal,
              myReaction: target.myReaction,
            }),
          })
          return
        }

        const itemMatch = /^\/api\/v1\/comments\/([^/]+)$/.exec(path)
        if (itemMatch) {
          const id = decodeURIComponent(itemMatch[1])
          const rootIndex = roots.findIndex((r) => r.id === id)
          const targetRoot = rootIndex >= 0 ? roots[rootIndex] : undefined

          if (method === "PATCH" && targetRoot) {
            const { body } = commentEditInputSchema.parse(
              route.request().postDataJSON()
            )
            targetRoot.body = body
            targetRoot.editedAt = new Date().toISOString()
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify(commentSchema.parse(targetRoot)),
            })
            return
          }

          if (method === "DELETE" && targetRoot) {
            if (targetRoot.replyCount > 0) {
              targetRoot.isDeleted = true
              targetRoot.author = null
              targetRoot.body = null
              targetRoot.gif = null
              targetRoot.sticker = null
              targetRoot.canDelete = false
              targetRoot.editableUntil = null
            } else {
              roots.splice(rootIndex, 1)
            }
            await route.fulfill({ status: 204, body: "" })
            return
          }
        }

        await route.continue()
      })

      await page.route("**/api/v1/comments?*", async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue()
          return
        }
        listRequestCount += 1
        if (forceNextListRateLimited) {
          forceNextListRateLimited = false
          await route.fulfill({
            status: 429,
            headers: { "Retry-After": "60" },
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/rate-limited",
              title: "Quá nhiều yêu cầu.",
              status: 429,
              code: "RATE_LIMITED",
              detail: "Bạn thao tác quá nhanh, vui lòng thử lại sau 60 giây.",
              retryAfter: 60,
              requestId: "req-e2e-list-429",
            }),
          })
          return
        }
        const url = new URL(route.request().url())
        const novelId = url.searchParams.get("novelId")
        const chapterId = url.searchParams.get("chapterId")
        const sort = url.searchParams.get("sort") === "top" ? "top" : "newest"
        const cursor = url.searchParams.get("cursor") ?? undefined
        const limit = Number(url.searchParams.get("limit") ?? "20")

        const filtered = roots
          .filter(
            (item) =>
              item.novelId === novelId &&
              item.chapterId === (chapterId || null)
          )
          .toSorted((a, b) =>
            sort === "top"
              ? b.reactionTotal - a.reactionTotal ||
                b.createdAt.localeCompare(a.createdAt)
              : b.createdAt.localeCompare(a.createdAt)
          )

        const startIdx = cursor
          ? filtered.findIndex((item) => `stub-${item.id}` === cursor) + 1
          : 0
        const pageItems = filtered.slice(startIdx, startIdx + limit)
        const nextCursor =
          startIdx + pageItems.length < filtered.length && pageItems.length > 0
            ? `stub-${pageItems.at(-1)!.id}`
            : null

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            commentPageSchema.parse({ items: pageItems, nextCursor })
          ),
        })
      })

      await page.route("**/api/v1/comments", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue()
          return
        }

        const headers = route.request().headers()
        const idempotencyKey =
          headers[COMMENT_IDEMPOTENCY_HEADER.toLowerCase()] ?? ""
        expect(idempotencyKey).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        capturedCreateKeys.push(idempotencyKey)

        if (forceNextCreateMuted) {
          forceNextCreateMuted = false
          await route.fulfill({
            status: 403,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/forbidden",
              title: "Bạn không có quyền thực hiện thao tác này.",
              status: 403,
              code: "FORBIDDEN",
              detail: "Bạn đang bị hạn chế bình luận.",
              mutedUntil: "2026-12-20T12:30:00Z",
              requestId: "req-e2e-muted-403",
            }),
          })
          return
        }

        const input = commentCreateInputSchema.parse(
          route.request().postDataJSON()
        )
        if (input.body?.includes("[[blocked]]")) {
          await route.fulfill({
            status: 422,
            contentType: "application/problem+json",
            body: JSON.stringify({
              type: "/errors/content-blocked",
              title: "Nội dung không phù hợp.",
              status: 422,
              code: "CONTENT_BLOCKED",
              reason: "Chứa từ ngữ bị cấm trong kiểm thử.",
              detail: "Chứa từ ngữ bị cấm trong kiểm thử.",
              requestId: "req-e2e-422",
            }),
          })
          return
        }

        const cached = seenIdempotencyKeys.get(idempotencyKey)
        if (cached) {
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify(cached),
          })
          return
        }

        const chosenSticker = input.stickerId
          ? stickerListFixture.packs
              .flatMap((pack) => pack.stickers)
              .find((sticker) => sticker.id === input.stickerId) ?? null
          : null

        const nowIso = new Date().toISOString()
        const editableUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString()
        const created = commentSchema.parse({
          id: communityFixtureId(++nextIdCounter),
          novelId: input.novelId,
          chapterId: input.chapterId,
          parentId: input.parentId,
          author: viewer,
          body: input.body,
          gif: input.gif,
          sticker: chosenSticker,
          isSpoiler: input.isSpoiler,
          moderationStatus: "approved",
          hiddenReason: null,
          canAppeal: false,
          appealQueueId: null,
          replyCount: 0,
          reactionCounts: {},
          reactionTotal: 0,
          myReaction: null,
          isMine: true,
          canDelete: true,
          editableUntil,
          isDeleted: false,
          createdAt: nowIso,
          editedAt: null,
        })

        seenIdempotencyKeys.set(idempotencyKey, created)

        if (created.parentId === null) {
          const asRoot: RootComment = {
            ...created,
            parentId: null,
            firstReplies: [],
          }
          roots.unshift(asRoot)
          repliesByParent.set(asRoot.id, [])
        } else {
          const parentRoot = roots.find((r) => r.id === created.parentId)
          if (parentRoot) {
            parentRoot.replyCount += 1
            const asReply: Reply = {
              ...created,
              parentId: parentRoot.id,
            }
            const existing = repliesByParent.get(parentRoot.id) ?? []
            existing.push(asReply)
            repliesByParent.set(parentRoot.id, existing)
            if (parentRoot.firstReplies.length < 2) {
              parentRoot.firstReplies = [...parentRoot.firstReplies, asReply]
            }
          }
        }

        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(created),
        })
      })
    },
  }
}

test.describe("Comments, media pickers & violation reports (P4-02)", () => {
  test("guest views novel/chapter comments, pagination, sort, spoiler, safe links, literal script, and report prompts", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [429],
    })
    const { featuredNovel } = CATALOG_E2E_DATA

    const stub = createCommentStubState({
      novelId: featuredNovel.id,
      chapterId: featuredNovel.firstChapter.id,
      isAuthenticated: false,
    })
    stub.setForceNextListRateLimited(true)
    await stub.installRoutes(page)
    await stubGiphyRoutes(page)
    await stubEmojibaseCdn(page)

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 1280, height: 720 })
    }
    await page.goto(`/truyen/${featuredNovel.slug}`)

    const commentsSection = page.locator("#comments-section")
    await expect(
      commentsSection.getByRole("heading", { name: "Bình luận truyện" })
    ).toBeAttached()
    // Comments list must stay idle until scrolled near the viewport (IntersectionObserver).
    await expect.poll(() => stub.getListRequestCount()).toBe(0)

    await commentsSection.scrollIntoViewIfNeeded()
    await expect(
      commentsSection.getByRole("heading", { name: "Bình luận truyện" })
    ).toBeVisible()
    await expect(
      commentsSection.getByText(/Đăng nhập để viết bình luận/)
    ).toBeVisible()

    // 429 RATE_LIMITED displays notice + retry button without crashing or throwing console errors.
    await expect(
      commentsSection.getByText(/thao tác hơi nhanh/i)
    ).toBeVisible()
    await commentsSection.getByRole("button", { name: "Thử lại" }).click()

    // Initial 20 root items loaded -> Load more fetches remaining items.
    const articles = commentsSection.locator(
      'section[aria-label="Danh sách bình luận"] > article'
    )
    await expect(articles).toHaveCount(20)
    await commentsSection
      .getByRole("button", { name: "Xem thêm bình luận" })
      .click()
    await expect(articles).toHaveCount(22)

    // Safe link rel & literal <script> check.
    const linkArticle = commentsSection
      .locator("article")
      .filter({ hasText: "https://example.com/notes/1" })
      .first()
    await expect(linkArticle).toBeVisible()
    const externalLink = linkArticle.getByRole("link", {
      name: "https://example.com/notes/1",
    })
    await expect(externalLink).toHaveAttribute(
      "rel",
      "nofollow ugc noopener noreferrer"
    )
    await expect(externalLink).toHaveAttribute("target", "_blank")
    await expect(
      linkArticle.getByText('<script>alert("xss")</script>')
    ).toBeVisible()
    await expect(linkArticle.locator("script")).toHaveCount(0)

    // Spoiler toggle via keyboard.
    const spoilerBtn = commentsSection.getByRole("button", {
      name: /Có tiết lộ nội dung — Bấm để xem/,
    })
    await spoilerBtn.focus()
    await page.keyboard.press("Enter")
    await expect(spoilerBtn).toBeHidden()

    // Switch sort to Nổi bật.
    const topSortRes = page.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().includes("/api/v1/comments") &&
        res.url().includes("sort=top")
    )
    await commentsSection.getByRole("button", { name: "Nổi bật" }).click()
    await topSortRes

    // Guest Report button on NovelActions opens guest sign-in prompt.
    const novelReportBtn = page.getByRole("button", { name: "Báo cáo", exact: true })
    await novelReportBtn.evaluate((el) =>
      el.scrollIntoView({ behavior: "auto", block: "center" })
    )
    await expect(novelReportBtn).toBeVisible()
    await novelReportBtn.click()
    const guestReportDialog = page.getByRole("dialog", {
      name: "Đăng nhập để gửi báo cáo",
    })
    await waitForOverlaysSettled(page, guestReportDialog)
    await expect(
      guestReportDialog.getByRole("link", { name: "Đăng nhập để tiếp tục" })
    ).toHaveAttribute(
      "href",
      `/dang-nhap?next=${encodeURIComponent(`/truyen/${featuredNovel.slug}`)}`
    )
    await page.keyboard.press("Escape")
    await expect(guestReportDialog).toBeHidden()
    await waitForOverlaysSettled(page)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, undefined, { settleLayout: true })

    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      await page.setViewportSize({ width: 1280, height: 720 })
    }

    // Chapter page (UI-05): chapter comments + bottom nav scroll + toolbar Report button.
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    const chapterComments = page.locator("#comments-section")
    // Bottom bar comment button scrolls to #comments-section without showing "sắp có" toast.
    const readerRoot = await waitForHydratedReader(page)
    const chapterCommentsRes = page.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().includes("/api/v1/comments") &&
        res.url().includes(`chapterId=${featuredNovel.firstChapter.id}`)
    )
    await page.getByRole("button", { name: "Đi tới khu bình luận" }).click()
    await chapterCommentsRes
    await expect(
      page.getByText(/giai đoạn tiếp theo/i)
    ).toHaveCount(0)
    await expect(
      chapterComments.getByRole("heading", { name: "Bình luận chương" })
    ).toBeVisible()
    await expect(chapterComments.locator("article").first()).toBeVisible()

    // Scroll back to top immediately and wait for smooth-scroll & ReaderToolbar reveal transition (`opacity: 1`).
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "auto" }))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    const chapterReportBtn = readerRoot.getByRole("button", {
      name: "Báo cáo chương",
    })
    const topToolbar = chapterReportBtn.locator(
      'xpath=ancestor::*[@role="region"][1]'
    )
    await expect(topToolbar).toHaveCSS("opacity", "1")
    await expect(topToolbar).toHaveCSS("pointer-events", "auto")
    await topToolbar.evaluate(async (el) => {
      await Promise.all(
        el
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined))
      )
    })
    await expect(chapterReportBtn).toBeVisible()
    await chapterReportBtn.click()
    const chapterReportDialog = page.getByRole("dialog", {
      name: "Đăng nhập để gửi báo cáo",
    })
    await waitForOverlaysSettled(page, chapterReportDialog)
    await page.keyboard.press("Escape")
    // Wait for the close animation to finish: axe would measure the fading dialog's contrast.
    await expect(chapterReportDialog).toBeHidden()
    await waitForOverlaysSettled(page)

    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)
    if (testInfo.project.name !== "mobile") {
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      await page.setViewportSize({ width: 1280, height: 720 })
    }
    runtime.assertClean()
  })

  test("member handles optimistic create, 422 reason, 403 mutedUntil, emoji retry, GIPHY & fallback to stickers, replies, reactions, edit, delete, appeal, reports, and hash scroll", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)

    const auth = await signInCommentsMember(
      page,
      testInfo.project.use.baseURL,
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running/seeded")

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 409, 422, 429],
    })
    const { featuredNovel } = CATALOG_E2E_DATA

    const giphyState: { mode: "ok" | "rate-limit" } = { mode: "ok" }

    await stubGiphyRoutes(page, giphyState)
    await stubEmojibaseCdn(page, { failNextCount: 2 })

    const stub = createCommentStubState({
      novelId: featuredNovel.id,
      chapterId: featuredNovel.firstChapter.id,
      isAuthenticated: true,
    })
    await stub.installRoutes(page)

    try {
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 1280, height: 720 })
      }
      await page.goto(`/truyen/${featuredNovel.slug}`)

      const commentsSection = page.locator("#comments-section")
      await commentsSection.scrollIntoViewIfNeeded()
      await expect(
        commentsSection.getByRole("heading", { name: "Bình luận truyện" })
      ).toBeVisible()
      await expect(
        commentsSection
          .getByRole("region", { name: "Danh sách bình luận" })
          .or(commentsSection.getByText("Chưa có bình luận nào"))
      ).toBeVisible({ timeout: 10_000 })

      const composer = commentsSection.getByLabel("Viết bình luận")
      await expect(composer).toBeVisible()

      // 1. 422 CONTENT_BLOCKED displays server reason, preserves composer text, and reuses Idempotency-Key on retry.
      await composer.fill("Nội dung chứa [[blocked]] để kiểm tra")
      await commentsSection
        .getByRole("button", { name: "Gửi bình luận" })
        .click()
      await expect(
        commentsSection.getByText(/Chứa từ ngữ bị cấm trong kiểm thử/)
      ).toBeVisible()
      await expect(composer).toHaveValue("Nội dung chứa [[blocked]] để kiểm tra")

      await commentsSection
        .getByRole("button", { name: "Gửi bình luận" })
        .click()
      expect(stub.capturedCreateKeys.length).toBe(2)
      expect(stub.capturedCreateKeys[0]).toBe(stub.capturedCreateKeys[1])

      // 2. 403 FORBIDDEN with mutedUntil displays formatted expiration date.
      stub.setForceNextCreateMuted(true)
      await composer.fill("Thử gửi khi đang bị hạn chế")
      await commentsSection
        .getByRole("button", { name: "Gửi bình luận" })
        .click()
      await expect(
        commentsSection.getByText(/Bạn đang bị hạn chế bình luận đến/)
      ).toBeVisible()

      // 3. Emoji picker: handles CDN error + retry, inserts emoji, populates "Dùng gần đây".
      await commentsSection
        .getByRole("button", { name: "Chèn emoji" })
        .click()
      await expect(
        page.getByText("Không thể tải bộ chọn emoji.")
      ).toBeVisible({ timeout: 10_000 })
      await expect(
        page.getByText(/bàn phím emoji của hệ điều hành/)
      ).toBeVisible()

      await page.getByRole("button", { name: "Thử lại" }).click()
      const emojiButton = page.getByRole("gridcell", {
        name: "Mặt cười toe toét",
      })
      await expect(emojiButton).toBeVisible()
      await emojiButton.click()
      await page.keyboard.press("Escape")

      // Re-open emoji picker to verify "Dùng gần đây" contains 😀.
      await commentsSection
        .getByRole("button", { name: "Chèn emoji" })
        .click()
      await expect(page.getByText("Dùng gần đây")).toBeVisible()
      await expect(
        page.getByRole("button", { name: "Chọn biểu tượng 😀" })
      ).toBeVisible()
      await page.keyboard.press("Escape")

      // 4. Optimistic create with Ctrl+Enter + safe link + literal <script>.
      const createdText =
        'Bình luận mẫu 😀 xem https://example.com/guide và <script>alert("hi")</script>'
      await composer.fill(createdText)
      await composer.press("Control+Enter")

      const createdArticle = commentsSection
        .locator("article")
        .filter({ hasText: "https://example.com/guide" })
        .first()
      await expect(createdArticle).toBeVisible()
      await expect(
        createdArticle.getByRole("link", { name: "https://example.com/guide" })
      ).toHaveAttribute("rel", "nofollow ugc noopener noreferrer")
      await expect(
        createdArticle.getByText('<script>alert("hi")</script>')
      ).toBeVisible()
      await expect(createdArticle.locator("script")).toHaveCount(0)

      // 5. Edit within 15 minutes.
      await createdArticle
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Sửa" }).click()
      const editInput = createdArticle.getByLabel("Chỉnh sửa bình luận")
      const editedText =
        'Nội dung đã sửa https://example.com/guide <script>alert("hi")</script>'
      await expect(editInput).toBeVisible()
      await editInput.fill(editedText)
      await expect(editInput).toHaveValue(editedText)
      await createdArticle.getByRole("button", { name: "Lưu thay đổi" }).click()
      await expect(createdArticle.getByText(editedText)).toBeVisible()
      await expect(createdArticle.getByText(/đã chỉnh sửa/)).toBeVisible()

      // 6. Reactions: quick toggle, keyboard tray switch, remove.
      const likeBtn = createdArticle.getByRole("button", { name: "Thích" })
      await likeBtn.click()
      await expect(createdArticle.getByText("1", { exact: true })).toBeVisible()

      await createdArticle
        .getByRole("button", { name: "Chọn biểu cảm khác" })
        .click()
      const tray = page.getByRole("group", { name: "Thanh 6 biểu cảm" })
      await expect(tray).toBeVisible()
      await expect(tray.getByRole("button", { name: /^Thích/ })).toBeFocused()
      await page.keyboard.press("ArrowRight")
      await expect(
        tray.getByRole("button", { name: /^Yêu thích/ })
      ).toBeFocused()
      await page.keyboard.press("Enter")
      await expect(
        createdArticle.getByRole("button", { name: "Yêu thích" })
      ).toHaveAttribute("aria-pressed", "true")

      await createdArticle
        .getByRole("button", { name: "Yêu thích" })
        .click()
      await expect(
        createdArticle.getByRole("button", { name: "Thích" })
      ).toHaveAttribute("aria-pressed", "false")

      // 7. GIF picker (when NEXT_PUBLIC_GIPHY_KEY is set by playwright.config.ts) & GIPHY failure fallback to stickers.
      const gifBtn = commentsSection.getByRole("button", { name: "Chèn GIF" })
      if (await gifBtn.isVisible()) {
        await gifBtn.click()
        await expect(page.getByText("Powered by GIPHY")).toBeVisible({
          timeout: 10_000,
        })
        await expect(
          page.getByRole("button", { name: /Chọn GIF: Tàu đêm khởi hành/ })
        ).toBeVisible({ timeout: 10_000 })
        const gifSearch = page.getByRole("searchbox", {
          name: "Tìm GIF trên GIPHY",
        })
        await gifSearch.fill("mưa")
        const gifChoice = page.getByRole("button", {
          name: /Chọn GIF: Kết quả GIF mưa/,
        })
        await expect(gifChoice).toBeVisible({ timeout: 10_000 })
        await gifChoice.click()

        await commentsSection
          .getByRole("switch", { name: "Có tiết lộ nội dung" })
          .click()
        await composer.fill("GIF kèm cảnh báo spoiler")
        await commentsSection
          .getByRole("button", { name: "Gửi bình luận" })
          .click()

        const gifComment = commentsSection
          .locator("article")
          .filter({ hasText: "GIF kèm cảnh báo spoiler" })
          .first()
        await expect(gifComment).toBeVisible()
        const revealSpoilerBtn = gifComment.getByRole("button", {
          name: /Có tiết lộ nội dung — Bấm để xem/,
        })
        await expect(revealSpoilerBtn).toBeVisible()
        await revealSpoilerBtn.click()
        await expect(revealSpoilerBtn).toBeHidden()
        await expect(
          gifComment.getByText("GIF kèm cảnh báo spoiler")
        ).toBeVisible()
        await expect(
          gifComment.locator('img[src*="giphy.com"]')
        ).toBeVisible()

        // Trigger GIPHY rate limit -> GIF tab disappears and Stickers stay usable.
        giphyState.mode = "rate-limit"
        await gifBtn.click()
        const gifSearchRetry = page.getByRole("searchbox", {
          name: "Tìm GIF trên GIPHY",
        })
        await expect(gifSearchRetry).toBeVisible()
        await gifSearchRetry.fill("buồn")
        await expect(
          page.getByText(/Kho GIF tạm không khả dụng/)
        ).toBeVisible({ timeout: 10_000 })
        await expect(
          commentsSection.getByRole("button", { name: "Chèn GIF" })
        ).toBeHidden()
      } else {
        await commentsSection
          .getByRole("button", { name: "Chèn nhãn dán" })
          .click()
      }

      // Sticker fallback text when image fails in local Storage + send sticker comment.
      const stickerChoice = page.getByRole("button", {
        name: "Chọn nhãn dán Chào bạn",
      })
      await expect(stickerChoice).toBeVisible()
      await expect(stickerChoice.getByText("Chào bạn")).toBeVisible()
      await stickerChoice.click()
      await commentsSection
        .getByRole("button", { name: "Gửi bình luận" })
        .click()
      await expect(
        commentsSection.locator("article").filter({ hasText: "Chào bạn" }).first()
      ).toBeVisible()

      // 8. Delete own comment without replies -> removed.
      await createdArticle
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Xóa" }).click()
      const deleteDialog = page.getByRole("alertdialog", {
        name: "Xóa bình luận này?",
      })
      await expect(deleteDialog).toBeVisible()
      await deleteDialog
        .getByRole("button", { name: "Xác nhận xóa" })
        .or(deleteDialog.getByRole("button", { name: "Xóa bình luận" }))
        .click()
      await expect(deleteDialog).toBeHidden()
      await expect(
        commentsSection.locator("article").filter({ hasText: editedText })
      ).toHaveCount(0)

      // Load page 2 so fixture comments #2 (3 replies) and #1 are rendered.
      await commentsSection
        .getByRole("button", { name: "Xem thêm bình luận" })
        .click()

      // 9. Replies: load more replies + create a new reply + deleted root keeps placeholder.
      const secondRoot = commentsSection
        .locator(`#comment-${communityFixtureId(2)}`)
      await expect(secondRoot).toBeVisible()
      await secondRoot
        .getByRole("button", { name: "Xem thêm 1 trả lời" })
        .click()
      await expect(
        secondRoot.getByText("Quay lại đọc chương đầu mới thấy!")
      ).toBeVisible()

      await secondRoot.getByRole("button", { name: "Trả lời" }).click()
      const replyInput = secondRoot.getByLabel("Viết câu trả lời")
      await replyInput.fill("Trả lời mới cho bình luận gốc")
      await secondRoot.getByRole("button", { name: "Gửi trả lời" }).click()
      await expect(
        secondRoot.locator("article").getByText("Trả lời mới cho bình luận gốc")
      ).toBeVisible()

      // Deleted root placeholder in fixture (index 5 -> id 6) has no avatar/menu, still shows replies.
      const deletedRoot = commentsSection.locator(
        `#comment-${communityFixtureId(6)}`
      )
      await expect(deletedRoot).toHaveAttribute(
        "aria-label",
        "Bình luận đã bị xóa"
      )
      await expect(deletedRoot.locator("> p")).toHaveText(
        "Bình luận đã bị xóa"
      )
      await expect(
        deletedRoot.getByRole("button", { name: "Thao tác bình luận" })
      ).toHaveCount(2)
      await expect(
        deletedRoot.locator('article button[aria-label="Thao tác bình luận"]')
      ).toHaveCount(2)
      await expect(
        deletedRoot.getByText("Mình vẫn thấy phần thảo luận bên dưới.")
      ).toBeVisible()

      // 10. Pending & Rejected comments (visible to owner) + "Yêu cầu xem lại".
      const pendingComment = commentsSection.locator(
        `#comment-${communityFixtureId(21)}`
      )
      await expect(pendingComment.getByText("Đang chờ duyệt")).toBeVisible()

      const rejectedComment = commentsSection.locator(
        `#comment-${communityFixtureId(22)}`
      )
      await expect(
        rejectedComment.getByText(/Bình luận cần được xem xét theo hướng dẫn cộng đồng/)
      ).toBeVisible()
      await rejectedComment
        .getByRole("button", { name: "Yêu cầu xem lại" })
        .click()
      const appealDialog = page.getByRole("dialog", {
        name: "Yêu cầu xem xét lại bình luận",
      })
      await appealDialog
        .getByLabel(/Lý do yêu cầu xem lại/)
        .fill("Bình luận của tôi chỉ bàn luận nội dung truyện.")
      await appealDialog
        .getByRole("button", { name: "Gửi yêu cầu xem lại" })
        .click()
      await expect(appealDialog).toBeHidden()
      await expect(
        rejectedComment.getByText("Đã gửi yêu cầu xem lại")
      ).toBeVisible()

      // 11. Report comment (201 then 409 duplicate).
      const targetComment = commentsSection.locator(
        `#comment-${communityFixtureId(1)}`
      )
      await targetComment
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Báo cáo bình luận" }).click()
      const reportDialog = page.getByRole("dialog", {
        name: "Báo cáo vi phạm",
      })
      await expect(reportDialog).toBeVisible()
      await reportDialog.getByLabel("Spam, quảng cáo hoặc liên kết rác").click()
      await reportDialog
        .getByLabel(/Chi tiết bổ sung/)
        .fill("Quảng cáo lặp lại nhiều lần")
      await reportDialog.getByRole("button", { name: "Gửi báo cáo" }).click()
      await expect(reportDialog).toBeHidden()

      await targetComment
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Báo cáo bình luận" }).click()
      await reportDialog.getByLabel("Spam, quảng cáo hoặc liên kết rác").click()
      await reportDialog.getByRole("button", { name: "Gửi báo cáo" }).click()
      await expect(
        reportDialog.getByText("Bạn đã báo cáo nội dung này rồi.")
      ).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(reportDialog).toBeHidden()

      // 12. Hash scroll (#comment-<id>) highlights a comment loaded on initial page 1.
      await page.goto(
        `/truyen/${featuredNovel.slug}#comment-${communityFixtureId(10)}`
      )
      const scrolledComment = page.locator(
        `#comment-${communityFixtureId(10)}`
      )
      await expect(scrolledComment).toBeVisible()
      await expect(scrolledComment).toBeInViewport()

      // Report novel (UI-04) & report chapter (UI-05).
      await page.getByRole("button", { name: "Báo cáo", exact: true }).click()
      const novelReportDialog = page.getByRole("dialog", {
        name: "Báo cáo vi phạm",
      })
      await novelReportDialog.getByLabel("Lý do khác").click()
      await novelReportDialog
        .getByRole("button", { name: "Gửi báo cáo" })
        .click()
      await expect(novelReportDialog).toBeHidden()

      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
        await assertNoHorizontalOverflow(page)
        await assertAccessible(page)
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      // Chapter page (UI-05): member comments + report chapter.
      await page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
      )
      const chapterReader = await waitForHydratedReader(page)
      await chapterReader.getByRole("button", { name: "Báo cáo chương" }).click()
      const chapterReportDialog = page.getByRole("dialog", {
        name: "Báo cáo vi phạm",
      })
      await waitForOverlaysSettled(page, chapterReportDialog)
      await chapterReportDialog.getByLabel("Vi phạm bản quyền").click()
      await chapterReportDialog
        .getByRole("button", { name: "Gửi báo cáo" })
        .click()
      await expect(chapterReportDialog).toBeHidden()
      await waitForOverlaysSettled(page)

      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })

  test("integrates with live P4-01 comments, stickers, moderation, and reports APIs", async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== "chromium",
      "Run real DB write integration once on Chromium to stay under per-IP/user rate limits"
    )
    test.setTimeout(60_000)

    const stickerProbe = await page.request.get("/api/v1/stickers")
    test.skip(stickerProbe.status() !== 200, "P4-01 API routes are not active")

    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
      new URL(origin).hostname
    )

    const uniqueTag = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`
    const credentials = {
      headers: { Origin: origin },
      data: {
        email: `e2e-live-${uniqueTag}@example.test`,
        password: SEED_LOCAL_PASSWORD,
      },
    }
    const signUpRes = await page.request.post("/api/v1/auth/sign-up", credentials)
    test.skip(!signUpRes.ok(), "Local Supabase auth is not running/seeded")
    const signInRes = await page.request.post("/api/v1/auth/sign-in", credentials)
    test.skip(!signInRes.ok(), "Failed to sign in fresh local user")

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [409, 422],
    })
    const { featuredNovel, lanternNovel } = CATALOG_E2E_DATA

    // Local Storage does not seed .webp files for stickers -> force clean onError fallback to sticker name.
    await page.route("**/storage/v1/object/public/stickers/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/webp",
        body: Buffer.from("invalid-webp-for-fallback-test"),
      })
    })

    try {
      await page.setViewportSize({ width: 1280, height: 720 })

      // 1. Seeded lanternNovel verifies real deleted root placeholder + reply + sticker comment + report 201/409.
      await page.goto(`/truyen/${lanternNovel.slug}`)
      const lanternComments = page.locator("#comments-section")
      await lanternComments.scrollIntoViewIfNeeded()
      await expect(
        lanternComments.getByText("Bình luận đã bị xóa")
      ).toBeVisible()
      await expect(
        lanternComments.getByText("Đoạn ở nhà ga cũng là đoạn mình thích nhất.")
      ).toBeVisible()
      await expect(lanternComments.getByText("Hay quá")).toBeVisible()

      await page.getByRole("button", { name: "Báo cáo", exact: true }).click()
      const reportDialog = page.getByRole("dialog", { name: "Báo cáo vi phạm" })
      await reportDialog.getByLabel("Spam, quảng cáo hoặc liên kết rác").click()
      await reportDialog.getByRole("button", { name: "Gửi báo cáo" }).click()
      await expect(reportDialog).toBeHidden()

      await page.getByRole("button", { name: "Báo cáo", exact: true }).click()
      await reportDialog.getByLabel("Spam, quảng cáo hoặc liên kết rác").click()
      await reportDialog.getByRole("button", { name: "Gửi báo cáo" }).click()
      await expect(
        reportDialog.getByText("Bạn đã báo cáo nội dung này rồi.")
      ).toBeVisible()
      await page.keyboard.press("Escape")

      // 2. Real 422 nifi-demo-block, create, react, edit, delete, and sticker create/cleanup on featuredNovel.
      await page.goto(`/truyen/${featuredNovel.slug}`)
      const commentsSection = page.locator("#comments-section")
      await commentsSection.scrollIntoViewIfNeeded()
      const composer = commentsSection.getByLabel("Viết bình luận")
      await expect(
        commentsSection
          .getByRole("region", { name: "Danh sách bình luận" })
          .or(commentsSection.getByText("Chưa có bình luận nào"))
      ).toBeVisible({ timeout: 10_000 })

      await composer.fill("Kiểm tra nifi-demo-block bị chặn")
      await commentsSection.getByRole("button", { name: "Gửi bình luận" }).click()
      await expect(
        commentsSection.getByText(/Bình luận chứa từ ngữ bị cấm/)
      ).toBeVisible()

      const liveText = `Bình luận thực tế ${uniqueTag}`
      await composer.fill(liveText)
      await commentsSection.getByRole("button", { name: "Gửi bình luận" }).click()

      const createdArticle = commentsSection
        .locator("article")
        .filter({ hasText: liveText })
        .first()
      await expect(createdArticle).toBeVisible()

      // Reaction PUT -> count 1, DELETE -> removed.
      await createdArticle.getByRole("button", { name: "Thích" }).click()
      await expect(createdArticle.getByText("1", { exact: true })).toBeVisible()
      await createdArticle.getByRole("button", { name: "Thích" }).click()
      await expect(
        createdArticle.getByRole("button", { name: "Thích" })
      ).toHaveAttribute("aria-pressed", "false")

      // Edit live comment.
      const updatedText = `${liveText} đã chỉnh`
      await createdArticle
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Sửa" }).click()
      const editInput = createdArticle.getByLabel("Chỉnh sửa bình luận")
      await expect(editInput).toBeVisible()
      await editInput.fill(updatedText)
      await expect(editInput).toHaveValue(updatedText)
      await createdArticle.getByRole("button", { name: "Lưu thay đổi" }).click()
      await expect(createdArticle.getByText(updatedText)).toBeVisible()
      await expect(createdArticle.getByText(/đã chỉnh sửa/)).toBeVisible()

      // Delete live comment cleanly.
      await createdArticle
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Xóa" }).click()
      await page.getByRole("button", { name: "Xóa bình luận" }).click()
      await expect(
        commentsSection.locator("article").filter({ hasText: updatedText })
      ).toHaveCount(0)

      // Real /api/v1/stickers fallback + sticker comment create & cleanup.
      await commentsSection.getByRole("button", { name: "Chèn nhãn dán" }).click()
      const stickerBtn = page.getByRole("button", {
        name: "Chọn nhãn dán Chào bạn",
      })
      await expect(stickerBtn).toBeVisible()
      await expect(stickerBtn.getByText("Chào bạn")).toBeVisible()
      await stickerBtn.click()
      await composer.fill(`Nhãn dán thực tế ${uniqueTag}`)
      await commentsSection.getByRole("button", { name: "Gửi bình luận" }).click()

      const stickerArticle = commentsSection
        .locator("article")
        .filter({ hasText: `Nhãn dán thực tế ${uniqueTag}` })
        .first()
      await expect(stickerArticle).toBeVisible()
      await stickerArticle
        .getByRole("button", { name: "Thao tác bình luận" })
        .click()
      await page.getByRole("menuitem", { name: "Xóa" }).click()
      await page.getByRole("button", { name: "Xóa bình luận" }).click()
      await expect(stickerArticle).toHaveCount(0)

      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })

  test("Tab navigation loads the deferred comments section without scrolling", async ({
    page,
  }) => {
    const { featuredNovel } = CATALOG_E2E_DATA
    await page.setViewportSize({ width: 390, height: 320 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    // The short viewport keeps the section off screen at first load.
    const focusable = page.locator(
      "#comments-section :is(a[href], button, textarea)"
    )
    await expect(page.locator("#comments-section")).toBeAttached()
    await expect(page.locator("#comments-section")).not.toBeInViewport()
    await expect(focusable).toHaveCount(0)
    const section = await page.locator("#comments-section").elementHandle()

    await expect(async () => {
      await page.keyboard.press("Tab")
      await expect(focusable.first()).toBeAttached({ timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    // Swapping the content must keep the section node, or scrolling to it can fail.
    expect(await section?.evaluate((node) => node.isConnected)).toBe(true)
  })
})
