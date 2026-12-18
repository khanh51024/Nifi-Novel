import { expect, type Page, test } from "@playwright/test"

import { DEFAULT_VOICE_SETTINGS } from "../../src/lib/contracts/library"
import { VOICE_SETTINGS_STORAGE_KEY } from "../../src/features/tts/voice-settings-store"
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

interface MockVoiceSpec {
  voiceURI: string
  name: string
  lang: string
  localService: boolean
  default?: boolean
}

const DEFAULT_MOCK_VOICES: MockVoiceSpec[] = [
  {
    voiceURI: "mock-vi-local",
    name: "An (Tiếng Việt)",
    lang: "vi-VN",
    localService: true,
    default: true,
  },
  {
    voiceURI: "mock-vi-local-alt",
    name: "Linh (Tiếng Việt)",
    lang: "vi-VN",
    localService: true,
  },
  {
    voiceURI: "mock-vi-online",
    name: "Cloud Voice VI",
    lang: "vi-VN",
    localService: false,
  },
  {
    voiceURI: "mock-en-local",
    name: "Alex (English)",
    lang: "en-US",
    localService: true,
  },
  {
    voiceURI: "mock-zh-local",
    name: "Mei (中文)",
    lang: "zh-CN",
    localService: true,
  },
]

function ttsMemberEmail(projectName: string) {
  return `e2e-tts-${projectName}@example.test`
}

async function installSpeechMock(
  page: Page,
  options?: {
    voices?: MockVoiceSpec[]
    utteranceDurationMs?: number
    blockAutoNext?: boolean
  }
) {
  const voices = options?.voices ?? DEFAULT_MOCK_VOICES
  const durationMs = options?.utteranceDurationMs ?? 4000
  const blockAutoNext = options?.blockAutoNext ?? false

  await page.addInitScript(
    ({ initialVoices, defaultDurationMs, shouldBlockAutoNext }) => {
      type Listener = (event?: unknown) => void
      interface SpokenRecord {
        text: string
        voiceURI: string | null
        lang: string
        rate: number
        pitch: number
        volume: number
      }

      const listeners = new Map<string, Set<Listener>>()
      const spoken: SpokenRecord[] = []
      let currentUtterance: MockUtterance | null = null
      let timers: number[] = []
      let cancelCount = 0
      let pauseCallCount = 0
      let resumeCallCount = 0
      let speaking = false
      let blockNextSpeak = false

      const clearTimers = () => {
        for (const id of timers) {
          window.clearTimeout(id)
        }
        timers = []
      }

      class MockUtterance {
        text: string
        lang = ""
        voice: MockVoiceSpec | null = null
        rate = 1
        pitch = 1
        volume = 1
        onstart: ((event: unknown) => void) | null = null
        onend: ((event: unknown) => void) | null = null
        onerror: ((event: { error: string }) => void) | null = null
        onboundary: ((event: { name: string; charIndex: number; charLength: number }) => void) | null =
          null
        onpause: ((event: unknown) => void) | null = null
        onresume: ((event: unknown) => void) | null = null

        constructor(text = "") {
          this.text = text
        }
      }

      const finishUtterance = (target: MockUtterance | null) => {
        if (!target || currentUtterance !== target) return
        clearTimers()
        speaking = false
        currentUtterance = null
        target.onend?.({})
      }

      const mockSynth = {
        get speaking() {
          return speaking
        },
        get pending() {
          return false
        },
        get paused() {
          return false
        },
        onvoiceschanged: null as Listener | null,
        getVoices() {
          return initialVoices
        },
        addEventListener(type: string, fn: Listener) {
          let set = listeners.get(type)
          if (!set) {
            set = new Set()
            listeners.set(type, set)
          }
          set.add(fn)
        },
        removeEventListener(type: string, fn: Listener) {
          listeners.get(type)?.delete(fn)
        },
        speak(utterance: MockUtterance) {
          clearTimers()
          currentUtterance = utterance
          speaking = true
          spoken.push({
            text: utterance.text,
            voiceURI: utterance.voice?.voiceURI ?? null,
            lang: utterance.lang,
            rate: utterance.rate,
            pitch: utterance.pitch,
            volume: utterance.volume,
          })

          if (blockNextSpeak) {
            blockNextSpeak = false
            return
          }

          const firstWordLen = Math.max(
            1,
            utterance.text.split(/\s+/)[0]?.length ?? 1
          )
          timers.push(
            window.setTimeout(() => {
              if (currentUtterance !== utterance) return
              utterance.onstart?.({})
            }, 15)
          )
          timers.push(
            window.setTimeout(() => {
              if (currentUtterance !== utterance) return
              utterance.onboundary?.({
                name: "word",
                charIndex: 0,
                charLength: firstWordLen,
              })
            }, 35)
          )
          timers.push(
            window.setTimeout(() => {
              finishUtterance(utterance)
            }, defaultDurationMs)
          )
        },
        cancel() {
          cancelCount += 1
          clearTimers()
          const cancelled = currentUtterance
          currentUtterance = null
          speaking = false
          if (cancelled) {
            cancelled.onerror?.({ error: "interrupted" })
          }
        },
        pause() {
          pauseCallCount += 1
        },
        resume() {
          resumeCallCount += 1
        },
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
      ;(
        window as unknown as {
          __ttsMock: {
            spoken: SpokenRecord[]
            getStats: () => {
              cancelCount: number
              pauseCallCount: number
              resumeCallCount: number
              speaking: boolean
            }
            finishCurrent: () => boolean
            armAutoNextBlock: () => void
          }
        }
      ).__ttsMock = {
        spoken,
        getStats: () => ({
          cancelCount,
          pauseCallCount,
          resumeCallCount,
          speaking,
        }),
        finishCurrent: () => {
          if (!currentUtterance) return false
          finishUtterance(currentUtterance)
          return true
        },
        armAutoNextBlock: () => {
          if (shouldBlockAutoNext) {
            blockNextSpeak = true
          }
        },
      }
    },
    {
      initialVoices: voices,
      defaultDurationMs: durationMs,
      shouldBlockAutoNext: blockAutoNext,
    }
  )
}

test.describe("TTS Web Speech Player & Voice Settings (P3-05)", () => {
  test("highlights active sentence/word, restarts sentence after pause, jumps on paragraph tap, persists guest speed/voice, and passes a11y", async ({
    page,
  }) => {
    await installSpeechMock(page, { utteranceDurationMs: 6000 })
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    const reader = await waitForHydratedReader(page)
    const listenButton = reader.getByRole("button", {
      name: "Nghe đọc",
      exact: true,
    })
    await expect(listenButton).toBeVisible()

    // Click Nghe → dynamic import loads player & starts speaking sentence 0.
    await listenButton.click()
    const player = page.getByRole("region", { name: "Trình phát giọng đọc" })
    await expect(player).toBeVisible()
    await expect(player.getByText("Đang đọc", { exact: true })).toBeVisible()

    const firstParagraph = reader.locator(
      '[data-paragraph-index="0"][data-reader-part="translation"]'
    )
    await expect(firstParagraph).toHaveAttribute("data-tts-active", "true")

    // Verify CSS Custom Highlight API captured sentence & word ranges on start/boundary.
    const supportsHighlights = await page.evaluate(
      () =>
        typeof CSS !== "undefined" &&
        "highlights" in CSS &&
        typeof Highlight !== "undefined"
    )
    if (supportsHighlights) {
      await expect
        .poll(() =>
          page.evaluate(() => {
            const sentenceHighlight = CSS.highlights.get("tts-sentence")
            const wordHighlight = CSS.highlights.get("tts-word")
            const firstRange = sentenceHighlight
              ? ([...sentenceHighlight.values()][0] as Range | undefined)
              : undefined
            return {
              sentenceText: firstRange?.toString() ?? null,
              wordSize: wordHighlight?.size ?? 0,
            }
          })
        )
        .toEqual({
          sentenceText: featuredNovel.firstChapter.translatedParagraph0,
          wordSize: 1,
        })
    }

    // Pause: stores sentence cursor and cancels without calling native speechSynthesis.pause().
    await player.getByRole("button", { name: "Tạm dừng", exact: true }).click()
    await expect(player.getByText("Đã tạm dừng", { exact: true })).toBeVisible()
    const statsAfterPause = await page.evaluate(() =>
      (
        window as unknown as {
          __ttsMock: {
            spoken: Array<{ text: string }>
            getStats: () => {
              cancelCount: number
              pauseCallCount: number
              resumeCallCount: number
            }
          }
        }
      ).__ttsMock.getStats()
    )
    expect(statsAfterPause.cancelCount).toBeGreaterThan(0)
    expect(statsAfterPause.pauseCallCount).toBe(0)
    expect(statsAfterPause.resumeCallCount).toBe(0)

    // Resume: restarts from the beginning of the saved sentence (NOT native resume()).
    await player.getByRole("button", { name: "Phát", exact: true }).click()
    await expect(player.getByText("Đang đọc", { exact: true })).toBeVisible()
    const spokenHistory = await page.evaluate(
      () =>
        (
          window as unknown as {
            __ttsMock: { spoken: Array<{ text: string; rate: number }> }
          }
        ).__ttsMock.spoken
    )
    expect(spokenHistory.length).toBeGreaterThanOrEqual(2)
    expect(spokenHistory.at(-1)?.text).toBe(spokenHistory[0]?.text)

    // Space key toggles Pause/Play only while player is open and focus is not on interactive controls.
    await firstParagraph.click({ position: { x: 4, y: 4 } })
    // Tapping paragraph 0 while playing restarts from paragraph 0; now blur any button & press Space.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
    await page.keyboard.press("Space")
    await expect(player.getByText("Đã tạm dừng", { exact: true })).toBeVisible()
    await page.keyboard.press("Space")
    await expect(player.getByText("Đang đọc", { exact: true })).toBeVisible()

    // Tap paragraph 1 while listening → jumps to paragraph 1.
    const secondParagraph = reader.locator(
      '[data-paragraph-index="1"][data-reader-part="translation"]'
    )
    await secondParagraph.click()
    await expect(secondParagraph).toHaveAttribute("data-tts-active", "true")
    await expect(firstParagraph).not.toHaveAttribute("data-tts-active", "true")

    // Open expanded Sheet, choose alternate Vietnamese voice & speed 1.5×.
    await player
      .getByRole("button", { name: /Tùy chỉnh giọng đọc/ })
      .click()
    const sheet = page.getByRole("dialog", { name: "Trình phát giọng đọc" })
    await waitForOverlaysSettled(page, sheet)

    const voiceCombobox = sheet.getByRole("combobox", { name: /Giọng đọc/ })
    await voiceCombobox.click()
    const voiceListbox = page.getByRole("listbox")
    await expect(voiceListbox).toBeVisible()
    await page.getByRole("option", { name: /Linh \(Tiếng Việt\)/ }).click()
    await expect(voiceListbox).toBeHidden()
    await expect(voiceCombobox).toContainText("Linh (Tiếng Việt)")
    await expect(voiceCombobox).toBeFocused()

    const rateSlider = sheet.getByRole("slider", { name: /Tốc độ đọc/ })
    await expect(rateSlider).toHaveAttribute("aria-valuenow", "1")
    await rateSlider.focus()
    await expect(rateSlider).toBeFocused()
    for (const expectedRate of ["1.1", "1.2", "1.3", "1.4", "1.5"]) {
      await rateSlider.press("ArrowRight")
      await expect(rateSlider).toHaveAttribute("aria-valuenow", expectedRate)
    }
    await expect(sheet.getByText(/Tốc độ đọc \(1,5×\)/)).toBeVisible()

    // Verify accessibility & no overflow at 1280px with Sheet open, then close Sheet.
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await waitForOverlaysSettled(page)

    // Verify guest localStorage persistence across reload.
    await expect
      .poll(async () =>
        page.evaluate(
          (key) => window.localStorage.getItem(key),
          VOICE_SETTINGS_STORAGE_KEY
        )
      )
      .toContain("mock-vi-local-alt")

    await page.reload()
    const reloadedReader = await waitForHydratedReader(page)
    await reloadedReader
      .getByRole("button", { name: "Nghe đọc", exact: true })
      .click()
    const reloadedPlayer = page.getByRole("region", {
      name: "Trình phát giọng đọc",
    })
    await expect(reloadedPlayer).toBeVisible()
    await expect(
      reloadedPlayer.getByRole("button", {
        name: /Tùy chỉnh giọng đọc/,
      })
    ).toContainText("1,5×")

    // Check 375px mobile viewport with floating player open.
    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // Closing player returns focus to the Nghe button and clears highlights.
    await reloadedPlayer
      .getByRole("button", { name: "Đóng trình phát", exact: true })
      .click()
    await expect(reloadedPlayer).toBeHidden()
    await expect(
      reloadedReader.getByRole("button", { name: "Nghe đọc", exact: true })
    ).toBeFocused()
    await expect(
      reloadedReader.locator('[data-tts-active="true"]')
    ).toHaveCount(0)

    runtime.assertClean()
  })

  test("shows OS installation guide when no voices exist and auto-advances chapter only when translation exists", async ({
    page,
  }) => {
    const { featuredNovel } = CATALOG_E2E_DATA

    // 1. No voices installed on device → display OS installation guide.
    await installSpeechMock(page, { voices: [] })
    const runtimeEmpty = await trackRuntimeErrors(page)
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    const emptyReader = await waitForHydratedReader(page)
    await emptyReader
      .getByRole("button", { name: "Nghe đọc", exact: true })
      .click()
    const emptyPlayer = page.getByRole("region", {
      name: "Trình phát giọng đọc",
    })
    await expect(
      emptyPlayer.getByText("Thiết bị chưa có giọng đọc Tiếng Việt")
    ).toBeVisible()
    await expect(emptyPlayer.getByText(/Windows: Cài đặt/)).toBeVisible()
    await expect(emptyPlayer.getByText(/macOS: Cài đặt hệ thống/)).toBeVisible()
    runtimeEmpty.assertClean()

    // 2. Auto-next chapter: chuong-1 → chuong-2 (has translation) auto-starts; chuong-2 → chuong-3 (untranslated) prompts.
    const context = page.context()
    const page2 = await context.newPage()
    await installSpeechMock(page2, { utteranceDurationMs: 5000 })
    const runtimeAuto = await trackRuntimeErrors(page2)

    await page2.setViewportSize({ width: 1280, height: 720 })
    await page2.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    const reader1 = await waitForHydratedReader(page2)
    await reader1.getByRole("button", { name: "Nghe đọc", exact: true }).click()
    const player1 = page2.getByRole("region", { name: "Trình phát giọng đọc" })
    await expect(player1).toBeVisible()

    // Turn on autoNextChapter in expanded Sheet.
    await player1
      .getByRole("button", { name: /Tùy chỉnh giọng đọc/ })
      .click()
    const sheet = page2.getByRole("dialog", { name: "Trình phát giọng đọc" })
    await sheet
      .getByRole("switch", { name: "Tự chuyển sang chương tiếp theo" })
      .click()
    await page2.keyboard.press("Escape")

    // Complete all 3 sentences of chuong-1 → auto-navigates to chuong-2 and starts speaking.
    for (let i = 0; i < 3; i += 1) {
      await expect
        .poll(() =>
          page2.evaluate(() =>
            (
              window as unknown as {
                __ttsMock: { finishCurrent: () => boolean }
              }
            ).__ttsMock.finishCurrent()
          )
        )
        .toBe(true)
    }

    await page2.waitForURL(
      (url) =>
        url.pathname ===
        `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`,
      { timeout: 10_000 }
    )

    const player2 = page2.getByRole("region", { name: "Trình phát giọng đọc" })
    await expect(player2).toBeVisible()
    await expect(player2.getByText("Đang đọc", { exact: true })).toBeVisible()

    // Complete all 3 sentences of chuong-2 → chuong-3 has NO translation → stops and prompts without translating.
    for (let i = 0; i < 3; i += 1) {
      await expect
        .poll(() =>
          page2.evaluate(() =>
            (
              window as unknown as {
                __ttsMock: { finishCurrent: () => boolean }
              }
            ).__ttsMock.finishCurrent()
          )
        )
        .toBe(true)
    }

    await expect(
      player2
        .getByRole("status")
        .getByText(/Chương tiếp theo chưa có bản dịch tiếng Việt/)
    ).toBeVisible()
    await expect(
      player2.getByRole("link", { name: "Mở chương tiếp theo" })
    ).toHaveAttribute(
      "href",
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.thirdChapter.number}`
    )
    expect(new URL(page2.url()).pathname).toBe(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.secondChapter.number}`
    )

    await page2.close()
    runtimeAuto.assertClean()
  })

  test("persists member voice settings on /me/cai-dat/giong-doc and supports test voice preview", async ({
    page,
  }, testInfo) => {
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const credentials = {
      headers: { Origin: origin },
      data: {
        email: ttsMemberEmail(testInfo.project.name),
        password: SEED_LOCAL_PASSWORD,
      },
    }

    let signInResponse = await page.request.post("/api/v1/auth/sign-in", credentials)
    if (signInResponse.status() === 401) {
      expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
        new URL(origin).hostname
      )
      const signUpResponse = await page.request.post(
        "/api/v1/auth/sign-up",
        credentials
      )
      expect(signUpResponse.ok()).toBe(true)
      signInResponse = await page.request.post("/api/v1/auth/sign-in", credentials)
    }
    test.skip(
      !signInResponse.ok(),
      "Local Supabase auth is not running for authenticated /me/cai-dat/giong-doc test"
    )

    await installSpeechMock(page, { utteranceDurationMs: 2500 })
    const runtime = await trackRuntimeErrors(page)

    try {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.goto("/me/cai-dat/giong-doc")

      await expect(
        page.getByRole("heading", { level: 1, name: "Cài đặt giọng đọc" })
      ).toBeVisible()

      const settingsNav = page.getByRole("navigation", {
        name: "Nhóm cài đặt tài khoản",
      })
      await expect(
        settingsNav.getByRole("link", { name: "Giọng đọc" })
      ).toHaveAttribute("aria-current", "page")

      const waitForVoiceSave = () =>
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/me/settings" &&
            response.request().method() === "PUT",
          { timeout: 10_000 }
        )

      // Turn off offlineOnly to reveal privacy notice, pick Vietnamese voice, and test preview.
      const [saveRes] = await Promise.all([
        waitForVoiceSave(),
        (async () => {
          await page
            .getByRole("switch", { name: "Chỉ dùng giọng ngoại tuyến" })
            .click()
          await page.getByRole("combobox", { name: /Giọng đọc \(Tiếng Việt\)/ }).click()
          await page.getByRole("option", { name: /Linh \(Tiếng Việt\)/ }).click()
        })(),
      ])
      expect(saveRes.ok()).toBe(true)

      await expect(page.getByText("Lưu ý quyền riêng tư")).toBeVisible()
      await expect(
        page.getByText("Đã lưu cài đặt giọng đọc.", { exact: true }).first()
      ).toBeVisible()
      await dismissToasts(page)

      // Test voice preview button speaks Vietnamese test sample.
      await page.getByRole("button", { name: "Nghe thử" }).first().click()
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __ttsMock: { spoken: Array<{ text: string; voiceURI: string | null }> }
                }
              ).__ttsMock.spoken.at(-1)?.voiceURI ?? null
          )
        )
        .toBe("mock-vi-local-alt")

      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      // Check 375px mobile layout & reload persistence from server.
      await page.setViewportSize({ width: 375, height: 812 })
      await page.reload()
      await expect(
        page.getByRole("switch", { name: "Chỉ dùng giọng ngoại tuyến" })
      ).not.toBeChecked()
      await expect(
        page.getByRole("combobox", { name: /Giọng đọc \(Tiếng Việt\)/ })
      ).toContainText("Linh (Tiếng Việt)")
      await assertNoHorizontalOverflow(page)
      await assertAccessible(page)

      runtime.assertClean()
    } finally {
      await page.goto("about:blank").catch(() => {})
      await page.request
        .put("/api/v1/me/settings", {
          headers: { Origin: origin },
          data: { voice: DEFAULT_VOICE_SETTINGS },
        })
        .catch(() => {})
      await page.request
        .post("/api/v1/auth/sign-out", { headers: { Origin: origin } })
        .catch(() => {})
    }
  })
})
