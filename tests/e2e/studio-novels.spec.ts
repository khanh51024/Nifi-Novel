import { expect, type Page, test } from "@playwright/test"

import { genreFixtures } from "../../src/lib/contracts/fixtures/catalog"
import {
  studioNovelDetailFixtures,
  studioStatsFixture,
} from "../../src/lib/contracts/fixtures/studio"
import {
  authorRequestFixtures,
} from "../../src/lib/contracts/fixtures/takedown"
import {
  coverUploadResultSchema,
  studioNovelDetailSchema,
  studioNovelPageSchema,
  type StudioNovelDetail,
} from "../../src/lib/contracts/studio"
import type { MyAuthorRequest } from "../../src/lib/contracts/takedown"
import {
  novelDraftInputSchema,
  novelUpdateInputSchema,
  withdrawInputSchema,
} from "../../src/lib/schemas/studio"
import { authorRequestInputSchema } from "../../src/lib/schemas/takedown"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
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
  return { ok: res.ok(), status: res.status(), origin }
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

function cloneInitialNovels(): StudioNovelDetail[] {
  return studioNovelDetailFixtures.map((novel) =>
    studioNovelDetailSchema.parse({
      ...novel,
      coverUrl: novel.coverUrl ? TINY_SVG_DATA_URI : null,
      coverPreviewUrl: novel.coverPreviewUrl ? TINY_SVG_DATA_URI : null,
    })
  )
}

interface StudioStubTracker {
  novels: StudioNovelDetail[]
  statsRequestedIds: string[]
  createdPayloads: Array<Record<string, unknown>>
  patchPayloads: Array<{ id: string; body: Record<string, unknown> }>
  coverUploads: Array<{ id: string; hasFileField: boolean }>
  appeals: Array<{ queueId: string; message: string }>
  deletedIds: string[]
  submitRequiresDescription: boolean
}

async function setupStudioNovelStubs(
  page: Page,
  options: { submitRequiresDescription?: boolean } = {}
): Promise<StudioStubTracker> {
  const tracker: StudioStubTracker = {
    novels: cloneInitialNovels(),
    statsRequestedIds: [],
    createdPayloads: [],
    patchPayloads: [],
    coverUploads: [],
    appeals: [],
    deletedIds: [],
    submitRequiresDescription: options.submitRequiresDescription ?? false,
  }

  // Stub genres for fast deterministic rendering
  await page.route("**/api/v1/genres", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(genreFixtures),
    })
  })

  // Stub GET /api/v1/studio/novels (list)
  await page.route("**/api/v1/studio/novels?*", async (route) => {
    const url = new URL(route.request().url())
    const state = url.searchParams.get("state")
    const filtered = tracker.novels.filter(
      (item) => !state || item.state === state
    )
    const pageBody = studioNovelPageSchema.parse({
      items: filtered,
      nextCursor: null,
    })
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pageBody),
    })
  })

  await page.route("**/api/v1/studio/novels", async (route) => {
    const pageBody = studioNovelPageSchema.parse({
      items: tracker.novels,
      nextCursor: null,
    })
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pageBody),
    })
  })

  // Stub GET /api/v1/studio/novels/{id}/stats
  await page.route("**/api/v1/studio/novels/*/stats*", async (route) => {
    const url = new URL(route.request().url())
    const parts = url.pathname.split("/")
    const id = parts[parts.length - 2] ?? ""
    tracker.statsRequestedIds.push(id)
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(studioStatsFixture),
    })
  })

  // Stub GET /api/v1/studio/novels/{id}
  await page.route(/\/api\/v1\/studio\/novels\/[^/?]+$/, async (route) => {
    const url = new URL(route.request().url())
    const id = url.pathname.split("/").pop() ?? ""
    if (id === "00000000-0000-4000-8000-000000000404") {
      await route.fulfill({
        status: 404,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/not-found",
          title: "Không tìm thấy tài nguyên.",
          status: 404,
          code: "FORBIDDEN",
          detail: "Không tìm thấy truyện.",
          requestId: "req-404",
        }),
      })
      return
    }
    if (id === "00000000-0000-4000-8000-000000000403") {
      await route.fulfill({
        status: 403,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/forbidden",
          title: "Bạn không có quyền thực hiện thao tác này.",
          status: 403,
          code: "FORBIDDEN",
          detail: "Bạn không có quyền truy cập truyện này.",
          requestId: "req-403",
        }),
      })
      return
    }
    const found = tracker.novels.find((item) => item.id === id)
    if (!found) {
      await route.fulfill({
        status: 404,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/not-found",
          title: "Không tìm thấy tài nguyên.",
          status: 404,
          code: "FORBIDDEN",
          detail: "Không tìm thấy truyện.",
          requestId: "req-missing",
        }),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(found),
    })
  })

  // Stub POST /api/v1/novels
  await page.route("**/api/v1/novels", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue()
      return
    }
    const raw = route.request().postDataJSON() as Record<string, unknown>
    tracker.createdPayloads.push(raw)
    const parsed = novelDraftInputSchema.parse(raw)
    const newId = "00000000-0000-4000-8000-000000009901"
    const newSlug = "truyen-moi-e2e"
    const nowIso = new Date().toISOString()
    const createdDetail = studioNovelDetailSchema.parse({
      id: newId,
      slug: newSlug,
      title: parsed.title,
      titleOriginal: parsed.titleOriginal,
      altTitles: parsed.altTitles,
      authorName: parsed.authorName,
      sourceLang: parsed.sourceLang,
      originLang: parsed.originLang,
      description: parsed.description,
      coverUrl: null,
      coverPreviewUrl: null,
      genres: parsed.genres,
      status: parsed.status,
      isMature: parsed.isMature,
      state: "draft",
      isHidden: false,
      chapterCounts: { draft: 0, pending: 0, published: 0, rejected: 0 },
      pendingRevision: null,
      lastDecision: null,
      viewsTotal: 0,
      rightsConfirmedAt: nowIso,
      updatedAt: nowIso,
    })
    tracker.novels = [createdDetail, ...tracker.novels]
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ id: newId, slug: newSlug }),
    })
  })

  // Stub POST /api/v1/novels/{id}/cover
  await page.route("**/api/v1/novels/*/cover", async (route) => {
    const url = new URL(route.request().url())
    const parts = url.pathname.split("/")
    const id = parts[parts.length - 2] ?? ""
    const postData = route.request().postData() ?? ""
    const hasFileField = postData.includes('name="file"')
    tracker.coverUploads.push({ id, hasFileField })
    expect(hasFileField).toBe(true)

    const target = tracker.novels.find((item) => item.id === id)
    if (target) {
      target.coverPreviewUrl = TINY_SVG_DATA_URI
      target.updatedAt = new Date().toISOString()
    }

    const result = coverUploadResultSchema.parse({
      coverPath: `${id}/0123456789abcdef0123456789abcdef.webp`,
      previewUrl: TINY_SVG_DATA_URI,
      width: 600,
      height: 900,
    })
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(result),
    })
  })

  // Stub POST /api/v1/novels/{id}/submit
  await page.route("**/api/v1/novels/*/submit", async (route) => {
    const url = new URL(route.request().url())
    const parts = url.pathname.split("/")
    const id = parts[parts.length - 2] ?? ""
    const target = tracker.novels.find((item) => item.id === id)

    if (
      tracker.submitRequiresDescription &&
      target &&
      (!target.description || target.description.trim().length === 0)
    ) {
      await route.fulfill({
        status: 400,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/validation-failed",
          title: "Một số thông tin chưa hợp lệ.",
          status: 400,
          code: "VALIDATION_FAILED",
          detail: "Vui lòng bổ sung mô tả truyện trước khi gửi duyệt.",
          fields: {
            description: "Cần nhập mô tả truyện trước khi gửi duyệt.",
          },
          requestId: "req-submit-400",
        }),
      })
      return
    }

    if (target) {
      target.state = "pending"
      target.updatedAt = new Date().toISOString()
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        queueId: "00000000-0000-4000-8000-000000007701",
      }),
    })
  })

  // Stub PUT /api/v1/novels/{id}/hidden
  await page.route("**/api/v1/novels/*/hidden", async (route) => {
    const url = new URL(route.request().url())
    const parts = url.pathname.split("/")
    const id = parts[parts.length - 2] ?? ""
    const body = route.request().postDataJSON() as { hidden: boolean }
    const target = tracker.novels.find((item) => item.id === id)
    if (target) {
      target.isHidden = Boolean(body.hidden)
      target.updatedAt = new Date().toISOString()
    }
    await route.fulfill({ status: 204 })
  })

  // Stub PATCH & DELETE /api/v1/novels/{id}
  await page.route(/\/api\/v1\/novels\/[^/?]+$/, async (route) => {
    const method = route.request().method()
    if (method !== "PATCH" && method !== "DELETE") {
      await route.continue()
      return
    }
    const url = new URL(route.request().url())
    const id = url.pathname.split("/").pop() ?? ""
    const target = tracker.novels.find((item) => item.id === id)

    if (method === "DELETE") {
      tracker.deletedIds.push(id)
      tracker.novels = tracker.novels.filter((item) => item.id !== id)
      await route.fulfill({ status: 204 })
      return
    }

    const raw = route.request().postDataJSON() as Record<string, unknown>
    expect("rightsConfirmed" in raw).toBe(false)
    tracker.patchPayloads.push({ id, body: raw })
    const parsed = novelUpdateInputSchema.parse(raw)

    if (target) {
      if (target.state === "approved") {
        target.pendingRevision = {
          id: "00000000-0000-4000-8000-000000008801",
          createdAt: new Date().toISOString(),
        }
        if (parsed.genres) target.genres = parsed.genres
        if (parsed.status) target.status = parsed.status
        target.updatedAt = new Date().toISOString()
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            applied: "revision",
            revisionId: target.pendingRevision.id,
          }),
        })
        return
      }

      if (parsed.title !== undefined) target.title = parsed.title
      if (parsed.titleOriginal !== undefined)
        target.titleOriginal = parsed.titleOriginal
      if (parsed.altTitles !== undefined) target.altTitles = parsed.altTitles
      if (parsed.authorName !== undefined) target.authorName = parsed.authorName
      if (parsed.sourceLang !== undefined) target.sourceLang = parsed.sourceLang
      if (parsed.originLang !== undefined) target.originLang = parsed.originLang
      if (parsed.description !== undefined)
        target.description = parsed.description
      if (parsed.genres !== undefined) target.genres = parsed.genres
      if (parsed.isMature !== undefined) target.isMature = parsed.isMature
      if (parsed.status !== undefined) target.status = parsed.status
      target.updatedAt = new Date().toISOString()
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ applied: "direct", revisionId: null }),
    })
  })

  // Stub POST /api/v1/studio/withdraw
  await page.route("**/api/v1/studio/withdraw", async (route) => {
    const raw = route.request().postDataJSON()
    const parsed = withdrawInputSchema.parse(raw)
    const target = tracker.novels.find((item) => item.id === parsed.targetId)
    let withdrawn: "submission" | "revision" = "submission"
    if (target) {
      if (target.state === "pending") {
        target.state = "draft"
        withdrawn = "submission"
      } else if (target.pendingRevision) {
        target.pendingRevision = null
        withdrawn = "revision"
      }
      target.updatedAt = new Date().toISOString()
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ withdrawn }),
    })
  })

  // Stub POST /api/v1/moderation/{queueId}/appeal
  await page.route("**/api/v1/moderation/*/appeal", async (route) => {
    const url = new URL(route.request().url())
    const parts = url.pathname.split("/")
    const queueId = parts[parts.length - 2] ?? ""
    const raw = route.request().postDataJSON() as { message: string }
    tracker.appeals.push({ queueId, message: raw.message })
    for (const novel of tracker.novels) {
      if (novel.lastDecision?.queueId === queueId) {
        novel.lastDecision = { ...novel.lastDecision, canAppeal: false }
      }
    }
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ id: "00000000-0000-4000-8000-000000006601" }),
    })
  })

  return tracker
}

test.describe("P5-08 Studio novels & author request", () => {
  test("UI-13 dashboard: status labels, lazy stats chart, appeal dialog, and typed delete confirmation", async ({
    page,
    baseURL,
  }) => {
    const authorAuth = await signInSeedUser(
      page,
      baseURL,
      "seed-author@example.test"
    )
    test.skip(!authorAuth.ok, "Local Supabase auth is not running")

    const tracker = await setupStudioNovelStubs(page)
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/studio")

    await expect(
      page.getByRole("heading", { name: "Truyện của tôi", level: 1 })
    ).toBeVisible()

    // Status labels: approved -> "Đã công khai", flagged -> "Đang được xem xét"
    await expect(page.getByText("Câu cá tháng Chạp")).toBeVisible()
    await expect(page.getByText("Ga đêm")).toBeVisible()
    await expect(page.getByText("Hạt mưa xanh")).toBeVisible()
    await expect(page.getByText("Đã công khai").first()).toBeVisible()
    await expect(page.getByText("Đang được xem xét").first()).toBeVisible()
    await expect(page.getByText("Đang có bản sửa chờ duyệt").first()).toBeVisible()

    // Stats API must NOT be called automatically on list load
    expect(tracker.statsRequestedIds).toEqual([])

    // Expanding chart on a single card calls GET /studio/novels/{id}/stats lazily
    const approvedNovel = studioNovelDetailFixtures[2]!
    const gaDemCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: approvedNovel.title })
      .first()
    await gaDemCard.getByRole("button", { name: "Xem lượt đọc 30 ngày" }).click()
    await expect(gaDemCard.getByText("Lượt đọc 30 ngày gần nhất")).toBeVisible()
    expect(tracker.statsRequestedIds).toEqual([approvedNovel.id])
    await expect(
      gaDemCard.locator("table.sr-only tbody tr")
    ).toHaveCount(30)

    // Filter tab works via keyboard ArrowRight + click
    const allTab = page.getByRole("tab", { name: "Tất cả" })
    await allTab.focus()
    await page.keyboard.press("ArrowRight")
    await expect(page.getByRole("tab", { name: "Bản nháp" })).toBeFocused()
    await page.getByRole("tab", { name: "Bị từ chối" }).click()
    await expect(page.getByText("Quán nhỏ trong ngõ")).toBeVisible()
    await expect(page.getByText("Câu cá tháng Chạp")).toHaveCount(0)

    // Appeal action on rejected novel
    await page.getByRole("button", { name: "Kháng nghị" }).click()
    await expect(
      page.getByRole("heading", { name: "Kháng nghị quyết định từ chối" })
    ).toBeVisible()
    await page
      .getByLabel(/Lý do kháng nghị/)
      .fill("Tôi đã chỉnh sửa lại mô tả truyện, bỏ hết liên kết ngoài.")
    await page.getByRole("button", { name: "Gửi kháng nghị" }).click()
    await expect(page.getByText("Đã gửi kháng nghị")).toBeVisible()
    expect(tracker.appeals).toHaveLength(1)

    // Switch back to all and delete a draft novel with typed title confirmation
    await page.getByRole("tab", { name: "Tất cả" }).click()
    const draftCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Câu cá tháng Chạp" })
      .first()
    await draftCard.getByRole("button", { name: "Xóa truyện" }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    const confirmBtn = dialog.getByRole("button", { name: "Xóa truyện" })
    await expect(confirmBtn).toBeDisabled()
    await dialog.getByRole("textbox").fill("Câu cá tháng Chạp")
    await expect(confirmBtn).toBeEnabled()
    await confirmBtn.click()
    await expect(page.getByText("Câu cá tháng Chạp")).toHaveCount(0)
    expect(tracker.deletedIds).toContain(studioNovelDetailFixtures[0]!.id)

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Truyện của tôi/)

    // Check 375px mobile viewport
    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })

  test("UI-14 create novel (validation block, strict payload) -> redirect -> upload cover -> submit", async ({
    page,
    baseURL,
  }) => {
    const authorAuth = await signInSeedUser(
      page,
      baseURL,
      "seed-author@example.test"
    )
    test.skip(!authorAuth.ok, "Local Supabase auth is not running")

    const tracker = await setupStudioNovelStubs(page, {
      submitRequiresDescription: true,
    })
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [400] })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/studio/truyen/moi")

    await expect(
      page.getByRole("heading", { name: "Tạo truyện mới", level: 1 })
    ).toBeVisible()
    await expect(
      page.getByText("Lưu bản nháp trước để tải ảnh bìa")
    ).toBeVisible()

    // Missing title is blocked client-side (no POST sent)
    await page.getByRole("button", { name: "Lưu bản nháp" }).click()
    await expect(
      page.getByText("Tên truyện cần từ 1 đến 200 ký tự.").first()
    ).toBeVisible()
    expect(tracker.createdPayloads).toHaveLength(0)

    // Fill valid draft without description first (so submit 400 can be verified)
    await page.getByLabel(/Tên truyện \(tiếng Việt\)/).fill("Đêm mưa qua cầu")
    await page.getByLabel("Tiên hiệp").click()
    await page.getByLabel(/Tôi cam kết có quyền đăng tải/).click()

    // Wait > 1s so localStorage autosave runs (without cover) and verify cleanup after create
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.localStorage.getItem("nifi-studio-novel-draft:moi")
        )
      )
      .not.toBeNull()
    const rawDraftBeforeSave = await page.evaluate(() =>
      window.localStorage.getItem("nifi-studio-novel-draft:moi")
    )
    expect(rawDraftBeforeSave).not.toContain("cover")

    await page.getByRole("button", { name: "Lưu bản nháp" }).click()
    await page.waitForURL(
      /\/studio\/truyen\/00000000-0000-4000-8000-000000009901/
    )
    expect(tracker.createdPayloads).toHaveLength(1)
    expect(tracker.createdPayloads[0]?.rightsConfirmed).toBe(true)
    const rawDraftAfterSave = await page.evaluate(() =>
      window.localStorage.getItem("nifi-studio-novel-draft:moi")
    )
    expect(rawDraftAfterSave).toBeNull()

    await expect(
      page.getByRole("heading", { name: "Đêm mưa qua cầu", level: 1 })
    ).toBeVisible()

    // Upload cover via multipart field "file"
    const fileInput = page.locator("#novel-cover-input")
    await fileInput.setInputFiles({
      name: "cover.png",
      mimeType: "image/png",
      buffer: Buffer.from(TINY_PNG_BASE64, "base64"),
    })
    await expect
      .poll(() => tracker.coverUploads.length)
      .toBe(1)
    expect(tracker.coverUploads[0]?.hasFileField).toBe(true)
    await expect(
      page.locator('img[alt*="Xem trước ảnh bìa"]')
    ).toBeVisible()

    // Submit without description -> 400 highlights description field
    await page.getByRole("button", { name: "Gửi duyệt" }).click()
    await expect(
      page.getByText("Chưa thể gửi duyệt truyện")
    ).toBeVisible()
    await expect(
      page.getByText("Cần nhập mô tả truyện trước khi gửi duyệt.").first()
    ).toBeVisible()

    // Add description, save draft, then submit successfully
    await page
      .getByLabel(/Mô tả truyện/)
      .fill("Một chuyến tàu đêm đi qua chiếc cầu gỗ cũ ngoài ngoại ô.")
    await page.getByRole("button", { name: "Lưu thay đổi" }).click()
    await expect.poll(() => tracker.patchPayloads.length).toBe(1)

    await page.getByRole("button", { name: "Gửi duyệt" }).click()
    await expect(
      page.getByText("Truyện đang chờ kiểm duyệt")
    ).toBeVisible()

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Sửa truyện/)
    runtime.assertClean()
  })

  test("UI-14 edit public novel (revision banner, PATCH without rightsConfirmed) and pending read-only + withdraw", async ({
    page,
    baseURL,
  }) => {
    const authorAuth = await signInSeedUser(
      page,
      baseURL,
      "seed-author@example.test"
    )
    test.skip(!authorAuth.ok, "Local Supabase auth is not running")

    const tracker = await setupStudioNovelStubs(page)
    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 404],
    })

    // 1. Public (approved) novel shows revision banner and PATCH omits rightsConfirmed
    const approvedNovel = studioNovelDetailFixtures[2]!
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/studio/truyen/${approvedNovel.id}`)

    await expect(
      page.getByText(
        "Sửa sẽ tạo bản sửa chờ duyệt; người đọc vẫn thấy bản cũ."
      )
    ).toBeVisible()

    const titleInput = page.getByLabel(/Tên truyện \(tiếng Việt\)/)
    await titleInput.fill("Ga đêm (bản sửa)")
    await page
      .getByRole("button", { name: "Gửi bản sửa chờ duyệt" })
      .click()
    await expect.poll(() => tracker.patchPayloads.length).toBe(1)
    expect("rightsConfirmed" in tracker.patchPayloads[0]!.body).toBe(false)

    // 2. Pending novel is read-only and withdraw unlocks editing
    const pendingNovel = studioNovelDetailFixtures[1]!
    await page.goto(`/studio/truyen/${pendingNovel.id}`)

    await expect(page.getByText("Truyện đang chờ kiểm duyệt")).toBeVisible()
    await expect(page.getByLabel(/Tên truyện \(tiếng Việt\)/)).toBeDisabled()

    await page
      .getByRole("button", { name: "Rút lại để sửa" })
      .first()
      .click()
    await expect(page.getByLabel(/Tên truyện \(tiếng Việt\)/)).toBeEnabled()

    // 3. 404 and 403 API states on UI-14
    await page.goto(
      "/studio/truyen/00000000-0000-4000-8000-000000000404"
    )
    await expect(page.getByText("Không tìm thấy truyện")).toBeVisible()

    await page.goto(
      "/studio/truyen/00000000-0000-4000-8000-000000000403"
    )
    await expect(page.getByText("Không có quyền truy cập")).toBeVisible()

    // Mobile 375px check on edit page
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`/studio/truyen/${approvedNovel.id}`)
    await expect(
      page.getByRole("heading", { name: approvedNovel.title, level: 1 })
    ).toBeVisible()
    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })

  test("Non-author reader sees author request form and pending status after submission", async ({
    page,
    baseURL,
  }) => {
    const readerAuth = await signInSeedUser(
      page,
      baseURL,
      "seed-reader@example.test"
    )
    test.skip(!readerAuth.ok, "Local Supabase auth is not running")

    let currentRequest: MyAuthorRequest = null
    await page.route("**/api/v1/me/author-request", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(currentRequest),
        })
        return
      }
      if (route.request().method() === "POST") {
        const raw = route.request().postDataJSON()
        const parsed = authorRequestInputSchema.parse(raw)
        currentRequest = {
          ...authorRequestFixtures[0]!,
          status: "pending",
          message: parsed.message,
          reason: null,
          decidedAt: null,
        }
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(currentRequest),
        })
        return
      }
      await route.continue()
    })

    const runtime = await trackRuntimeErrors(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/studio")

    await expect(
      page.getByRole("heading", { name: "Yêu cầu trở thành tác giả" })
    ).toBeVisible()

    // Too short message blocked client-side
    await page.getByLabel(/Giới thiệu & lý do/).fill("Ngắn quá")
    await page.getByRole("button", { name: "Gửi yêu cầu làm tác giả" }).click()
    await expect(
      page.getByText(
        "Vui lòng nhập ít nhất 20 ký tự để quản trị viên có đủ thông tin xét duyệt."
      )
    ).toBeVisible()

    // Valid message submits and transitions to pending notice
    const validMessage =
      "Tôi muốn đăng tiểu thuyết ngắn sáng tác bằng tiếng Việt định kỳ mỗi tuần."
    await page.getByLabel(/Giới thiệu & lý do/).fill(validMessage)
    await page.getByRole("button", { name: "Gửi yêu cầu làm tác giả" }).click()

    await expect(
      page.getByText("Yêu cầu của bạn đang chờ quản trị viên xét duyệt")
    ).toBeVisible()
    await expect(page.getByText(validMessage)).toBeVisible()

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Truyện của tôi/)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })
})
