import zlib from "node:zlib"
import { expect, test, type Browser, type Page } from "@playwright/test"

import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { waitForHydratedReader } from "./helpers/reading-flow"

const RUNS_PER_ROUTE = 3
const JS_BUDGET_BYTES = 320_000 // Đồng bộ với scripts/perf/js-budget.mjs.
const LCP_BUDGET_MS = 2_500
const CLS_BUDGET = 0.1
const INP_BUDGET_MS = 200

// CDP Fast 4G profile + configurable CPU slowdown (default 4x; supports PERF_CPU_RATE=12).
const parsedCpuRate = Number(process.env.PERF_CPU_RATE ?? "4")
const CDP_CPU_RATE =
  Number.isFinite(parsedCpuRate) && parsedCpuRate >= 1 ? parsedCpuRate : 4
const CDP_NETWORK_FAST_4G = {
  offline: false,
  latency: 40,
  downloadThroughput: Math.floor((4 * 1024 * 1024) / 8),
  uploadThroughput: Math.floor((3 * 1024 * 1024) / 8),
}

interface LayoutShiftSourceInfo {
  node: string
  previousRect: { x: number; y: number; width: number; height: number }
  currentRect: { x: number; y: number; width: number; height: number }
}

interface LayoutShiftEntryInfo {
  startTime: number
  value: number
  sources: LayoutShiftSourceInfo[]
}

interface LabSample {
  ttfbMs: number
  lcpMs: number
  cls: number
  clsEntries: LayoutShiftEntryInfo[]
  firstLoadJsGzipBytes: number
  firstLoadJsCount: number
  inpApproxMs: number | null
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2
}

async function installWebVitalsObservers(page: Page) {
  await page.addInitScript(() => {
    interface ShiftRect {
      x: number
      y: number
      width: number
      height: number
    }

    interface ShiftSource {
      node: string
      previousRect: ShiftRect
      currentRect: ShiftRect
    }

    interface ShiftRecord {
      startTime: number
      value: number
      sources: ShiftSource[]
    }

    interface PerfBag {
      lcpMs: number
      cls: number
      clsEntries: ShiftRecord[]
      eventDurations: number[]
    }

    const bag: PerfBag = {
      lcpMs: 0,
      cls: 0,
      clsEntries: [],
      eventDurations: [],
    }

    ;(window as unknown as { __perfBag?: PerfBag }).__perfBag = bag

    function describeNode(node: Node | null): string {
      if (!node) return "(detached)"
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return node.nodeName.toLowerCase()
      }
      const el = node as HTMLElement
      const tag = el.tagName.toLowerCase()
      const id = el.id ? `#${el.id}` : ""
      const testId = el.getAttribute("data-testid")
        ? `[data-testid="${el.getAttribute("data-testid")}"]`
        : ""
      const role = el.getAttribute("role")
        ? `[role="${el.getAttribute("role")}"]`
        : ""
      const classes =
        typeof el.className === "string" && el.className.trim().length > 0
          ? `.${el.className.trim().split(/\s+/).slice(0, 3).join(".")}`
          : ""
      return `${tag}${id}${testId}${role}${classes}`
    }

    function pickRect(rect?: DOMRectReadOnly): ShiftRect {
      if (!rect) return { x: 0, y: 0, width: 0, height: 0 }
      return {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      }
    }

    try {
      const lcpObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.startTime > bag.lcpMs) {
            bag.lcpMs = entry.startTime
          }
        }
      })
      lcpObserver.observe({ type: "largest-contentful-paint", buffered: true })
    } catch {
      // Ignore unsupported observer type.
    }

    try {
      let sessionValue = 0
      let sessionEntries: Array<{ startTime: number; value: number }> = []
      const clsObserver = new PerformanceObserver((list) => {
        for (const rawEntry of list.getEntries()) {
          const entry = rawEntry as PerformanceEntry & {
            value?: number
            hadRecentInput?: boolean
            sources?: Array<{
              node?: Node | null
              previousRect?: DOMRectReadOnly
              currentRect?: DOMRectReadOnly
            }>
          }
          if (entry.hadRecentInput || typeof entry.value !== "number") continue

          const sources: ShiftSource[] = (entry.sources ?? []).map((src) => ({
            node: describeNode(src.node ?? null),
            previousRect: pickRect(src.previousRect),
            currentRect: pickRect(src.currentRect),
          }))
          bag.clsEntries.push({
            startTime: Math.round(entry.startTime),
            value: Number(entry.value.toFixed(4)),
            sources,
          })

          const first = sessionEntries[0]
          const last = sessionEntries[sessionEntries.length - 1]
          if (
            sessionValue > 0 &&
            first &&
            last &&
            entry.startTime - last.startTime < 1000 &&
            entry.startTime - first.startTime < 5000
          ) {
            sessionValue += entry.value
            sessionEntries.push({ startTime: entry.startTime, value: entry.value })
          } else {
            sessionValue = entry.value
            sessionEntries = [{ startTime: entry.startTime, value: entry.value }]
          }

          if (sessionValue > bag.cls) {
            bag.cls = sessionValue
          }
        }
      })
      clsObserver.observe({ type: "layout-shift", buffered: true })
    } catch {
      // Ignore unsupported observer type.
    }

    try {
      const eventObserver = new PerformanceObserver((list) => {
        for (const rawEntry of list.getEntries()) {
          const entry = rawEntry as PerformanceEntry & {
            interactionId?: number
          }
          const isInteraction =
            (typeof entry.interactionId === "number" && entry.interactionId > 0) ||
            entry.name === "click" ||
            entry.name === "pointerup" ||
            entry.name === "keydown"
          if (isInteraction && entry.duration > 0) {
            bag.eventDurations.push(entry.duration)
          }
        }
      })
      eventObserver.observe({
        type: "event",
        buffered: true,
        durationThreshold: 16,
      } as PerformanceObserverInit)
    } catch {
      // Ignore unsupported observer type.
    }
  })
}

async function measureSingleRun(options: {
  browser: Browser
  baseURL: string
  projectUse: Parameters<Browser["newContext"]>[0]
  routePath: string
  mode: "home" | "novel" | "reader"
}): Promise<LabSample> {
  const context = await options.browser.newContext({
    ...options.projectUse,
    baseURL: options.baseURL,
  })
  const page = await context.newPage()

  try {
    await installWebVitalsObservers(page)

    const cdp = await context.newCDPSession(page)
    await cdp.send("Network.enable")
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true })
    await cdp.send("Network.emulateNetworkConditions", CDP_NETWORK_FAST_4G)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CDP_CPU_RATE })

    let trackingFirstLoad = true
    const seenJsUrls = new Set<string>()
    const jsBytePromises: Array<Promise<number>> = []

    page.on("response", (response) => {
      if (!trackingFirstLoad) return
      if (response.status() !== 200) return
      const url = response.url()
      if (!/\.m?js(?:[?#]|$)/i.test(url)) return
      if (seenJsUrls.has(url)) return
      seenJsUrls.add(url)
      jsBytePromises.push(
        response
          .body()
          .then((buf) => zlib.gzipSync(buf).byteLength)
          .catch(() => 0)
      )
    })

    await page.goto(options.routePath, { waitUntil: "load" })

    if (options.mode === "reader") {
      await waitForHydratedReader(page)
    } else {
      await expect(page.locator("h1").first()).toBeVisible()
    }

    // Allow initial paint/LCP/CLS observers to flush before stopping first-load JS accounting.
    await page.waitForTimeout(400)
    trackingFirstLoad = false

    const jsSizes = await Promise.all(jsBytePromises)
    const firstLoadJsGzipBytes = jsSizes.reduce((sum, n) => sum + n, 0)

    const initialMetrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined
      const ttfbMs = nav ? Math.max(0, nav.responseStart - nav.requestStart) : 0
      const bag = (
        window as unknown as {
          __perfBag?: {
            lcpMs: number
            cls: number
            clsEntries: LayoutShiftEntryInfo[]
            eventDurations: number[]
          }
        }
      ).__perfBag
      return {
        ttfbMs,
        lcpMs: bag?.lcpMs ?? 0,
        cls: bag?.cls ?? 0,
        clsEntries: bag?.clsEntries ?? [],
      }
    })

    let inpApproxMs: number | null = null

    if (options.mode === "reader") {
      // Clear any pre-interaction event timings, then trigger display settings & TTS interactions.
      await page.evaluate(() => {
        const bag = (
          window as unknown as {
            __perfBag?: { eventDurations: number[] }
          }
        ).__perfBag
        if (bag) bag.eventDurations.length = 0
      })

      const readerRoot = page.locator('[data-reader-root="true"]:visible')
      const settingsBtn = readerRoot.getByRole("button", {
        name: "Tùy chỉnh hiển thị",
      })
      await settingsBtn.click()
      const settingsDialog = page.getByRole("dialog", {
        name: "Tùy chỉnh hiển thị",
      })
      await expect(settingsDialog).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(settingsDialog).toBeHidden()

      const ttsBtn = readerRoot.getByRole("button", { name: "Nghe truyện" })
      if ((await ttsBtn.count()) > 0 && (await ttsBtn.isVisible())) {
        await ttsBtn.click()
        const ttsRegion = page.getByRole("region", { name: /Trình phát/ })
        await expect(ttsRegion).toBeVisible({ timeout: 5_000 })
        const closeTtsBtn = ttsRegion.getByRole("button", {
          name: /Đóng trình phát/,
        })
        if ((await closeTtsBtn.count()) > 0) {
          await closeTtsBtn.click()
        }
      }

      await page.waitForTimeout(200)
      inpApproxMs = await page.evaluate(() => {
        const bag = (
          window as unknown as {
            __perfBag?: { eventDurations: number[] }
          }
        ).__perfBag
        const durations = bag?.eventDurations ?? []
        if (durations.length === 0) return 0
        return Math.max(...durations)
      })
    }

    return {
      ttfbMs: initialMetrics.ttfbMs,
      lcpMs: initialMetrics.lcpMs,
      cls: initialMetrics.cls,
      clsEntries: initialMetrics.clsEntries,
      firstLoadJsGzipBytes,
      firstLoadJsCount: seenJsUrls.size,
      inpApproxMs,
    }
  } finally {
    await context.close()
  }
}

test.describe("Performance & Core Web Vitals lab @perf", () => {
  test.beforeEach(({ browserName }, testInfo) => {
    test.skip(
      process.env.PERF !== "1",
      "Lab @perf suite is opt-in (set PERF=1) to keep normal E2E deterministic."
    )
    test.skip(
      browserName !== "chromium" ||
        (testInfo.project.name !== "chromium" &&
          testInfo.project.name !== "mobile"),
      "CDP throttling runs only on chromium and mobile projects."
    )
  })

  test("measures home (/), novel (/truyen/[slug]), and reader (/truyen/[slug]/[chapter]) medians", async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.setTimeout(180_000)

    const resolvedBaseURL = baseURL ?? "http://localhost:3200"
    const { featuredNovel } = CATALOG_E2E_DATA
    const projectUse = testInfo.project.use

    const targets: ReadonlyArray<{
      label: string
      routePath: string
      mode: "home" | "novel" | "reader"
    }> = [
      { label: "/", routePath: "/", mode: "home" },
      {
        label: "/truyen/[slug]",
        routePath: `/truyen/${featuredNovel.slug}`,
        mode: "novel",
      },
      {
        label: "/truyen/[slug]/[chapter]",
        routePath: `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`,
        mode: "reader",
      },
    ]

    const summaries: Array<{
      label: string
      ttfbMs: number
      lcpMs: number
      cls: number
      jsGzipBytes: number
      jsCount: number
      inpApproxMs: number | null
    }> = []

    for (const target of targets) {
      const samples: LabSample[] = []
      for (let i = 0; i < RUNS_PER_ROUTE; i += 1) {
        const sample = await measureSingleRun({
          browser,
          baseURL: resolvedBaseURL,
          projectUse,
          routePath: target.routePath,
          mode: target.mode,
        })
        if (sample.cls > CLS_BUDGET) {
          console.log(
            `[perf:${testInfo.project.name}:cls-sources] ${target.label} run #${i + 1} (cpu=${CDP_CPU_RATE}x) CLS=${sample.cls.toFixed(4)}:\n${JSON.stringify(sample.clsEntries, null, 2)}`
          )
        }
        samples.push(sample)
      }

      const inpSamples = samples
        .map((s) => s.inpApproxMs)
        .filter((v): v is number => v !== null)

      const summary = {
        label: target.label,
        ttfbMs: Math.round(median(samples.map((s) => s.ttfbMs))),
        lcpMs: Math.round(median(samples.map((s) => s.lcpMs))),
        cls: Number(median(samples.map((s) => s.cls)).toFixed(4)),
        maxCls: Number(Math.max(...samples.map((s) => s.cls)).toFixed(4)),
        jsGzipBytes: Math.round(
          median(samples.map((s) => s.firstLoadJsGzipBytes))
        ),
        jsCount: Math.round(median(samples.map((s) => s.firstLoadJsCount))),
        inpApproxMs:
          inpSamples.length > 0 ? Math.round(median(inpSamples)) : null,
      }
      summaries.push(summary)

      console.log(
        `[perf:${testInfo.project.name}:cpu${CDP_CPU_RATE}x] ${summary.label} | TTFB=${summary.ttfbMs}ms | LCP=${summary.lcpMs}ms | CLS=${summary.cls} (max=${summary.maxCls}) | INP~=${summary.inpApproxMs === null ? "n/a" : `${summary.inpApproxMs}ms`} | JS=${(summary.jsGzipBytes / 1000).toFixed(2)}KB gzip (${summary.jsGzipBytes} B, ${summary.jsCount} files)`
      )
    }

    for (const summary of summaries) {
      expect(
        summary.cls,
        `${summary.label} CLS should be < ${CLS_BUDGET}`
      ).toBeLessThan(CLS_BUDGET)
      expect(
        summary.lcpMs,
        `${summary.label} LCP should be < ${LCP_BUDGET_MS}ms`
      ).toBeLessThan(LCP_BUDGET_MS)
    }

    const readerSummary = summaries.find(
      (s) => s.label === "/truyen/[slug]/[chapter]"
    )
    expect(readerSummary).toBeDefined()
    if (readerSummary) {
      if (readerSummary.inpApproxMs !== null) {
        expect(
          readerSummary.inpApproxMs,
          `Reader approximate INP should be < ${INP_BUDGET_MS}ms`
        ).toBeLessThan(INP_BUDGET_MS)
      }
      expect(
        readerSummary.jsGzipBytes,
        `Reader first-load JS gzip must be <= ${JS_BUDGET_BYTES} bytes`
      ).toBeLessThanOrEqual(JS_BUDGET_BYTES)
    }
  })

  // Local seed has no chapter > 30,000 characters (longest is p110-station/chuong-2 at ~237 chars).
  // Kept explicitly skipped without modifying supabase/seed.sql; see docs/perf/P6-03.md.
  test.skip("long chapter (> 30,000 characters) — not present in local seed", async () => {
    // Documented as unmeasured in docs/perf/P6-03.md; content-visibility: auto verified in reader.css.
  })
})
