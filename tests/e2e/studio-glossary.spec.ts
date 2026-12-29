import { expect, type APIRequestContext, type Page, test } from "@playwright/test"

import { chapterPayloadSchema } from "../../src/lib/contracts/catalog"
import { glossaryTermCreatedSchema } from "../../src/lib/contracts/glossary"
import { translationEventSchema } from "../../src/lib/contracts/translation"
import { uuidSchema } from "../../src/lib/schemas/common"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import { resolveBaseOrigin } from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  dismissToasts,
  trackRuntimeErrors,
} from "./helpers/runtime"

const PROJECT_CHAPTER_AND_PREFIX: Record<
  string,
  { chapterNumber: number; prefix: string }
> = {
  chromium: { chapterNumber: 15, prefix: "P307C" },
  firefox: { chapterNumber: 16, prefix: "P307F" },
  webkit: { chapterNumber: 17, prefix: "P307W" },
  mobile: { chapterNumber: 18, prefix: "P307M" },
}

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

async function signInOrSignUpStudioMember(
  req: APIRequestContext,
  origin: string,
  projectName: string
) {
  const credentials = {
    headers: { Origin: origin },
    data: {
      email: `e2e-studio-${projectName}@example.test`,
      password: SEED_LOCAL_PASSWORD,
    },
  }
  let res = await req.post("/api/v1/auth/sign-in", credentials)
  if (res.status() === 401) {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
      new URL(origin).hostname
    )
    const signUpRes = await req.post("/api/v1/auth/sign-up", credentials)
    expect(signUpRes.ok()).toBe(true)
    res = await req.post("/api/v1/auth/sign-in", credentials)
  }
  expect(res.ok()).toBe(true)
}

async function ensureChapterTranslationAndFeedback(
  req: APIRequestContext,
  origin: string,
  novelSlug: string,
  chapterNumber: number,
  feedbacks: ReadonlyArray<{ paragraphIndex: number; message: string }>
) {
  const chRes = await req.get(
    `/api/v1/novels/${novelSlug}/chapters/${chapterNumber}`
  )
  expect(chRes.ok()).toBe(true)
  const payload = chapterPayloadSchema.parse(await chRes.json())

  let translationId = payload.translation?.id ?? null

  if (!translationId || payload.translation?.status !== "done") {
    const trRes = await req.post(
      `/api/v1/chapters/${payload.chapter.id}/translations`,
      {
        headers: { Origin: origin },
        data: { translationId: null, force: false },
      }
    )
    expect(trRes.status()).toBe(200)
    const lines = (await trRes.text())
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => translationEventSchema.parse(JSON.parse(line)))
    expect(lines.at(-1)?.type).toBe("done")
    const metaEvent = lines.find((line) => line.type === "meta")
    if (metaEvent?.type === "meta") {
      translationId = metaEvent.translationId
    }
  }

  expect(translationId).not.toBeNull()
  for (const feedback of feedbacks) {
    const fbRes = await req.post(
      `/api/v1/translations/${translationId!}/feedback`,
      {
        headers: {
          Origin: origin,
          "Idempotency-Key": crypto.randomUUID(),
        },
        data: {
          paragraphIndex: feedback.paragraphIndex,
          message: feedback.message,
        },
      }
    )
    expect(fbRes.status()).toBe(201)
    const fbBody = (await fbRes.json()) as { id?: unknown }
    expect(uuidSchema.safeParse(fbBody.id).success).toBe(true)
  }
}

test.describe("Studio glossary UI-17 & translation feedback UI-27 (P3-07)", () => {
  test.describe.configure({ mode: "serial" })

  test("enforces studio permissions (guest redirect, stranger 403, moderator aal1 MFA banner + API 403, vi novel empty)", async ({
    page,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [403] })
    const { featuredNovel, novelLifecycle } = CATALOG_E2E_DATA
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const glossaryPath = `/studio/truyen/${featuredNovel.id}/thuat-ngu`
    const feedbackPath = `/studio/truyen/${featuredNovel.id}/bao-loi-dich`

    // 1. Guest is redirected to sign-in with deep-link ?next=.
    await page.goto(glossaryPath)
    await page.waitForURL((url) => url.pathname === "/dang-nhap")
    expect(new URL(page.url()).searchParams.get("next")).toBe(glossaryPath)

    // 2. Non-owner reader (seed-reader) is blocked with friendly 403 UI.
    const readerAuth = await signInSeedUser(
      page,
      testInfo.project.use.baseURL,
      "seed-reader@example.test"
    )
    test.skip(!readerAuth.ok, "Local Supabase auth is not running")

    try {
      await page.goto(glossaryPath)
      await expect(
        page.getByRole("heading", { name: "Không có quyền truy cập" })
      ).toBeVisible()
      await expect(page.getByText("Bảng thuật ngữ dịch")).toBeHidden()

      await page.goto(feedbackPath)
      await expect(
        page.getByRole("heading", { name: "Không có quyền truy cập" })
      ).toBeVisible()

      // 3. Moderator without aal2 sees 2FA reminder banner; API still decides and returns 403 (§12.1).
      // Unmount authenticated header (NotificationBell) before revoking the session cookie so no late /unread-count 401 fires.
      await page.goto("about:blank")
      await page.request.post("/api/v1/auth/sign-out", {
        headers: { Origin: origin },
      })
      const modAuth = await signInSeedUser(
        page,
        testInfo.project.use.baseURL,
        "seed-moderator@example.test"
      )
      expect(modAuth.ok).toBe(true)

      await page.goto(glossaryPath)
      await expect(page.getByText(/Cần xác thực hai lớp/)).toBeVisible()
      await expect(
        page.getByRole("link", { name: "Xác minh 2FA" })
      ).toHaveAttribute(
        "href",
        `/xac-minh-mfa?next=${encodeURIComponent(glossaryPath)}`
      )

      await page.getByRole("button", { name: "Nhập CSV" }).click()
      const modCsvDialog = page.getByRole("dialog", {
        name: "Nhập thuật ngữ từ CSV",
      })
      await expect(modCsvDialog).toBeVisible()
      await modCsvDialog.locator('input[type="file"]').setInputFiles({
        name: "mod-check.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "source_term,target_term,term_type,aliases,priority,note\nModCheck,Thử KD,other,,50,\n",
          "utf8"
        ),
      })
      await modCsvDialog
        .getByRole("button", { name: "Bắt đầu nhập CSV" })
        .click()
      await expect(
        modCsvDialog.getByText(/Bạn không có quyền thực hiện thao tác này/)
      ).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(modCsvDialog).toBeHidden()

      await page.goto(feedbackPath)
      await expect(page.getByText(/Cần xác thực hai lớp/)).toBeVisible()
      await expect(
        page.getByText(/Bạn không có quyền thực hiện thao tác này/).first()
      ).toBeVisible()

      // 4. Invalid novel UUID resolves to 404.
      await page.goto("/studio/truyen/not-a-valid-uuid/thuat-ngu")
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

      // 5. Vietnamese-source novel owned by seed-author shows dedicated empty message.
      await page.goto("about:blank")
      await page.request.post("/api/v1/auth/sign-out", {
        headers: { Origin: origin },
      })
      const authorAuth = await signInSeedUser(
        page,
        testInfo.project.use.baseURL,
        "seed-author@example.test"
      )
      expect(authorAuth.ok).toBe(true)

      await page.goto(
        `/studio/truyen/${novelLifecycle.redirectTargetId}/thuat-ngu`
      )
      await expect(
        page.getByText("Truyện tiếng Việt không dùng bảng thuật ngữ")
      ).toBeVisible()

      await assertAccessible(page)
      await assertNoHorizontalOverflow(page)
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })

  test("manages glossary terms, member proposals, CSV import errors, and translation feedback with manual edit", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(60_000)
    const projectMeta = PROJECT_CHAPTER_AND_PREFIX[testInfo.project.name]
    if (!projectMeta) {
      throw new Error(`No P3-07 chapter/prefix for project ${testInfo.project.name}`)
    }
    const { chapterNumber, prefix } = projectMeta

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [400, 422],
    })
    const { featuredNovel } = CATALOG_E2E_DATA
    const authorAuth = await signInSeedUser(
      page,
      testInfo.project.use.baseURL,
      "seed-author@example.test"
    )
    test.skip(!authorAuth.ok, "Local Supabase auth is not running")

    const memberReq = await playwright.request.newContext({
      baseURL: authorAuth.origin,
    })

    const glossaryUrl = `/studio/truyen/${featuredNovel.id}/thuat-ngu`

    try {
      await signInOrSignUpStudioMember(
        memberReq,
        authorAuth.origin,
        testInfo.project.name
      )

      const editFeedbackMessage = `[${prefix}-EDIT] Cần chỉnh cụm nước quét qua cho tự nhiên hơn.`
      const closeFeedbackMessage = `[${prefix}-CLOSE] Câu cuối cần chốt gọn hơn.`
      await ensureChapterTranslationAndFeedback(
        memberReq,
        authorAuth.origin,
        featuredNovel.slug,
        chapterNumber,
        [
          { paragraphIndex: 1, message: editFeedbackMessage },
          { paragraphIndex: 2, message: closeFeedbackMessage },
        ]
      )

      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 1280, height: 720 })
      }
      await page.goto(glossaryUrl)

      await expect(
        page.getByRole("heading", { name: "Bảng thuật ngữ dịch" })
      ).toBeVisible()
      await expect(
        page.getByText(/Đổi bảng thuật ngữ không tự động dịch lại các chương cũ/)
      ).toBeVisible()
      // Let sibling Suspense boundaries (AnnouncementBannerBar) hydrate before Radix Dialog sets aria-hidden on body siblings.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              window.sessionStorage.getItem("nifinovel:announcements-cache") !==
              null
          )
        )
        .toBe(true)

      // Keyboard check on header toolbar dialog trigger + Escape focus return.
      const headerActions = page
        .getByRole("button", { name: "Nhập CSV" })
        .locator("xpath=..")
      const addButton = headerActions.getByRole("button", {
        name: "Thêm thuật ngữ",
      })
      await addButton.focus()
      await page.keyboard.press("Enter")
      const formDialog = page.getByRole("dialog", { name: "Thêm thuật ngữ mới" })
      await expect(formDialog).toBeVisible()

      // Blur validation check.
      const sourceInput = formDialog.getByLabel(/Thuật ngữ gốc/)
      await sourceInput.focus()
      await sourceInput.blur()
      await expect(
        formDialog.getByText(/Vui lòng nhập thuật ngữ gốc/)
      ).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(formDialog).toBeHidden()
      await expect(addButton).toBeFocused()

      // 1. Author adds term -> approved immediately (also initializes glossary if null).
      const primarySource = `${prefix}_BeaconLight`
      const primaryTargetV1 = `Đèn hải đăng ${prefix}`
      const primaryTargetV2 = `Hải đăng ${prefix}`

      await addButton.click()
      await formDialog.getByLabel(/Thuật ngữ gốc/).fill(primarySource)
      await formDialog.getByLabel(/Bản dịch chuẩn/).fill(primaryTargetV1)
      await formDialog
        .getByLabel(/Biến thể/)
        .fill(`${prefix}_Lamp | Ngọn đèn cổ`)
      await formDialog.getByLabel(/Độ ưu tiên/).fill("80")
      await formDialog.getByLabel(/Ghi chú/).fill(`Thuật ngữ mẫu ${prefix}`)
      const addTermResPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          /\/api\/v1\/glossaries\/[^/]+\/terms$/.test(res.url())
      )
      await formDialog.getByRole("button", { name: "Lưu thuật ngữ" }).click()
      const addTermRes = await addTermResPromise
      expect(addTermRes.status()).toBe(201)
      const createdPrimary = glossaryTermCreatedSchema.parse(
        await addTermRes.json()
      )
      await expect(formDialog).toBeHidden()

      // Filter search box by project prefix so concurrent projects never crowd out our rows.
      const searchBox = page.getByPlaceholder(/Tìm theo từ gốc/)
      await searchBox.fill(prefix)
      const primaryRow = page.locator("tbody tr", { hasText: primarySource }).first()
      await expect(primaryRow).toBeVisible()
      await expect(primaryRow.getByText(primaryTargetV1)).toBeVisible()
      await expect(primaryRow.getByText("Đang dùng")).toBeVisible()
      await expect(page.getByText(/Phiên bản #/)).toBeVisible()

      // Author edits approved term -> creates superseding approved version.
      await primaryRow.getByRole("button", { name: "Sửa" }).click()
      const editFormDialog = page.getByRole("dialog", {
        name: "Cập nhật thuật ngữ đã duyệt",
      })
      await expect(editFormDialog).toBeVisible()
      await editFormDialog.getByLabel(/Bản dịch chuẩn/).fill(primaryTargetV2)
      // Giữ lần tải lại danh sách: dòng cũ phải hết nút "Sửa" ngay, không chờ máy chủ trả danh sách mới.
      let releaseReload = () => {}
      const reloadHeld = new Promise<void>((resolve) => {
        releaseReload = resolve
      })
      const termsListUrl = /\/api\/v1\/glossaries\/[^/]+\/terms\?/
      await page.route(termsListUrl, async (route) => {
        await reloadHeld
        await route.continue()
      })
      await editFormDialog
        .getByRole("button", { name: "Lưu bản thay thế" })
        .click()
      await expect(editFormDialog).toBeHidden()
      const replacedRow = page.locator("tbody tr", { hasText: primaryTargetV1 })
      await expect(replacedRow.getByText("Đã thay thế").first()).toBeVisible()
      await expect(replacedRow.getByText("Đang dùng")).toHaveCount(0)
      await expect(replacedRow.getByRole("button", { name: "Sửa" })).toHaveCount(0)
      releaseReload()
      await expect(
        page.locator("tbody tr", { hasText: primaryTargetV2 }).first()
      ).toBeVisible()
      await page.unroute(termsListUrl)

      // 2. Member proposes new term via real API -> author reviews & approves.
      const proposedSource = `${prefix}_BellTower`
      const proposedTarget = `Tháp chuông ${prefix}`
      const proposeRes = await memberReq.post(
        `/api/v1/glossaries/${createdPrimary.glossaryId}/terms`,
        {
          headers: { Origin: authorAuth.origin },
          data: {
            sourceTerm: proposedSource,
            targetTerm: proposedTarget,
            termType: "place",
            aliases: [`${prefix}_Tower`],
            priority: 65,
            note: "Đề xuất từ thành viên kiểm thử",
          },
        }
      )
      expect(proposeRes.status()).toBe(201)

      // Filter by status "Chờ duyệt" and reload or switch filter to fetch proposed terms.
      const statusTrigger = page.getByRole("combobox", {
        name: "Lọc theo trạng thái",
      })
      await statusTrigger.click()
      await page.getByRole("option", { name: "Chờ duyệt" }).click()
      await searchBox.fill(prefix)

      const proposedRow = page.locator("tbody tr", { hasText: proposedSource })
      await expect(proposedRow).toBeVisible()
      await proposedRow.getByRole("button", { name: "Xét duyệt" }).click()

      const decisionDialog = page.getByRole("dialog", {
        name: "Xét duyệt đề xuất thuật ngữ",
      })
      await expect(decisionDialog).toBeVisible()
      await expect(decisionDialog.getByText(proposedSource)).toBeVisible()
      await expect(decisionDialog.getByText(proposedTarget)).toBeVisible()
      await decisionDialog
        .getByLabel(/Ghi chú duyệt/)
        .fill(`Duyệt đề xuất ${prefix}`)
      await decisionDialog
        .getByRole("button", { name: "Duyệt thuật ngữ" })
        .click()
      await expect(decisionDialog).toBeHidden()

      // Switch filter back to "Đang dùng" to verify approved status.
      await statusTrigger.click()
      await page.getByRole("option", { name: "Đang dùng" }).click()
      await searchBox.fill(proposedSource)
      await expect(
        page.locator("tbody tr", { hasText: proposedSource }).getByText("Đang dùng")
      ).toBeVisible()

      // 3. Delete one term with ConfirmDialog naming the term.
      const deleteSourceRow = page.locator("tbody tr", {
        hasText: proposedSource,
      })
      await deleteSourceRow.getByRole("button", { name: "Xóa" }).click()
      const confirmDelete = page.getByRole("alertdialog", {
        name: "Xóa thuật ngữ này?",
      })
      await expect(confirmDelete).toBeVisible()
      await expect(confirmDelete).toContainText(proposedSource)
      await confirmDelete.getByRole("button", { name: "Xác nhận xóa" }).click()
      await expect(confirmDelete).toBeHidden()
      await expect(
        page.locator("tbody tr", { hasText: proposedSource })
      ).toHaveCount(0)

      // 4. CSV Import: invalid header gives 400 InlineAlert; valid header + 1 bad formula line reports exact line 3.
      await searchBox.fill("")

      await page.getByRole("button", { name: "Nhập CSV" }).click()
      const csvDialog = page.getByRole("dialog", {
        name: "Nhập thuật ngữ từ CSV",
      })
      await expect(csvDialog).toBeVisible()
      await expect(
        csvDialog.getByRole("button", { name: "Tải mẫu CSV" })
      ).toBeVisible()

      const fileInput = csvDialog.locator('input[type="file"]')
      await fileInput.setInputFiles({
        name: "bad-header.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("wrong,header,only\nA,B,other\n", "utf8"),
      })
      await expect(
        csvDialog.getByText(/Tiêu đề CSV chưa đúng 6 cột bắt buộc/)
      ).toBeVisible()
      await csvDialog.getByRole("button", { name: "Bắt đầu nhập CSV" }).click()
      await expect(
        csvDialog.getByText(/Một số thông tin chưa hợp lệ/)
      ).toBeVisible()

      const csvValid = `${prefix}_SeaBell,Chuông biển ${prefix},item,${prefix}_Bell|Hải linh,70,Dòng hợp lệ`
      const csvInvalid = `=BAD_${prefix},Công thức lỗi,other,,50,Bị từ chối`
      const csvValid2 = `${prefix}_SeaMist,Sương biển ${prefix},other,,40,<b>Văn bản thuần</b>`
      await fileInput.setInputFiles({
        name: `terms-${prefix}.csv`,
        mimeType: "text/csv",
        buffer: Buffer.from(
          `source_term,target_term,term_type,aliases,priority,note\n${csvValid}\n${csvInvalid}\n${csvValid2}\n`,
          "utf8"
        ),
      })
      await expect(
        csvDialog.getByText(/Xem trước 3 dòng dữ liệu đầu/)
      ).toBeVisible()
      await expect(csvDialog.getByText("<b>Văn bản thuần</b>")).toBeVisible()

      await csvDialog.getByRole("button", { name: "Bắt đầu nhập CSV" }).click()
      await expect(
        csvDialog.getByText(
          /Kết quả nhập: (đã thêm 2, bỏ qua 0|đã thêm 0, bỏ qua 2), lỗi 1 dòng/
        )
      ).toBeVisible()
      await expect(csvDialog.getByText(/Dòng 3:/)).toBeVisible()

      await csvDialog.getByRole("button", { name: "Đóng" }).first().click()
      await expect(csvDialog).toBeHidden()

      await searchBox.fill(`${prefix}_SeaBell`)
      await expect(
        page.locator("tbody tr", { hasText: `${prefix}_SeaBell` })
      ).toBeVisible()

      // Check UI-17 desktop and mobile layout + a11y (dismiss toasts first so fade opacity does not trip axe contrast).
      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
        await assertNoHorizontalOverflow(page)
        await assertAccessible(page)
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      // 5. Navigate via StudioNav to UI-27 Translation Feedback Queue.
      await page.getByRole("link", { name: "Báo lỗi dịch" }).click()
      await page.waitForURL(
        (url) =>
          url.pathname === `/studio/truyen/${featuredNovel.id}/bao-loi-dich`
      )

      const feedbackCard = page
        .locator("article", { hasText: `Chương ${chapterNumber}:` })
        .filter({ hasText: `[${prefix}-EDIT]` })
        .first()
      await expect(feedbackCard).toBeVisible()
      await expect(
        feedbackCard.getByRole("link", { name: "Mở tại trang đọc" })
      ).toHaveAttribute(
        "href",
        `/truyen/${featuredNovel.slug}/chuong-${chapterNumber}?p=1`
      )

      // Verify 422 CONTENT_BLOCKED preserves text & renders reason via route mock,
      // then submit real manual paragraph edit (204) and resolve feedback (204).
      await feedbackCard
        .getByRole("button", { name: "Sửa tay đoạn dịch" })
        .click()
      const editParagraphDialog = page.getByRole("dialog", {
        name: "Sửa tay đoạn dịch",
      })
      await expect(editParagraphDialog).toBeVisible()

      await page.route("**/api/v1/translations/*/paragraphs/*", async (route) => {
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
            requestId: "req-422-p307",
          }),
        })
      })

      const paragraphTextarea = editParagraphDialog.getByLabel(
        /Nội dung đoạn dịch/
      )
      await paragraphTextarea.fill("Đoạn chứa p303blocked cần chặn.")
      await editParagraphDialog
        .getByRole("button", { name: "Lưu đoạn dịch" })
        .click()
      await expect(
        editParagraphDialog.getByText(/Chứa từ ngữ bị cấm trong kiểm thử/)
      ).toBeVisible()
      await expect(paragraphTextarea).toHaveValue(
        "Đoạn chứa p303blocked cần chặn."
      )

      await page.unroute("**/api/v1/translations/*/paragraphs/*")
      const editedText = `Luồng sáng lướt qua mặt biển đêm [${prefix}].`
      await paragraphTextarea.fill(editedText)
      await editParagraphDialog
        .getByRole("button", { name: "Lưu đoạn dịch" })
        .click()
      await expect(editParagraphDialog).toBeHidden()
      await expect(
        page.getByText("Đã cập nhật nội dung đoạn 2.").first()
      ).toBeVisible()

      // Manual edit auto-resolves open feedback on that paragraph; close a second feedback explicitly.
      const closeCard = page
        .locator("article", { hasText: `Chương ${chapterNumber}:` })
        .filter({ hasText: `[${prefix}-CLOSE]` })
        .first()
      await expect(closeCard).toBeVisible()
      await closeCard.getByRole("button", { name: "Đóng báo lỗi" }).click()
      await expect(
        page.getByText("Đã đóng báo lỗi đoạn 3.").first()
      ).toBeVisible()

      await page.getByRole("button", { name: "Đã xử lý" }).click()
      const resolvedEditedCard = page
        .locator("article", { hasText: `Chương ${chapterNumber}:` })
        .filter({ hasText: `[${prefix}-EDIT]` })
        .first()
      await expect(resolvedEditedCard).toBeVisible()
      await expect(resolvedEditedCard.getByText(editedText)).toBeVisible()
      await expect(resolvedEditedCard.getByText("Đã xử lý")).toBeVisible()

      const resolvedClosedCard = page
        .locator("article", { hasText: `Chương ${chapterNumber}:` })
        .filter({ hasText: `[${prefix}-CLOSE]` })
        .first()
      await expect(resolvedClosedCard).toBeVisible()
      await expect(resolvedClosedCard.getByText("Đã xử lý")).toBeVisible()

      await dismissToasts(page)
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
        await assertNoHorizontalOverflow(page)
        await assertAccessible(page)
      }

      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await memberReq.dispose().catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: authorAuth.origin } })
        .catch(() => {})
    }
  })
})
