import { expect, type Page, test } from "@playwright/test"

import { chapterPayloadSchema } from "../../src/lib/contracts/catalog"
import { chapterFixtures } from "../../src/lib/contracts/fixtures/catalog"
import { createMockTranslationStream } from "../../src/lib/contracts/fixtures/translation"
import {
  type TranslationEvent,
  translationEventSchema,
} from "../../src/lib/contracts/translation"
import { uuidSchema } from "../../src/lib/schemas/common"
import { encodeNdjson } from "../../src/lib/utils/ndjson"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  resolveBaseOrigin,
  visibleReader,
  waitForHydratedReader,
} from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
  waitForOverlaysSettled,
} from "./helpers/runtime"

function translateMemberEmail(projectName: string) {
  return `e2e-translate-${projectName}@example.test`
}

function encodeEvents(events: readonly TranslationEvent[]): string {
  const decoder = new TextDecoder()
  return events.map((event) => decoder.decode(encodeNdjson(event))).join("")
}

function parseNdjsonText(body: string): TranslationEvent[] {
  return body
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => translationEventSchema.parse(JSON.parse(line)))
}

async function signInTranslateMember(page: Page, baseURL: string | undefined, projectName: string) {
  const { origin } = resolveBaseOrigin(baseURL)
  const credentials = {
    headers: { Origin: origin },
    data: {
      email: translateMemberEmail(projectName),
      password: SEED_LOCAL_PASSWORD,
    },
  }
  let res = await page.request.post("/api/v1/auth/sign-in", credentials)
  if (res.status() === 401) {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(origin).hostname)
    const signUpRes = await page.request.post("/api/v1/auth/sign-up", credentials)
    expect(signUpRes.ok()).toBe(true)
    res = await page.request.post("/api/v1/auth/sign-in", credentials)
  }
  return { ok: res.ok(), origin }
}

async function installMockSpeech(page: Page) {
  await page.addInitScript(() => {
    const voices = [
      {
        voiceURI: "mock-vi-local",
        name: "An (Tiếng Việt)",
        lang: "vi-VN",
        localService: true,
        default: true,
      },
      {
        voiceURI: "mock-en-local",
        name: "Alex (English)",
        lang: "en-US",
        localService: true,
        default: false,
      },
    ]
    const spoken: Array<{ text: string; lang: string }> = []
    let currentUtterance: {
      text: string
      lang: string
      onstart: ((e: unknown) => void) | null
      onend: ((e: unknown) => void) | null
      onerror: ((e: { error: string }) => void) | null
    } | null = null
    let timerId: number | null = null

    class MockUtterance {
      text: string
      lang = ""
      voice: unknown = null
      rate = 1
      pitch = 1
      volume = 1
      onstart: ((e: unknown) => void) | null = null
      onend: ((e: unknown) => void) | null = null
      onerror: ((e: { error: string }) => void) | null = null
      onboundary: ((e: unknown) => void) | null = null
      constructor(text = "") {
        this.text = text
      }
    }

    const mockSynth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
      getVoices: () => voices,
      addEventListener: () => {},
      removeEventListener: () => {},
      speak: (u: MockUtterance) => {
        if (timerId !== null) window.clearTimeout(timerId)
        currentUtterance = u
        mockSynth.speaking = true
        spoken.push({ text: u.text, lang: u.lang })
        window.setTimeout(() => {
          if (currentUtterance === u) u.onstart?.({})
        }, 15)
        timerId = window.setTimeout(() => {
          if (currentUtterance === u) {
            mockSynth.speaking = false
            currentUtterance = null
            u.onend?.({})
          }
        }, 6000)
      },
      cancel: () => {
        if (timerId !== null) window.clearTimeout(timerId)
        const prev = currentUtterance
        currentUtterance = null
        mockSynth.speaking = false
        prev?.onerror?.({ error: "interrupted" })
      },
      pause: () => {},
      resume: () => {},
    }

    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: MockUtterance,
    })
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: mockSynth,
    })
    ;(window as unknown as { __ttsTranslateSpoken: typeof spoken }).__ttsTranslateSpoken =
      spoken
  })
}

test.describe("In-reader AI translation & paragraph feedback (P3-04 Stage 1 mock)", () => {
  test("guest sees sign-in invite without calling API, vi source hides translation UI, and bilingual keeps paragraph alignment", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel, vietnameseNovel } = CATALOG_E2E_DATA

    let translateCalled = false
    await page.route("**/api/v1/chapters/*/translations", async (route) => {
      translateCalled = true
      await route.abort()
    })

    // 1. Guest on untranslated EN chapter sees "Đăng nhập để dịch" (no API call).
    await page.setViewportSize({ width: 1280, height: 720 })
    const ch3Path = `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.thirdChapter.number}`
    await page.goto(ch3Path)

    const reader3 = visibleReader(page)
    await expect(
      reader3.getByText("Chưa có bản dịch tiếng Việt", { exact: true })
    ).toBeVisible()
    await expect(
      reader3.getByRole("link", { name: "Đăng nhập để dịch" })
    ).toHaveAttribute("href", `/dang-nhap?next=${encodeURIComponent(ch3Path)}`)
    expect(translateCalled).toBe(false)

    // 2. Vietnamese source novel hides translation actions/badges completely.
    await page.goto(
      `/truyen/${vietnameseNovel.slug}/chuong-${vietnameseNovel.firstChapter.number}`
    )
    const readerVi = visibleReader(page)
    await expect(readerVi.getByText("Bản dịch AI", { exact: true })).toBeHidden()
    await expect(
      readerVi.getByText("Chưa có bản dịch tiếng Việt", { exact: true })
    ).toBeHidden()

    // 3. Translated chapter in bilingual mode aligns original & translated paragraphs by index.
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    const reader1 = visibleReader(page)
    await reader1.getByRole("button", { name: "Tùy chỉnh hiển thị" }).click()
    await page.getByRole("dialog").getByText("Song ngữ").click()
    await page.keyboard.press("Escape")

    const group0 = reader1.locator(".reader-paragraph-group").nth(0)
    await expect(group0.locator('[data-reader-part="original"]')).toHaveAttribute(
      "data-paragraph-index",
      "0"
    )
    await expect(group0.locator('[data-reader-part="original"]')).toHaveAttribute(
      "lang",
      "en"
    )
    await expect(
      group0.locator('[data-reader-part="translation"]')
    ).toHaveAttribute("data-paragraph-index", "0")
    await expect(
      group0.locator('[data-reader-part="translation"]')
    ).toHaveAttribute("lang", "vi")

    // 4. Seeded chuong-2 has edited source content -> "Bản dịch của phiên bản cũ" overrides stale badge.
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`
    )
    const reader2 = visibleReader(page)
    await expect(
      reader2.getByText("Bản dịch của phiên bản cũ", { exact: true })
    ).toBeVisible()
    await expect(
      reader2.getByText("Có thể cập nhật thuật ngữ", { exact: true })
    ).toBeHidden()

    runtime.assertClean()
  })

  test("streams progressive paragraphs with rAF stability, handles replace & cached, feeds TTS, prefetches 80%, and passes 375px/1280px a11y", async ({
    page,
  }, testInfo) => {
    const auth = await signInTranslateMember(
      page,
      testInfo.project.use.baseURL,
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    await installMockSpeech(page)
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    let mode: "stream" | "cached" = "stream"
    const postedBodies: unknown[] = []

    await page.route("**/api/v1/me/progress/*", async (route) => {
      await route.fulfill({ status: 204, body: "" })
    })

    await page.route(
      `**/api/v1/chapters/${featuredNovel.thirdChapter.id}/translations`,
      async (route) => {
        postedBodies.push(route.request().postDataJSON())
        if (mode === "cached") {
          const cachedBody = encodeEvents([
            {
              type: "meta",
              translationId: featuredNovel.thirdChapter.id,
              status: "cached",
              totalParagraphs: 3,
              nextIndex: 3,
              stale: false,
              title: "Ghi chép ngày 3 (đã lưu)",
              paragraphs: {
                "0": "Người giữ đèn ghi lại thời tiết ngày thứ 3.",
                "1": "Luồng sáng quét qua mặt nước.",
                "2": "Một con thuyền đáp lại bằng tiếng chuông.",
              },
            },
            { type: "done", translationId: featuredNovel.thirdChapter.id },
          ])
          await route.fulfill({
            status: 200,
            contentType: "application/x-ndjson",
            body: cachedBody,
          })
          return
        }

        const mockChapter = {
          ...chapterFixtures[0],
          novel: { ...chapterFixtures[0].novel, id: featuredNovel.id },
          chapter: {
            ...chapterFixtures[0].chapter,
            id: featuredNovel.thirdChapter.id,
            number: 3,
            title: featuredNovel.thirdChapter.title,
            paragraphs: [
              featuredNovel.thirdChapter.originalParagraph0,
              featuredNovel.thirdChapter.originalParagraph1,
              "A boat answered with a bell.",
            ],
          },
          translation: null,
        }
        const stream = createMockTranslationStream(mockChapter, { delayMs: 80 })
        const reader = stream.getReader()
        const chunks: Uint8Array[] = []
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value) chunks.push(value)
        }
        // Fulfill with NDJSON stream lines including a replace event on paragraph 1.
        const eventsText = encodeEvents([
          {
            type: "meta",
            translationId: featuredNovel.thirdChapter.id,
            status: "started",
            totalParagraphs: 3,
            nextIndex: 0,
            stale: false,
          },
          { type: "title", text: "Ghi chép ngày 3" },
          {
            type: "paragraph",
            index: 0,
            text: "[VI] Người giữ đèn ghi thời tiết ngày 3.",
          },
          {
            type: "paragraph",
            index: 1,
            text: "[VI] Tia sáng lướt qua mặt biển.",
          },
          {
            type: "replace",
            index: 1,
            text: "[VI] Luồng sáng quét qua mặt nước.",
          },
          {
            type: "paragraph",
            index: 2,
            text: "[VI] Một con thuyền đáp chuông.",
          },
          { type: "done", translationId: featuredNovel.thirdChapter.id },
        ])
        expect(chunks.length).toBeGreaterThan(0)
        await route.fulfill({
          status: 200,
          contentType: "application/x-ndjson",
          body: eventsText,
        })
      }
    )

    try {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.thirdChapter.number}`
      )

      const reader = await waitForHydratedReader(page)
      const translateBtn = reader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(translateBtn).toBeVisible()

      // Measure inline nav offset in the document (not the viewport) to detect egregious layout
      // jumps: TTS may scroll the spoken paragraph into view, which is not a layout shift.
      const inlineNav = reader.getByRole("navigation", {
        name: "Thanh chuyển chương và công cụ",
      })
      const navDocumentTop = () =>
        inlineNav.evaluate(
          (element) => element.getBoundingClientRect().top + window.scrollY
        )
      const navBefore = await navDocumentTop()

      // Open TTS first so we verify streamed appendParagraph/replaceParagraph syncs into TTS.
      await reader.getByRole("button", { name: "Nghe đọc", exact: true }).click()
      await expect(
        page.getByRole("region", { name: "Trình phát giọng đọc" })
      ).toBeVisible()

      // Trigger streaming translation via keyboard Enter on the Translate button.
      await translateBtn.focus()
      await page.keyboard.press("Enter")

      await expect(reader.getByText("Bản dịch AI", { exact: true })).toBeVisible()
      await expect(
        reader.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText("[VI] Người giữ đèn ghi thời tiết ngày 3.")
      await expect(
        reader.locator('[data-paragraph-index="1"][data-reader-part="translation"]')
      ).toContainText("[VI] Luồng sáng quét qua mặt nước.")
      await expect(
        reader.locator('[data-paragraph-index="2"][data-reader-part="translation"]')
      ).toContainText("[VI] Một con thuyền đáp chuông.")
      await expect(
        reader.getByRole("heading", { level: 1 })
      ).toContainText("Ghi chép ngày 3")

      const navAfter = await navDocumentTop()
      expect(Math.abs(navAfter - navBefore)).toBeLessThan(90)

      // Verify TTS switched to Vietnamese paragraphs and received streamed sentences.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __ttsTranslateSpoken: Array<{ text: string; lang: string }>
                }
              ).__ttsTranslateSpoken.some(
                (entry) =>
                  entry.lang.toLowerCase().startsWith("vi") &&
                  entry.text.includes("[VI]")
              )
          )
        )
        .toBe(true)

      await page
        .getByRole("region", { name: "Trình phát giọng đọc" })
        .getByRole("button", { name: "Đóng trình phát", exact: true })
        .click()

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // Scroll to bottom (>= 80%) to exercise the non-TTS 80% prefetch without errors.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))

      // Reload and re-trigger with cached response.
      mode = "cached"
      await page.reload()
      const reloadedReader = await waitForHydratedReader(page)
      const reloadedTranslateBtn = reloadedReader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(reloadedTranslateBtn).toBeVisible()
      await reloadedTranslateBtn.click()
      await expect(
        reloadedReader.locator(
          '[data-paragraph-index="0"][data-reader-part="translation"]'
        )
      ).toContainText("Người giữ đèn ghi lại thời tiết ngày thứ 3.")

      // Check 375px mobile viewport.
      await page.setViewportSize({ width: 375, height: 812 })
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      expect(postedBodies[0]).toEqual({ translationId: null, force: false })
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })

  test("handles partial continuation, busy GET polling, AI_UNAVAILABLE resume, QUOTA_EXCEEDED, and retranslate (403 aal2 + force:true)", async ({
    page,
  }, testInfo) => {
    const auth = await signInTranslateMember(
      page,
      testInfo.project.use.baseURL,
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const runtime = await trackRuntimeErrors(page, {
      allowStatuses: [403, 429],
    })
    const { featuredNovel } = CATALOG_E2E_DATA
    const ch3Id = featuredNovel.thirdChapter.id
    const txId = "55555555-5555-4555-8555-555555555555"

    type Scenario = "partial" | "busy" | "error_resume" | "quota"
    let scenario: Scenario = "partial"
    let postCallCount = 0
    let getPollCount = 0
    let busyPollDeferred: { promise: Promise<void>; resolve: () => void } = {
      promise: Promise.resolve(),
      resolve: () => {},
    }

    await page.route("**/api/v1/me/progress/*", async (route) => {
      await route.fulfill({ status: 204, body: "" })
    })

    await page.route(`**/api/v1/chapters/${ch3Id}/translations`, async (route) => {
      postCallCount += 1
      const body = route.request().postDataJSON() as {
        translationId: string | null
        force: boolean
      }

      if (scenario === "partial") {
        if (postCallCount === 1) {
          expect(body).toEqual({ translationId: null, force: false })
          await route.fulfill({
            status: 200,
            contentType: "application/x-ndjson",
            body: encodeEvents([
              {
                type: "meta",
                translationId: txId,
                status: "started",
                totalParagraphs: 3,
                nextIndex: 0,
                stale: false,
              },
              { type: "paragraph", index: 0, text: "[VI] Phần 1 đoạn 0." },
              { type: "partial", translationId: txId, nextIndex: 1 },
            ]),
          })
          return
        }
        expect(body).toEqual({ translationId: txId, force: false })
        await route.fulfill({
          status: 200,
          contentType: "application/x-ndjson",
          body: encodeEvents([
            {
              type: "meta",
              translationId: txId,
              status: "resumed",
              totalParagraphs: 3,
              nextIndex: 1,
              stale: false,
            },
            { type: "paragraph", index: 1, text: "[VI] Phần 2 đoạn 1." },
            { type: "paragraph", index: 2, text: "[VI] Phần 2 đoạn 2." },
            { type: "done", translationId: txId },
          ]),
        })
        return
      }

      if (scenario === "busy") {
        await route.fulfill({
          status: 202,
          contentType: "application/x-ndjson",
          body: encodeEvents([
            {
              type: "meta",
              translationId: txId,
              status: "busy",
              totalParagraphs: 3,
              nextIndex: 1,
              stale: false,
              retryAfter: 1,
              paragraphs: { "0": "[VI] Đoạn đang có sẵn khi busy." },
            },
          ]),
        })
        return
      }

      if (scenario === "error_resume") {
        if (postCallCount === 1) {
          await route.fulfill({
            status: 200,
            contentType: "application/x-ndjson",
            body: encodeEvents([
              {
                type: "meta",
                translationId: txId,
                status: "started",
                totalParagraphs: 3,
                nextIndex: 0,
                stale: false,
              },
              { type: "paragraph", index: 0, text: "[VI] Đoạn 0 giữ lại khi lỗi." },
              { type: "error", code: "AI_UNAVAILABLE", retryable: true },
            ]),
          })
          return
        }
        expect(body).toEqual({ translationId: txId, force: false })
        await route.fulfill({
          status: 200,
          contentType: "application/x-ndjson",
          body: encodeEvents([
            {
              type: "meta",
              translationId: txId,
              status: "resumed",
              totalParagraphs: 3,
              nextIndex: 1,
              stale: false,
            },
            { type: "paragraph", index: 1, text: "[VI] Đoạn 1 sau dịch tiếp." },
            { type: "paragraph", index: 2, text: "[VI] Đoạn 2 sau dịch tiếp." },
            { type: "done", translationId: txId },
          ]),
        })
        return
      }

      await route.fulfill({
        status: 429,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "/errors/quota-exceeded",
          title: "Bạn đã dùng hết hạn mức hôm nay.",
          status: 429,
          code: "QUOTA_EXCEEDED",
          detail: "Bạn đã dùng hết hạn mức hôm nay.",
          requestId: "req-quota-test",
        }),
      })
    })

    await page.route(`**/api/v1/translations/${txId}`, async (route) => {
      getPollCount += 1
      // Hold busy poll until the test observes "Đang có người dịch chương này" so 1s polling cannot race past it.
      await busyPollDeferred.promise
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: txId,
          title: "Ghi chép ngày 3",
          paragraphs: {
            "0": "[VI] Đoạn đang có sẵn khi busy.",
            "1": "[VI] Đoạn 1 từ poll.",
            "2": "[VI] Đoạn 2 từ poll.",
          },
          status: "done",
          totalParagraphs: 3,
          isStale: true,
          isSourceOutdated: false,
          leaseActive: false,
          retryAfter: null,
        }),
      })
    })

    try {
      await page.setViewportSize({ width: 1280, height: 720 })
      const ch3Url = `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.thirdChapter.number}`

      // 1. Partial → automatic continuation without prompting user.
      scenario = "partial"
      postCallCount = 0
      await page.goto(ch3Url)
      const reader = await waitForHydratedReader(page)
      const startPartialBtn = reader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(startPartialBtn).toBeVisible()
      await startPartialBtn.click()
      await expect(
        reader.locator('[data-paragraph-index="2"][data-reader-part="translation"]')
      ).toContainText("[VI] Phần 2 đoạn 2.")
      await expect.poll(() => postCallCount).toBe(2)

      // 2. Busy → displays partial + "Đang có người dịch chương này" → polls GET and finishes.
      scenario = "busy"
      postCallCount = 0
      getPollCount = 0
      let resolveBusyPoll!: () => void
      const busyPollPromise = new Promise<void>((resolve) => {
        resolveBusyPoll = resolve
      })
      busyPollDeferred = {
        promise: busyPollPromise,
        resolve: resolveBusyPoll,
      }
      await page.reload()
      const busyReader = await waitForHydratedReader(page)
      const startBusyBtn = busyReader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(startBusyBtn).toBeVisible()
      await startBusyBtn.click()
      await expect(
        busyReader.getByText("Đang có người dịch chương này", {
          exact: true,
        })
      ).toBeVisible()
      busyPollDeferred.resolve()
      await expect(
        busyReader.locator(
          '[data-paragraph-index="2"][data-reader-part="translation"]'
        )
      ).toContainText("[VI] Đoạn 2 từ poll.")
      await expect.poll(() => getPollCount).toBeGreaterThanOrEqual(1)
      await expect(
        busyReader.getByText("Có thể cập nhật thuật ngữ", {
          exact: true,
        })
      ).toBeVisible()
      await expect(
        busyReader.getByText("Bản dịch của phiên bản cũ", {
          exact: true,
        })
      ).toBeHidden()

      // 3. Error (AI_UNAVAILABLE) keeps partial paragraphs + shows "Chưa dịch xong" + "Dịch tiếp".
      scenario = "error_resume"
      postCallCount = 0
      await page.reload()
      const errorReader = await waitForHydratedReader(page)
      const startErrorBtn = errorReader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(startErrorBtn).toBeVisible()
      await startErrorBtn.click()
      await expect(
        errorReader.getByText("Chưa dịch xong", { exact: true })
      ).toBeVisible()
      await expect(
        errorReader.locator(
          '[data-paragraph-index="0"][data-reader-part="translation"]'
        )
      ).toContainText("[VI] Đoạn 0 giữ lại khi lỗi.")
      await errorReader.getByRole("button", { name: "Dịch tiếp" }).click()
      await expect(
        errorReader.locator(
          '[data-paragraph-index="2"][data-reader-part="translation"]'
        )
      ).toContainText("[VI] Đoạn 2 sau dịch tiếp.")
      await expect.poll(() => postCallCount).toBe(2)

      // 4. QUOTA_EXCEEDED shows 00:00 giờ Việt Nam message.
      scenario = "quota"
      await page.reload()
      const quotaReader = await waitForHydratedReader(page)
      const startQuotaBtn = quotaReader.getByRole("button", {
        name: "Dịch sang tiếng Việt",
      })
      await expect(startQuotaBtn).toBeVisible()
      await startQuotaBtn.click()
      await expect(
        quotaReader.getByText(/00:00 giờ Việt Nam/).first()
      ).toBeVisible()

      // 5. Moderator without aal2 sees "Dịch lại", gets 403 -> §12.1 message while keeping old translation;
      // then confirmed force:true succeeds and replaces translation upon done.
      await page.goto("about:blank")
      await page.request.post("/api/v1/auth/sign-out", {
        headers: { Origin: auth.origin },
      })
      const modSignIn = await page.request.post("/api/v1/auth/sign-in", {
        headers: { Origin: auth.origin },
        data: {
          email: "seed-moderator@example.test",
          password: SEED_LOCAL_PASSWORD,
        },
      })
      expect(modSignIn.ok()).toBe(true)

      let allowRetranslate = false
      await page.route(
        `**/api/v1/chapters/${featuredNovel.firstChapter.id}/translations`,
        async (route) => {
          const reqBody = route.request().postDataJSON() as {
            translationId: string | null
            force: boolean
          }
          expect(reqBody).toEqual({ translationId: null, force: true })
          if (!allowRetranslate) {
            await route.fulfill({
              status: 403,
              contentType: "application/problem+json",
              body: JSON.stringify({
                type: "/errors/mfa-required",
                title: "Bạn cần xác thực hai lớp để thực hiện thao tác này.",
                status: 403,
                code: "FORBIDDEN",
                detail: "Bạn cần xác thực hai lớp để thực hiện thao tác này.",
                requestId: "req-mfa-test",
              }),
            })
            return
          }
          await route.fulfill({
            status: 200,
            contentType: "application/x-ndjson",
            body: encodeEvents([
              {
                type: "meta",
                translationId: featuredNovel.firstChapter.id,
                status: "started",
                totalParagraphs: 3,
                nextIndex: 0,
                stale: false,
              },
              {
                type: "paragraph",
                index: 0,
                text: "[VI-MỚI] Người giữ đèn ghi lại thời tiết ngày 1.",
              },
              {
                type: "paragraph",
                index: 1,
                text: "[VI-MỚI] Luồng sáng quét qua mặt nước.",
              },
              {
                type: "paragraph",
                index: 2,
                text: "[VI-MỚI] Một con thuyền đáp lại bằng tiếng chuông.",
              },
              { type: "done", translationId: featuredNovel.firstChapter.id },
            ]),
          })
        }
      )

      await page.goto(
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
      )
      const modReader = await waitForHydratedReader(page)
      const retranslateBtn = modReader.getByRole("button", { name: "Dịch lại" })
      await expect(retranslateBtn).toBeVisible()

      const confirmRetranslateDialog = page.getByRole("alertdialog", {
        name: "Dịch lại chương này?",
      })
      await retranslateBtn.click()
      await waitForOverlaysSettled(page, confirmRetranslateDialog)
      await confirmRetranslateDialog
        .getByRole("button", { name: "Xác nhận dịch lại" })
        .click()
      await expect(confirmRetranslateDialog).toBeHidden()
      await waitForOverlaysSettled(page)
      await expect(
        modReader.getByText(/Bạn không có quyền thực hiện thao tác này/).first()
      ).toBeVisible()
      await expect(
        modReader.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)

      allowRetranslate = true
      await retranslateBtn.click()
      await waitForOverlaysSettled(page, confirmRetranslateDialog)
      await confirmRetranslateDialog
        .getByRole("button", { name: "Xác nhận dịch lại" })
        .click()
      await expect(confirmRetranslateDialog).toBeHidden()
      await expect(
        modReader.locator('[data-paragraph-index="0"][data-reader-part="translation"]')
      ).toContainText("[VI-MỚI] Người giữ đèn ghi lại thời tiết ngày 1.")

      runtime.assertClean()
    } finally {
      busyPollDeferred.resolve()
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })

  test("reports paragraph translation feedback (UI-27) for members, handles 429 rate limit, and invites guests", async ({
    page,
  }, testInfo) => {
    const runtime = await trackRuntimeErrors(page, { allowStatuses: [429] })
    const { featuredNovel } = CATALOG_E2E_DATA
    const ch1Url = `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`

    // 1. Guest clicking feedback button sees sign-in invitation.
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(ch1Url)
    await visibleReader(page)
      .getByRole("button", { name: "Báo lỗi đoạn dịch" })
      .first()
      .click()
    const guestDialog = page.getByRole("dialog", {
      name: "Đăng nhập để báo lỗi đoạn dịch",
    })
    await expect(guestDialog).toBeVisible()
    await expect(
      guestDialog.getByRole("link", { name: "Đăng nhập để tiếp tục" })
    ).toHaveAttribute("href", `/dang-nhap?next=${encodeURIComponent(ch1Url)}`)
    await page.keyboard.press("Escape")
    await expect(guestDialog).toBeHidden()

    // 2. Member submits feedback on selected paragraph 1, then sees 429 rate-limit message.
    const auth = await signInTranslateMember(
      page,
      testInfo.project.use.baseURL,
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const capturedFeedback: Array<{ paragraphIndex: number; message: string }> = []
    const capturedKeys: Array<string | undefined> = []
    let failWith429 = false
    await page.route("**/api/v1/translations/*/feedback", async (route) => {
      const headers = await route.request().allHeaders()
      capturedKeys.push(headers["idempotency-key"])
      if (failWith429) {
        await route.fulfill({
          status: 429,
          contentType: "application/problem+json",
          headers: { "Retry-After": "45" },
          body: JSON.stringify({
            type: "/errors/rate-limited",
            title: "Bạn thao tác hơi nhanh.",
            status: 429,
            code: "RATE_LIMITED",
            detail: "Bạn thao tác hơi nhanh.",
            requestId: "req-fb-429",
          }),
        })
        return
      }
      const payload = route.request().postDataJSON() as {
        paragraphIndex: number
        message: string
      }
      capturedFeedback.push(payload)
      await route.fulfill({ status: 201, contentType: "application/json", body: "{}" })
    })

    try {
      await page.reload()
      const reader = await waitForHydratedReader(page)

      // Tap paragraph 1 to select it, then click header feedback button.
      await reader
        .locator('[data-paragraph-index="1"][data-reader-part="translation"]')
        .click()
      await reader
        .getByRole("article", { name: "Nội dung chương" })
        .getByRole("button", { name: "Báo lỗi đoạn dịch" })
        .click()

      const dialog = page.getByRole("dialog", { name: "Báo lỗi đoạn dịch" })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByText("Đoạn số 2")).toBeVisible()
      await expect(dialog.getByText(featuredNovel.firstChapter.translatedParagraph1)).toBeVisible()

      // Empty validation error.
      await dialog.getByRole("button", { name: "Gửi báo lỗi" }).click()
      await expect(
        dialog.getByText("Vui lòng nhập nội dung góp ý trước khi gửi.")
      ).toBeVisible()

      // Fill past 80% threshold to verify FormField live remaining counter, then submit valid feedback.
      const longSample = "Cụm từ dịch chưa sát nghĩa, cần đối chiếu bảng thuật ngữ. ".repeat(8).trim()
      const longLen = [...longSample].length
      await dialog.getByLabel(/Nội dung góp ý/).fill(longSample)
      await expect(
        dialog.getByText(`Còn ${500 - longLen}/500 ký tự`)
      ).toBeVisible()
      await dialog
        .getByLabel(/Nội dung góp ý/)
        .fill("Cụm từ dịch chưa sát nghĩa.")
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      await dialog.getByRole("button", { name: "Gửi báo lỗi" }).click()
      await expect(dialog).toBeHidden()
      expect(capturedFeedback).toEqual([
        { paragraphIndex: 1, message: "Cụm từ dịch chưa sát nghĩa." },
      ])
      expect(uuidSchema.safeParse(capturedKeys[0]).success).toBe(true)

      // Verify 429 RATE_LIMITED keeps dialog open, reuses Idempotency-Key across retry,
      // and renders §12.1 message at 375px.
      failWith429 = true
      await page.setViewportSize({ width: 375, height: 812 })
      const feedbackTrigger = reader
        .getByRole("article", { name: "Nội dung chương" })
        .getByRole("button", { name: "Báo lỗi đoạn dịch" })
      await feedbackTrigger.focus()
      await page.keyboard.press("Enter")
      await expect(dialog).toBeVisible()
      await dialog
        .getByLabel(/Nội dung góp ý/)
        .fill("Báo lỗi thử giới hạn tần suất.")
      await dialog.getByRole("button", { name: "Gửi báo lỗi" }).click()
      await expect(
        dialog.getByText(/Bạn thao tác hơi nhanh, vui lòng thử lại sau 45 giây/)
      ).toBeVisible()
      expect(uuidSchema.safeParse(capturedKeys[1]).success).toBe(true)
      expect(capturedKeys[1]).not.toBe(capturedKeys[0])

      // Retry within the same open dialog sends the exact same Idempotency-Key.
      await dialog.getByRole("button", { name: "Gửi báo lỗi" }).click()
      await expect
        .poll(() => capturedKeys.length)
        .toBe(3)
      expect(capturedKeys[2]).toBe(capturedKeys[1])
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await expect(feedbackTrigger).toBeFocused()
      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })
})

const STAGE2_CHAPTER_BY_PROJECT: Record<string, number> = {
  chromium: 11,
  firefox: 12,
  webkit: 13,
  mobile: 14,
}

test.describe("In-reader AI translation (P3-04 Stage 2 real backend)", () => {
  test("translates a seeded EN chapter via real API (AI_MOCK=1) and accepts cached rerun", async ({
    page,
  }, testInfo) => {
    const chapterNumber = STAGE2_CHAPTER_BY_PROJECT[testInfo.project.name]
    if (!chapterNumber) {
      throw new Error(`No Stage 2 chapter allocated for project ${testInfo.project.name}`)
    }

    const runtime = await trackRuntimeErrors(page)
    const auth = await signInTranslateMember(
      page,
      testInfo.project.use.baseURL,
      testInfo.project.name
    )
    test.skip(!auth.ok, "Local Supabase auth is not running")

    const { featuredNovel } = CATALOG_E2E_DATA
    const chapterUrl = `/truyen/${featuredNovel.slug}/chuong-${chapterNumber}`

    try {
      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 1280, height: 720 })
      }
      await page.goto(chapterUrl)

      const reader = visibleReader(page)
      const translateBtn = reader.getByRole("button", { name: "Dịch sang tiếng Việt" })
      const aiBadge = reader.getByText("Bản dịch AI", { exact: true })
      await expect(translateBtn.or(aiBadge)).toBeVisible()

      if (await translateBtn.isVisible()) {
        const postPromise = page.waitForResponse(
          (res) =>
            res.request().method() === "POST" &&
            /\/api\/v1\/chapters\/[^/]+\/translations$/.test(res.url())
        )
        await translateBtn.click()
        const postRes = await postPromise

        expect(postRes.status()).toBe(200)
        const postHeaders = await postRes.request().allHeaders()
        expect(postHeaders["origin"]).toBe(auth.origin)
        expect(postRes.request().postDataJSON()).toEqual({
          translationId: null,
          force: false,
        })
        await expect(
          reader.getByText("Đã hoàn thành bản dịch AI cho chương này.")
        ).toBeVisible()
      }

      await expect(aiBadge).toBeVisible()
      await expect(
        reader.locator('h1 [data-reader-part="translation"][lang="vi"]')
      ).toContainText("Đây là phần văn bản tiếng Việt dùng để kiểm thử.")
      const translatedParagraphs = reader.locator(
        '[data-paragraph-index][data-reader-part="translation"][lang="vi"]'
      )
      await expect(translatedParagraphs).toHaveCount(3)
      for (let i = 0; i < 3; i += 1) {
        await expect(translatedParagraphs.nth(i)).toContainText(
          "Đây là phần văn bản tiếng Việt dùng để kiểm thử."
        )
      }

      // Verify persisted canonical translation across full SSR reload.
      await page.reload()
      const reloadedReader = visibleReader(page)
      await expect(
        reloadedReader.getByText("Bản dịch AI", { exact: true })
      ).toBeVisible()
      await expect(
        reloadedReader.locator(
          '[data-paragraph-index][data-reader-part="translation"][lang="vi"]'
        )
      ).toHaveCount(3)

      // Verify repeat POST /api/v1/chapters/{id}/translations returns cached NDJSON + done.
      const chapterApiRes = await page.request.get(
        `/api/v1/novels/${featuredNovel.slug}/chapters/${chapterNumber}`
      )
      expect(chapterApiRes.ok()).toBe(true)
      const chapterPayload = chapterPayloadSchema.parse(
        await chapterApiRes.json()
      )
      expect(chapterPayload.translation).not.toBeNull()
      expect(chapterPayload.translation?.isSourceOutdated).toBe(false)

      const cachedPostRes = await page.request.post(
        `/api/v1/chapters/${chapterPayload.chapter.id}/translations`,
        {
          headers: { Origin: auth.origin },
          data: { translationId: null, force: false },
        }
      )
      expect(cachedPostRes.status()).toBe(200)
      const cachedEvents = parseNdjsonText(await cachedPostRes.text())
      expect(cachedEvents[0]?.type).toBe("meta")
      if (cachedEvents[0]?.type === "meta") {
        expect(cachedEvents[0].status).toBe("cached")
      }
      expect(cachedEvents.at(-1)?.type).toBe("done")

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      if (testInfo.project.name !== "mobile") {
        await page.setViewportSize({ width: 375, height: 812 })
        await expect(
          visibleReader(page).locator(
            '[data-paragraph-index][data-reader-part="translation"][lang="vi"]'
          )
        ).toHaveCount(3)
        await assertNoHorizontalOverflow(page)
        await assertAccessible(page)
        await page.setViewportSize({ width: 1280, height: 720 })
      }

      // Submit real paragraph feedback (UI-27) against P3-03 POST /api/v1/translations/{id}/feedback.
      const feedbackReader = visibleReader(page)
      await feedbackReader
        .locator('[data-paragraph-index="1"][data-reader-part="translation"]')
        .click()
      await feedbackReader
        .getByRole("article", { name: "Nội dung chương" })
        .getByRole("button", { name: "Báo lỗi đoạn dịch" })
        .click()

      const feedbackDialog = page.getByRole("dialog", {
        name: "Báo lỗi đoạn dịch",
      })
      await expect(feedbackDialog).toBeVisible()
      await expect(feedbackDialog.getByText("Đoạn số 2")).toBeVisible()
      await assertAccessible(page)
      await feedbackDialog
        .getByLabel(/Nội dung góp ý/)
        .fill("Bản dịch máy mẫu chưa tự nhiên ở đoạn 2.")

      const feedbackResponsePromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          /\/api\/v1\/translations\/[^/]+\/feedback$/.test(res.url())
      )
      await feedbackDialog.getByRole("button", { name: "Gửi báo lỗi" }).click()
      const feedbackRes = await feedbackResponsePromise

      expect(feedbackRes.status()).toBe(201)
      const feedbackHeaders = await feedbackRes.request().allHeaders()
      expect(
        uuidSchema.safeParse(feedbackHeaders["idempotency-key"]).success
      ).toBe(true)
      expect(feedbackRes.request().postDataJSON()).toEqual({
        paragraphIndex: 1,
        message: "Bản dịch máy mẫu chưa tự nhiên ở đoạn 2.",
      })

      await expect(feedbackDialog).toBeHidden()
      await expect(
        page.getByText("Đã gửi báo lỗi cho đoạn 2.").first()
      ).toBeVisible()
      await assertNoHorizontalOverflow(page)

      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: auth.origin } })
        .catch(() => {})
    }
  })
})
