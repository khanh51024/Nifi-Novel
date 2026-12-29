import { expect, type Page, test } from "@playwright/test"

import {
  studioChapterFixtures,
  studioNovelDetailFixtures,
} from "../../src/lib/contracts/fixtures/studio"
import {
  studioChapterDetailSchema,
  studioChapterPageSchema,
  type StudioChapterDetail,
  type StudioNovelDetail,
} from "../../src/lib/contracts/studio"
import {
  chapterCreateInputSchema,
  chapterOrderInputSchema,
  chapterSubmitInputSchema,
  chapterUpdateInputSchema,
  withdrawInputSchema,
} from "../../src/lib/schemas/studio"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  dismissToasts,
  trackRuntimeErrors,
} from "./helpers/runtime"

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

const APPROVED_NOVEL = studioNovelDetailFixtures[2]!
const DRAFT_NOVEL = studioNovelDetailFixtures[0]!

function cloneChaptersForNovel(novelId: string): StudioChapterDetail[] {
  return studioChapterFixtures
    .filter((entry) => entry.novelId === novelId)
    .map((entry) => studioChapterDetailSchema.parse({ ...entry.detail }))
}

interface ChapterStubTracker {
  novel: StudioNovelDetail
  chapters: StudioChapterDetail[]
  createdBatches: Array<Array<Record<string, unknown>>>
  submittedIds: string[][]
  reorderedIds: string[][]
  patchedRequests: Array<{ id: string; body: Record<string, unknown> }>
  withdrawnIds: string[]
  deletedIds: string[]
  listRequests: Array<{ cursor: string | null; limit: number; status: string | null }>
  forcePendingReview409OnPatch: boolean
  forceNovelNotSubmitted409OnSubmit: boolean
  paginateSize: number | null
}

async function setupChapterStubs(
  page: Page,
  options: {
    novel?: StudioNovelDetail
    chapters?: StudioChapterDetail[]
    paginateSize?: number | null
    forceNovelNotSubmitted409OnSubmit?: boolean
    forcePendingReview409OnPatch?: boolean
  } = {}
): Promise<ChapterStubTracker> {
  const novel = options.novel ?? { ...APPROVED_NOVEL }
  const initialChapters =
    options.chapters ?? cloneChaptersForNovel(novel.id)

  const tracker: ChapterStubTracker = {
    novel,
    chapters: initialChapters,
    createdBatches: [],
    submittedIds: [],
    reorderedIds: [],
    patchedRequests: [],
    withdrawnIds: [],
    deletedIds: [],
    listRequests: [],
    forcePendingReview409OnPatch: options.forcePendingReview409OnPatch ?? false,
    forceNovelNotSubmitted409OnSubmit:
      options.forceNovelNotSubmitted409OnSubmit ?? false,
    paginateSize: options.paginateSize ?? null,
  }

  let nextIdSeq = 9100

  // GET /api/v1/studio/novels/{id}
  await page.route(
    `**/api/v1/studio/novels/${novel.id}`,
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(tracker.novel),
      })
    }
  )

  // GET /api/v1/studio/novels/{id}/chapters
  await page.route(
    `**/api/v1/studio/novels/${novel.id}/chapters*`,
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue()
        return
      }
      const url = new URL(route.request().url())
      const status = url.searchParams.get("status")
      const cursor = url.searchParams.get("cursor")
      const limitParam = Number(url.searchParams.get("limit") ?? "20")
      tracker.listRequests.push({ cursor, limit: limitParam, status })

      const filtered = tracker.chapters
        .filter((ch) => !status || ch.state === status)
        .sort((a, b) => a.number - b.number)

      const startIndex = cursor
        ? filtered.findIndex((ch) => ch.number > Number(cursor))
        : 0
      const effectiveStart = startIndex === -1 ? filtered.length : startIndex
      const pageSize =
        tracker.paginateSize !== null
          ? Math.min(tracker.paginateSize, limitParam)
          : limitParam
      const slice = filtered.slice(effectiveStart, effectiveStart + pageSize)
      const hasMore = effectiveStart + pageSize < filtered.length
      const nextCursor =
        hasMore && slice.length > 0
          ? String(slice[slice.length - 1]!.number)
          : null

      const body = studioChapterPageSchema.parse({
        items: slice,
        nextCursor,
      })

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    }
  )

  // POST /api/v1/novels/{id}/chapters
  await page.route(`**/api/v1/novels/${novel.id}/chapters`, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue()
      return
    }
    const raw = route.request().postDataJSON() as {
      chapters: Array<Record<string, unknown>>
    }
    const parsed = chapterCreateInputSchema.parse(raw)
    tracker.createdBatches.push(raw.chapters)

    const nowIso = new Date().toISOString()
    let maxNumber = tracker.chapters.reduce(
      (max, ch) => Math.max(max, ch.number),
      0
    )
    const ids: string[] = []
    for (const draft of parsed.chapters) {
      nextIdSeq += 1
      maxNumber += 1
      const id = `00000000-0000-4000-8000-${String(nextIdSeq).padStart(12, "0")}`
      ids.push(id)
      tracker.chapters.push(
        studioChapterDetailSchema.parse({
          id,
          number: maxNumber,
          title: draft.title ?? `Chương ${maxNumber}`,
          label: draft.label,
          volume: draft.volume,
          state: "draft",
          content: draft.content,
          charCount: [...draft.content].length,
          pendingRevision: null,
          pendingRevisionContent: null,
          lastDecision: null,
          duplicateWarning: null,
          updatedAt: nowIso,
          publishedAt: null,
        })
      )
    }

    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ids }),
    })
  })

  // POST /api/v1/novels/{id}/chapters/submit
  await page.route(
    `**/api/v1/novels/${novel.id}/chapters/submit`,
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue()
        return
      }
      const raw = route.request().postDataJSON() as Record<string, unknown>
      const parsed = chapterSubmitInputSchema.parse(raw)
      tracker.submittedIds.push(parsed.chapterIds)

      if (tracker.forceNovelNotSubmitted409OnSubmit) {
        await route.fulfill({
          status: 409,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/conflict",
            title: "Không thể gửi duyệt chương",
            status: 409,
            code: "VALIDATION_FAILED",
            detail: "Truyện chưa đủ điều kiện gửi duyệt chương.",
            requestId: "req-submit-novel-first",
          }),
        })
        return
      }

      let submitted = 0
      const nowIso = new Date().toISOString()
      for (const id of parsed.chapterIds) {
        const target = tracker.chapters.find((ch) => ch.id === id)
        if (target && (target.state === "draft" || target.state === "rejected")) {
          target.state = "pending"
          target.updatedAt = nowIso
          submitted += 1
        }
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ submitted }),
      })
    }
  )

  // PUT /api/v1/novels/{id}/chapters/order
  await page.route(
    `**/api/v1/novels/${novel.id}/chapters/order`,
    async (route) => {
      if (route.request().method() !== "PUT") {
        await route.continue()
        return
      }
      const raw = route.request().postDataJSON() as Record<string, unknown>
      const parsed = chapterOrderInputSchema.parse(raw)
      tracker.reorderedIds.push(parsed.order)

      const byId = new Map(tracker.chapters.map((ch) => [ch.id.toLowerCase(), ch]))
      const reordered: StudioChapterDetail[] = []
      parsed.order.forEach((id, idx) => {
        const ch = byId.get(id)
        if (ch) {
          reordered.push({ ...ch, number: idx + 1 })
        }
      })
      tracker.chapters = reordered

      await route.fulfill({ status: 204 })
    }
  )

  // POST /api/v1/studio/withdraw
  await page.route("**/api/v1/studio/withdraw", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue()
      return
    }
    const raw = route.request().postDataJSON() as Record<string, unknown>
    const parsed = withdrawInputSchema.parse(raw)
    tracker.withdrawnIds.push(parsed.targetId)

    const target = tracker.chapters.find((ch) => ch.id === parsed.targetId)
    if (!target) {
      await route.fulfill({ status: 404, body: "{}" })
      return
    }
    if (target.state === "pending") {
      target.state = "draft"
      target.updatedAt = new Date().toISOString()
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ withdrawn: "submission" }),
      })
      return
    }
    if (target.pendingRevision) {
      target.pendingRevision = null
      target.pendingRevisionContent = null
      target.updatedAt = new Date().toISOString()
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ withdrawn: "revision" }),
      })
      return
    }
    await route.fulfill({
      status: 409,
      contentType: "application/problem+json",
      body: JSON.stringify({
        code: "VALIDATION_FAILED",
        detail: "Chương không có nội dung chờ duyệt để rút lại.",
      }),
    })
  })

  // GET / PATCH / DELETE /api/v1/chapters/{id}
  await page.route("**/api/v1/chapters/*", async (route) => {
    const url = new URL(route.request().url())
    const id = url.pathname.split("/").pop() ?? ""
    const method = route.request().method()
    const index = tracker.chapters.findIndex((ch) => ch.id === id)

    if (index === -1) {
      await route.fulfill({
        status: 404,
        contentType: "application/problem+json",
        body: JSON.stringify({
          code: "FORBIDDEN",
          detail: "Không tìm thấy chương.",
        }),
      })
      return
    }

    const chapter = tracker.chapters[index]!

    if (method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(chapter),
      })
      return
    }

    if (method === "PATCH") {
      const raw = route.request().postDataJSON() as Record<string, unknown>
      const parsed = chapterUpdateInputSchema.parse(raw)
      tracker.patchedRequests.push({ id, body: raw })

      if (tracker.forcePendingReview409OnPatch) {
        await route.fulfill({
          status: 409,
          contentType: "application/problem+json",
          body: JSON.stringify({
            type: "/errors/pending-review",
            title: "Chương đang có nội dung chờ duyệt. Hãy rút lại trước khi sửa.",
            status: 409,
            code: "PENDING_REVIEW",
            detail:
              "Chương đang có nội dung chờ duyệt. Hãy rút lại trước khi sửa.",
            requestId: "req-pending-review",
          }),
        })
        return
      }

      const nowIso = new Date().toISOString()
      if (chapter.state === "approved" && (parsed.title !== undefined || parsed.content !== undefined)) {
        const revisionId = "00000000-0000-4000-8000-000000009999"
        chapter.pendingRevision = { id: revisionId, createdAt: nowIso }
        chapter.pendingRevisionContent = parsed.content ?? chapter.content
        if (parsed.label !== undefined) chapter.label = parsed.label
        if (parsed.volume !== undefined) chapter.volume = parsed.volume
        chapter.updatedAt = nowIso
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ applied: "revision", revisionId }),
        })
        return
      }

      if (parsed.title !== undefined) chapter.title = parsed.title
      if (parsed.label !== undefined) chapter.label = parsed.label
      if (parsed.volume !== undefined) chapter.volume = parsed.volume
      if (parsed.content !== undefined) {
        chapter.content = parsed.content
        chapter.charCount = [...parsed.content].length
      }
      chapter.updatedAt = nowIso

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ applied: "direct", revisionId: null }),
      })
      return
    }

    if (method === "DELETE") {
      tracker.deletedIds.push(id)
      tracker.chapters.splice(index, 1)
      await route.fulfill({ status: 204 })
      return
    }

    await route.continue()
  })

  return tracker
}

test.describe("Studio chapters — UI-15 & UI-16 (P5-09)", () => {
  test("UI-15: import .txt 3 chapters -> edit title -> create drafts -> verify 1280px, 375px & axe", async ({
    page,
    baseURL,
  }) => {
    const auth = await signInSeedUser(page, baseURL, "seed-author@example.test")
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const tracker = await setupChapterStubs(page)
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 820 })
    await page.goto(`/studio/truyen/${APPROVED_NOVEL.id}/chuong`)

    await expect(
      page.getByRole("heading", { name: "Quản lý chương", level: 1 })
    ).toBeVisible()
    await expect(page.getByText("Quyển 1").first()).toBeVisible()
    await expect(page.getByText("Qua bến").first()).toBeVisible()

    // Mở hộp thoại nhập nhiều chương từ .txt
    await page.getByRole("button", { name: "Nhập từ tệp .txt" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()

    const txtContent = [
      "Ghi chú đầu bản thảo sẽ bị bỏ qua",
      "Chương 1: Khởi hành",
      "Đoạn một của chương khởi hành.",
      "",
      "Đoạn hai của chương khởi hành.",
      "Chapter 2 - Qua sông",
      "Con đò tách bến trong sương sớm.",
      "第 三 章：Bến mới",
      "Ánh đèn vàng hiện ra bên bờ.",
    ].join("\n")

    await dialog.locator('input[type="file"]').setInputFiles({
      name: "ban-thao-3-chuong.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(txtContent, "utf-8"),
    })

    // Hiển thị warnings từ splitChapters và 3 chương xem trước
    await expect(
      dialog.getByText("Đã bỏ qua văn bản trước tiêu đề chương đầu tiên.")
    ).toBeVisible()
    await expect(dialog.getByText("Xem trước 3 chương")).toBeVisible()

    // Sửa tiêu đề chương đầu tiên trước khi tạo
    const titleInputs = dialog.getByLabel("Tiêu đề")
    await expect(titleInputs).toHaveCount(3)
    await titleInputs.nth(0).fill("Khởi hành (đã biên tập)")

    await dialog.getByRole("button", { name: "Tạo 3 chương nháp" }).click()
    await expect(dialog).toBeHidden()

    expect(tracker.createdBatches).toHaveLength(1)
    expect(tracker.createdBatches[0]).toHaveLength(3)
    expect(tracker.createdBatches[0]![0]?.title).toBe("Khởi hành (đã biên tập)")

    await expect(page.getByText("Khởi hành (đã biên tập)").first()).toBeVisible()

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Quản lý chương/)

    // Mobile 375px
    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })

  test("UI-15: multi-select 2 chapters -> bulk submit & 409 novel-not-submitted guidance", async ({
    page,
    baseURL,
  }) => {
    const auth = await signInSeedUser(page, baseURL, "seed-author@example.test")
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const chapters = cloneChaptersForNovel(DRAFT_NOVEL.id).slice(0, 3)
    chapters[0]!.state = "draft"
    chapters[1]!.state = "rejected"
    chapters[2]!.state = "pending"

    const tracker = await setupChapterStubs(page, {
      novel: { ...DRAFT_NOVEL },
      chapters,
      forceNovelNotSubmitted409OnSubmit: true,
    })
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [409] })

    await page.setViewportSize({ width: 1280, height: 820 })
    await page.goto(`/studio/truyen/${DRAFT_NOVEL.id}/chuong`)

    await expect(page.getByText("Qua bến").first()).toBeVisible()

    // Chọn 3 chương (2 hợp lệ để gửi duyệt: draft + rejected; 1 pending chỉ hợp lệ rút lại)
    const table = page.locator("table")
    await table.getByLabel("Chọn Qua bến").click()
    await table.getByLabel("Chọn Thư tay").click()
    await table.getByLabel("Chọn Người đưa thư").click()

    await expect(page.getByText("Đã chọn 3 chương")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Gửi duyệt (2)" })
    ).toBeEnabled()
    await expect(
      page.getByRole("button", { name: "Rút lại (1)" })
    ).toBeEnabled()

    // Lần 1: 409 do truyện chưa gửi duyệt -> hiện gợi ý + link mở trang truyện
    await page.getByRole("button", { name: "Gửi duyệt (2)" }).click()
    await expect(
      page.getByText("Cần gửi duyệt truyện trước khi gửi duyệt chương")
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: "Mở trang truyện" }).first()
    ).toHaveAttribute("href", `/studio/truyen/${DRAFT_NOVEL.id}`)

    // Lần 2: cho phép gửi duyệt thành công -> báo "Đã gửi 2/2 chương"
    tracker.forceNovelNotSubmitted409OnSubmit = false
    await page.getByRole("button", { name: "Gửi duyệt (2)" }).click()
    await expect(
      page.getByText("Đã gửi 2/2 chương để kiểm duyệt.")
    ).toBeVisible()
    expect(tracker.submittedIds.at(-1)).toEqual([
      chapters[0]!.id,
      chapters[1]!.id,
    ])

    runtime.assertClean()
  })

  test("UI-15: keyboard reorder loads all pages via nextCursor & sends full order array", async ({
    page,
    baseURL,
  }) => {
    const auth = await signInSeedUser(page, baseURL, "seed-author@example.test")
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const chapters = cloneChaptersForNovel(APPROVED_NOVEL.id).slice(0, 4)
    const tracker = await setupChapterStubs(page, {
      chapters,
      paginateSize: 2,
    })
    const runtime = await trackRuntimeErrors(page)

    await page.setViewportSize({ width: 1280, height: 820 })
    await page.goto(`/studio/truyen/${APPROVED_NOVEL.id}/chuong`)

    // Trang đầu chỉ tải 2 chương (vì paginateSize = 2)
    await expect(page.getByText("Đang hiển thị 2 chương.")).toBeVisible()

    // Bật chế độ Sắp xếp -> phải tải hết toàn bộ 4 chương qua nextCursor
    await page.getByRole("button", { name: "Sắp xếp" }).click()
    await expect(
      page.getByText("Đang ở chế độ sắp xếp thứ tự chương")
    ).toBeVisible()
    await expect(page.locator("ol li")).toHaveCount(4)

    // Di chuyển chương #2 ("Thư tay") lên đầu bằng nút bàn phím
    const moveUpSecond = page.getByRole("button", {
      name: "Đưa Thư tay lên trên",
    })
    await moveUpSecond.focus()
    await page.keyboard.press("Enter")

    // aria-live thông báo vị trí mới
    await expect(
      page.getByText("Đã chuyển Thư tay đến vị trí 1 trên 4.")
    ).toBeAttached()

    await page.getByRole("button", { name: "Lưu thứ tự" }).click()
    await expect(
      page.getByText("Đã lưu thứ tự mới cho 4 chương.")
    ).toBeVisible()

    expect(tracker.reorderedIds).toHaveLength(1)
    expect(tracker.reorderedIds[0]).toEqual([
      chapters[1]!.id,
      chapters[0]!.id,
      chapters[2]!.id,
      chapters[3]!.id,
    ])

    runtime.assertClean()
  })

  test("UI-16: create mode blocks > 100,000 chars, restores localStorage draft, clears on save", async ({
    page,
    baseURL,
  }) => {
    const auth = await signInSeedUser(page, baseURL, "seed-author@example.test")
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const tracker = await setupChapterStubs(page)
    const runtime = await trackRuntimeErrors(page)

    // Tạo mới thiếu ?novel= -> hiển thị trang 404 (notFound() stream trong Suspense PPR)
    await page.goto("/studio/chuong/moi")
    await expect(
      page.getByRole("heading", { name: /404|Không tìm thấy/i })
    ).toBeVisible()

    await page.setViewportSize({ width: 1280, height: 820 })
    const createUrl = `/studio/chuong/moi?novel=${APPROVED_NOVEL.id}`
    await page.goto(createUrl)

    await expect(
      page.getByRole("heading", { name: "Soạn chương mới", level: 1 })
    ).toBeVisible()
    await expect(page.locator('form[data-hydrated="true"]')).toBeVisible()

    const titleInput = page.getByLabel("Tiêu đề chương")
    const contentInput = page.getByLabel(/Nội dung chương/)
    const saveButton = page.getByRole("button", { name: "Tạo chương nháp" })

    // Nhập > 100.000 ký tự -> bị chặn nút Lưu kèm thông báo
    await contentInput.fill("a".repeat(100_005))
    await expect(saveButton).toBeDisabled()
    await expect(
      page.getByText(/vượt quá giới hạn 100\.000 ký tự/).first()
    ).toBeVisible()

    // Nhập nội dung hợp lệ để tự lưu nháp localStorage
    await titleInput.fill("Chương nháp phục hồi")
    await contentInput.fill("Đoạn một.\n\nĐoạn hai có dòng trống.")

    const draftKey = `nifinovel:studio:chapter-draft:moi:${APPROVED_NOVEL.id}`
    // Chờ đúng bản nháp có tiêu đề: bản quá dài phía trên có thể đã được tự lưu trước đó
    await expect
      .poll(() =>
        page.evaluate((key) => window.localStorage.getItem(key), draftKey)
      )
      .toContain("Chương nháp phục hồi")

    // Tải lại trang -> hiện banner khôi phục nháp localStorage
    await page.reload()
    await expect(
      page.getByText("Tìm thấy bản nháp lưu tự động trên trình duyệt")
    ).toBeVisible()
    await page.getByRole("button", { name: "Khôi phục bản nháp" }).click()
    await expect(titleInput).toHaveValue("Chương nháp phục hồi")

    // Xem trước dạng đọc tách đoạn text thuần
    await page.getByRole("tab", { name: "Xem trước dạng đọc" }).click()
    await expect(page.getByText("2 đoạn văn")).toBeVisible()
    await expect(page.getByText("Đoạn hai có dòng trống.")).toBeVisible()

    // Tạo chương thành công -> xóa nháp localStorage & điều hướng sang /studio/chuong/{newId}?novel=...
    await page.getByRole("button", { name: "Tạo chương nháp" }).click()
    await page.waitForURL(
      new RegExp(
        `/studio/chuong/00000000-0000-4000-8000-000000009101\\?novel=${APPROVED_NOVEL.id}`
      )
    )

    const draftAfterSave = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      draftKey
    )
    expect(draftAfterSave).toBeNull()
    expect(tracker.createdBatches).toHaveLength(1)

    runtime.assertClean()
  })

  test("UI-16: pending chapter is read-only & withdrawable; approved chapter revision & 409 PENDING_REVIEW", async ({
    page,
    baseURL,
  }) => {
    const auth = await signInSeedUser(page, baseURL, "seed-author@example.test")
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const chapters = cloneChaptersForNovel(APPROVED_NOVEL.id)
    const pendingChapter = chapters.find((ch) => ch.state === "pending")!
    const approvedChapter = chapters.find((ch) => ch.state === "approved")!
    // Xóa sẵn pendingRevision để test luồng tạo bản sửa mới
    approvedChapter.pendingRevision = null
    approvedChapter.pendingRevisionContent = null

    const tracker = await setupChapterStubs(page, { chapters })
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [409] })

    await page.setViewportSize({ width: 1280, height: 820 })

    // 1. Chương pending -> chỉ đọc + nút "Rút lại để sửa"
    await page.goto(
      `/studio/chuong/${pendingChapter.id}?novel=${APPROVED_NOVEL.id}`
    )
    await expect(
      page.getByText("Chương đang chờ kiểm duyệt — Chế độ chỉ đọc")
    ).toBeVisible()
    await expect(page.getByLabel("Tiêu đề chương")).toBeDisabled()
    await expect(page.getByLabel(/Nội dung chương/)).toBeDisabled()

    await page.getByRole("button", { name: "Rút lại để sửa" }).click()
    await expect(page.getByLabel("Tiêu đề chương")).toBeEnabled()
    expect(tracker.withdrawnIds).toContain(pendingChapter.id)

    // 2. Chương approved -> sửa nội dung tạo bản sửa chờ duyệt
    await page.goto(
      `/studio/chuong/${approvedChapter.id}?novel=${APPROVED_NOVEL.id}`
    )
    await expect(
      page.getByRole("status").filter({ hasText: "Chương đã công khai:" })
    ).toBeVisible()
    await page
      .getByLabel(/Nội dung chương/)
      .fill("Nội dung bản sửa mới cho chương đã công khai.")
    await page.getByRole("button", { name: "Gửi bản sửa chờ duyệt" }).click()

    await expect(
      page.getByText("Đang có bản sửa chờ duyệt").first()
    ).toBeVisible()
    // PATCH chỉ gửi trường content đã đổi, không gửi trường thừa
    expect(tracker.patchedRequests[0]?.body).toEqual({
      content: "Nội dung bản sửa mới cho chương đã công khai.",
    })

    // Xem tab nội dung bản sửa chờ duyệt
    await page.getByRole("tab", { name: "Nội dung bản sửa chờ duyệt" }).click()
    await expect(
      page.getByText("Nội dung bản sửa mới cho chương đã công khai.")
    ).toBeVisible()

    // 3. Thử lưu khi máy chủ trả 409 PENDING_REVIEW -> hiện detail máy chủ + nút tải lại
    tracker.forcePendingReview409OnPatch = true
    await page.getByRole("tab", { name: "Soạn thảo" }).click()
    await page.getByLabel("Tiêu đề chương").fill("Tiêu đề mới gây 409")
    await page.getByRole("button", { name: "Gửi bản sửa chờ duyệt" }).click()
    await expect(
      page
        .getByText(
          /Chương đang có nội dung chờ duyệt\. Hãy rút lại trước khi sửa\./
        )
        .first()
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Tải lại dữ liệu" })
    ).toBeVisible()

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Soạn thảo chương/)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })

  test("UI-15 (P7-05): imports 5 MB .txt in Web Worker without server upload, cancels stale file switch, and creates drafts", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000)
    const auth = await signInSeedUser(page, baseURL, "seed-author@example.test")
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const tracker = await setupChapterStubs(page)
    const runtime = await trackRuntimeErrors(page)

    let serverImportCalls = 0
    await page.route(
      `**/api/v1/novels/${APPROVED_NOVEL.id}/chapters/import`,
      async (route) => {
        serverImportCalls += 1
        await route.fulfill({
          status: 500,
          contentType: "application/problem+json",
          body: JSON.stringify({
            code: "INTERNAL",
            detail: "Unexpected server import call when Web Worker is available",
          }),
        })
      }
    )

    let workerSpawnedCount = 0
    page.on("worker", () => {
      workerSpawnedCount += 1
    })

    await page.setViewportSize({ width: 1280, height: 820 })
    await page.goto(`/studio/truyen/${APPROVED_NOVEL.id}/chuong`)

    await expect(
      page.getByRole("heading", { name: "Quản lý chương", level: 1 })
    ).toBeVisible()

    await page.getByRole("button", { name: "Nhập từ tệp .txt" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()

    // Build a ~4.95 MB UTF-8 .txt (60 chapters × ~82 KB each, under 5 MB total and 100k chars/chapter).
    const chapterParagraph =
      "Gió đêm thổi dọc bờ sông, ánh đèn ga tàu hắt xuống mặt nước phẳng lặng tạo nên vệt sáng dài.\n\n".repeat(
        680
      )
    const chapters5Mb = Array.from(
      { length: 60 },
      (_, idx) => `Chương ${idx + 1}: Bản thảo lớn ${idx + 1}\n${chapterParagraph}`
    ).join("\n")
    const buffer5Mb = Buffer.from(chapters5Mb, "utf-8")
    expect(buffer5Mb.byteLength).toBeGreaterThan(4.5 * 1024 * 1024)
    expect(buffer5Mb.byteLength).toBeLessThanOrEqual(5 * 1024 * 1024)

    const fileInput = dialog.locator('input[type="file"]')
    await fileInput.setInputFiles({
      name: "ban-thao-5mb.txt",
      mimeType: "text/plain",
      buffer: buffer5Mb,
    })

    // Worker parses 5 MB locally without invoking /chapters/import.
    await expect(dialog.getByText("Xem trước 60 chương")).toBeVisible({
      timeout: 15_000,
    })
    expect(workerSpawnedCount).toBeGreaterThanOrEqual(1)
    expect(serverImportCalls).toBe(0)

    // Selecting a new file immediately replaces/cancels previous parse result.
    const secondTxt = [
      `Chương 1: Thay thế nhanh\n${"Đoạn thay thế.\n\n".repeat(5500)}`,
      "Chương 2: Chương cuối thay thế\nNội dung chương cuối sau khi đổi tệp.",
    ].join("\n")
    const secondBuffer = Buffer.from(secondTxt, "utf-8")
    expect(secondBuffer.byteLength).toBeGreaterThanOrEqual(100 * 1024)

    await fileInput.setInputFiles({
      name: "ban-thao-thay-the.txt",
      mimeType: "text/plain",
      buffer: secondBuffer,
    })
    await expect(dialog.getByText("Xem trước 2 chương")).toBeVisible({
      timeout: 15_000,
    })
    await expect(dialog.getByText("Xem trước 60 chương")).toBeHidden()
    expect(serverImportCalls).toBe(0)

    // Create the 2 drafts parsed by the worker.
    await dialog.getByRole("button", { name: "Tạo 2 chương nháp" }).click()
    await expect(dialog).toBeHidden()

    expect(tracker.createdBatches).toHaveLength(1)
    expect(tracker.createdBatches[0]).toHaveLength(2)
    expect(tracker.createdBatches[0]![0]?.title).toBe("Thay thế nhanh")

    await dismissToasts(page)
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page, /Quản lý chương/)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    runtime.assertClean()
  })
})
