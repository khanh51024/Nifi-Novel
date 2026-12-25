import { expect, test } from "@playwright/test"

import {
  OFFLINE_CHAPTERS_STORE,
  OFFLINE_DB_NAME,
  OFFLINE_VERIFY_INTERVAL_MS,
} from "../../src/features/offline/offline-db"
import { OFFLINE_PROGRESS_QUEUE_KEY } from "../../src/features/offline/progress-queue"
import { READER_SETTINGS_STORAGE_KEY } from "../../src/features/reader/reader-settings-store"
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data"
import { SEED_LOCAL_PASSWORD } from "./fixtures/seed-accounts"
import {
  resolveBaseOrigin,
  waitForHydratedReader,
} from "./helpers/reading-flow"
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  trackRuntimeErrors,
} from "./helpers/runtime"

test.use({ serviceWorkers: "allow" })

async function waitForServiceWorkerReady(page: import("@playwright/test").Page) {
  const registered = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return false
    const deadline = Date.now() + 10_000
    while (Date.now() < deadline) {
      const reg = await navigator.serviceWorker.getRegistration("/")
      if (reg?.active) {
        await navigator.serviceWorker.ready
        return true
      }
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    return false
  })
  return registered
}

test.describe("Offline reading & Service Worker (P7-04)", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Offline SW + context.setOffline tests run on Chromium."
  )

  test("saves chapter, reads offline after reload, redirects other routes to /ngoai-tuyen, and removes deleted chapters when online", async ({
    context,
    page,
  }) => {
    const { featuredNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )

    const reader = await waitForHydratedReader(page)

    // Configure reader theme + font size so we verify they are preserved offline.
    await reader.getByRole("button", { name: "Tùy chỉnh hiển thị" }).click()
    const settingsDialog = page.getByRole("dialog", {
      name: "Tùy chỉnh hiển thị",
    })
    await expect(settingsDialog).toBeVisible()
    await settingsDialog.getByRole("radio", { name: "Giấy cũ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()
    await settingsDialog.getByRole("button", { name: "Tăng cỡ chữ" }).click()
    await page.keyboard.press("Escape")
    await expect(settingsDialog).toBeHidden()

    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.localStorage.getItem(key),
          READER_SETTINGS_STORAGE_KEY
        )
      )
      .toContain('"theme":"sepia"')

    // Save chapter for offline reading.
    const saveButton = reader.getByRole("button", {
      name: "Lưu để đọc ngoại tuyến",
    })
    await expect(saveButton).toBeVisible()
    await saveButton.click()
    await expect(
      reader.getByRole("button", { name: "Gỡ bản lưu ngoại tuyến" })
    ).toBeVisible()

    // Ensure SW is active and has cached /ngoai-tuyen (production build via E2E_PROD=1).
    const swActive = await waitForServiceWorkerReady(page)
    if (!swActive) {
      test.skip(
        true,
        "Service Worker only registers in production build (run with E2E_PROD=1)."
      )
      return
    }

    // Visit /ngoai-tuyen once online to verify normal render + refresh shell cache cleanly.
    await page.goto("/ngoai-tuyen")
    await expect(
      page.getByRole("heading", { level: 1, name: "Đọc ngoại tuyến" })
    ).toBeVisible()
    await expect(
      page.getByText(featuredNovel.firstChapter.title)
    ).toBeVisible()
    await page.waitForLoadState("networkidle")

    // Second visit to /ngoai-tuyen on the same build must NOT re-download /_next/static/* assets.
    const staticNetworkFetchesOnSecondVisit: string[] = []
    const onContextRequest = (req: import("@playwright/test").Request) => {
      if (
        req.url().includes("/_next/static/") &&
        req.serviceWorker() !== null
      ) {
        staticNetworkFetchesOnSecondVisit.push(req.url())
      }
    }
    const onPageResponse = (res: import("@playwright/test").Response) => {
      if (res.url().includes("/_next/static/") && !res.fromServiceWorker()) {
        staticNetworkFetchesOnSecondVisit.push(res.url())
      }
    }
    context.on("request", onContextRequest)
    page.on("response", onPageResponse)
    try {
      await page.goto("/ngoai-tuyen")
      await expect(
        page.getByRole("heading", { level: 1, name: "Đọc ngoại tuyến" })
      ).toBeVisible()
      await page.waitForLoadState("networkidle")
      await page.waitForTimeout(400)
    } finally {
      context.off("request", onContextRequest)
      page.off("response", onPageResponse)
    }
    expect(staticNetworkFetchesOnSecondVisit).toEqual([])

    // Verify shell cache contains /ngoai-tuyen HTML and stays strictly under 2.5 MB uncompressed.
    const shellMetrics = await page.evaluate(async () => {
      const names = await caches.keys()
      const shellNames = names
        .filter((name) => name.startsWith("nifi-offline-shell-v1-"))
        .sort()
      const offlineUrl = new URL("/ngoai-tuyen", window.location.origin).href
      let latestComplete: string | null = null
      for (let i = shellNames.length - 1; i >= 0; i -= 1) {
        const hit = await caches.match(offlineUrl, { cacheName: shellNames[i] })
        if (hit) {
          latestComplete = shellNames[i]
          break
        }
      }
      if (!latestComplete) {
        return { hasHtml: false, totalBytes: 0, entryCount: 0 }
      }
      const cache = await caches.open(latestComplete)
      const keys = await cache.keys()
      let totalBytes = 0
      let hasHtml = false
      for (const req of keys) {
        const res = await cache.match(req)
        if (!res) continue
        const ct = res.headers.get("content-type") ?? ""
        if (req.url === offlineUrl && ct.toLowerCase().includes("text/html")) {
          hasHtml = true
        }
        const buf = await res.arrayBuffer()
        totalBytes += buf.byteLength
      }
      return { hasHtml, totalBytes, entryCount: keys.length }
    })

    expect(shellMetrics.hasHtml).toBe(true)
    expect(shellMetrics.totalBytes).toBeGreaterThan(0)
    expect(shellMetrics.totalBytes).toBeLessThan(2.5 * 1024 * 1024)

    // Inject a newer incomplete shell cache (missing /ngoai-tuyen HTML) before going offline:
    // SW must ignore it and still serve the latest complete shell cache offline.
    await page.evaluate(async () => {
      const incomplete = await caches.open(
        "nifi-offline-shell-v1-99999999999999-9999"
      )
      await incomplete.put(
        new URL("/_next/static/chunks/incomplete-dummy.js", window.location.origin)
          .href,
        new Response("/* partial shell cache */", {
          status: 200,
          headers: { "Content-Type": "application/javascript" },
        })
      )
    })

    // Go offline!
    await context.setOffline(true)
    try {
      // Offline banner with role="status" appears.
      await expect(
        page.getByRole("status").filter({ hasText: "Bạn đang ngoại tuyến" })
      ).toBeVisible()

      // Reload /ngoai-tuyen directly while offline and open saved chapter.
      await page.reload()
      await expect(
        page.getByRole("heading", { level: 1, name: "Đọc ngoại tuyến" })
      ).toBeVisible()
      await expect(
        page.getByRole("status").filter({ hasText: "Bạn đang ngoại tuyến" })
      ).toBeVisible()

      await page.getByRole("button", { name: "Đọc chương" }).first().click()
      const offlineReader = page.locator('[data-offline-reader="true"]')
      await expect(offlineReader).toBeVisible()
      await expect(offlineReader).toHaveAttribute("data-reader-theme", "sepia")
      await expect
        .poll(() =>
          offlineReader.evaluate((el) =>
            el.style.getPropertyValue("--reader-font-size")
          )
        )
        .toBe("1.25rem")
      await expect(
        offlineReader.locator(
          '[data-paragraph-index="0"][data-reader-part="translation"]'
        )
      ).toContainText(featuredNovel.firstChapter.translatedParagraph0)

      // Navigating to another route while offline redirects cleanly to /ngoai-tuyen.
      await page.goto("/xep-hang")
      await expect(page).toHaveURL(/\/ngoai-tuyen$/)
      await expect(
        page.getByRole("heading", { level: 1, name: "Đọc ngoại tuyến" })
      ).toBeVisible()
    } finally {
      await context.setOffline(false)
    }

    // Back online: chapters verified < 24h ago should NOT trigger API calls yet.
    let chapterVerifyCalls = 0
    await page.route(
      `**/api/v1/novels/${featuredNovel.slug}/chapters/${featuredNovel.firstChapter.number}`,
      async (route) => {
        chapterVerifyCalls += 1
        await route.fulfill({ status: 410 })
      }
    )

    const verifyButton = page.getByRole("button", {
      name: "Kiểm tra lại khi có mạng",
    })
    await expect(verifyButton).toBeEnabled()
    await verifyButton.click()
    await expect(
      page.getByText(featuredNovel.firstChapter.title)
    ).toBeVisible()
    expect(chapterVerifyCalls).toBe(0)

    // Age lastVerifiedAt past 24h in IndexedDB -> verification runs and deletes 410 chapter.
    await page.evaluate(
      async ({ dbName, storeName, ageMs }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = window.indexedDB.open(dbName)
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
        try {
          const tx = db.transaction(storeName, "readwrite")
          const store = tx.objectStore(storeName)
          const rows = await new Promise<Array<{ chapterId: string; lastVerifiedAt: number }>>(
            (resolve, reject) => {
              const req = store.getAll()
              req.onsuccess = () => resolve(req.result as Array<{ chapterId: string; lastVerifiedAt: number }>)
              req.onerror = () => reject(req.error)
            }
          )
          for (const row of rows) {
            row.lastVerifiedAt = Date.now() - ageMs
            store.put(row)
          }
          await new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
          })
        } finally {
          db.close()
        }
      },
      {
        dbName: OFFLINE_DB_NAME,
        storeName: OFFLINE_CHAPTERS_STORE,
        ageMs: OFFLINE_VERIFY_INTERVAL_MS + 60_000,
      }
    )

    await page.reload()
    await expect
      .poll(() => chapterVerifyCalls)
      .toBeGreaterThanOrEqual(1)
    await expect(
      page.getByText("Chưa có chương nào được lưu ngoại tuyến")
    ).toBeVisible()
  })

  test("queues member progress with clientTs on failure, flushes when online, drops 4xx, and clears on sign-out", async ({
    page,
  }, testInfo) => {
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const email = `e2e-offline-progress-${testInfo.project.name}@example.test`
    const credentials = {
      headers: { Origin: origin },
      data: { email, password: SEED_LOCAL_PASSWORD },
    }

    let signInResponse = await page.request.post(
      "/api/v1/auth/sign-in",
      credentials
    )
    if (signInResponse.status() === 401) {
      const signUpResponse = await page.request.post(
        "/api/v1/auth/sign-up",
        credentials
      )
      expect(signUpResponse.ok()).toBe(true)
      signInResponse = await page.request.post(
        "/api/v1/auth/sign-in",
        credentials
      )
    }
    expect(signInResponse.ok()).toBe(true)

    const { featuredNovel } = CATALOG_E2E_DATA
    const progressPath = `/api/v1/me/progress/${featuredNovel.id}`
    let mode: "fail503" | "ok204" = "fail503"
    const receivedOnOk: Array<{ clientTs?: string; chapterId?: string }> = []

    await page.route(`**${progressPath}`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue()
        return
      }
      if (mode === "fail503") {
        await route.fulfill({ status: 503 })
        return
      }
      const raw = route.request().postData() ?? "{}"
      receivedOnOk.push(
        JSON.parse(raw) as { clientTs?: string; chapterId?: string }
      )
      await route.fulfill({ status: 204 })
    })

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    await waitForHydratedReader(page)

    // Initial progress POST receives 503 -> item must be queued in localStorage with clientTs.
    let queuedClientTs = ""
    await expect
      .poll(async () => {
        const raw = await page.evaluate(
          (key) => window.localStorage.getItem(key),
          OFFLINE_PROGRESS_QUEUE_KEY
        )
        if (!raw) return ""
        const parsed = JSON.parse(raw) as {
          items?: Array<{ novelId: string; clientTs: string }>
        }
        const match = parsed.items?.find(
          (item) => item.novelId === featuredNovel.id
        )
        queuedClientTs = match?.clientTs ?? ""
        return queuedClientTs
      })
      .not.toBe("")

    // Also inject a bad novel entry that will return 400 to confirm 4xx is dropped without looping.
    const badNovelId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    let badCalls = 0
    await page.route(`**/api/v1/me/progress/${badNovelId}`, async (route) => {
      badCalls += 1
      await route.fulfill({ status: 400 })
    })
    await page.evaluate(
      ({ key, badId }) => {
        const raw = window.localStorage.getItem(key)
        if (!raw) return
        const env = JSON.parse(raw) as {
          version: 1
          userId: string
          items: Array<Record<string, unknown>>
        }
        env.items.push({
          novelId: badId,
          chapterId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          paragraphIndex: 0,
          percent: 0.1,
          clientTs: "2026-12-20T00:00:00.000Z",
        })
        window.localStorage.setItem(key, JSON.stringify(env))
      },
      { key: OFFLINE_PROGRESS_QUEUE_KEY, badId: badNovelId }
    )

    // Restore server to 204 and trigger browser online event -> queue flushes with exact clientTs.
    mode = "ok204"
    await page.evaluate(() => window.dispatchEvent(new Event("online")))

    await expect
      .poll(() => receivedOnOk.some((item) => item.clientTs === queuedClientTs))
      .toBe(true)

    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.localStorage.getItem(key),
          OFFLINE_PROGRESS_QUEUE_KEY
        )
      )
      .toBeNull()
    expect(badCalls).toBe(1)

    // Seed another queued item and verify sign-out wipes the queue immediately.
    await page.evaluate(
      ({ key, novelId, chapterId }) => {
        window.localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            userId: "any-user-id",
            items: [
              {
                novelId,
                chapterId,
                paragraphIndex: 1,
                percent: 0.5,
                clientTs: new Date().toISOString(),
              },
            ],
          })
        )
      },
      {
        key: OFFLINE_PROGRESS_QUEUE_KEY,
        novelId: featuredNovel.id,
        chapterId: featuredNovel.firstChapter.id,
      }
    )

    await page.getByRole("button", { name: "Menu tài khoản" }).click()
    await page.getByRole("menuitem", { name: "Đăng xuất" }).click()
    await page.waitForURL((url) => url.pathname === "/")

    const afterSignOut = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      OFFLINE_PROGRESS_QUEUE_KEY
    )
    expect(afterSignOut).toBeNull()
  })

  test("never caches /api, /me, /studio, /mod, /admin, or /dang-nhap in Cache Storage", async ({
    page,
  }, testInfo) => {
    await page.goto("/ngoai-tuyen")
    const swActive = await waitForServiceWorkerReady(page)
    if (!swActive) {
      test.skip(
        true,
        "Service Worker only registers in production build (run with E2E_PROD=1)."
      )
      return
    }

    await page.goto("/dang-nhap")
    await expect(
      page.getByRole("heading", { level: 1 })
    ).toBeVisible()

    // Sign in so /me/lich-su and /studio actually render authenticated documents.
    const { origin } = resolveBaseOrigin(testInfo.project.use.baseURL)
    const email = `e2e-offline-cache-${testInfo.project.name}@example.test`
    const credentials = {
      headers: { Origin: origin },
      data: { email, password: SEED_LOCAL_PASSWORD },
    }
    let signInResponse = await page.request.post(
      "/api/v1/auth/sign-in",
      credentials
    )
    if (signInResponse.status() === 401) {
      const signUpResponse = await page.request.post(
        "/api/v1/auth/sign-up",
        credentials
      )
      expect(signUpResponse.ok()).toBe(true)
      signInResponse = await page.request.post(
        "/api/v1/auth/sign-in",
        credentials
      )
    }
    expect(signInResponse.ok()).toBe(true)

    await page.goto("/me/lich-su")
    await page.waitForLoadState("networkidle")
    await page.goto("/studio")
    await page.waitForLoadState("networkidle")

    await page.goto("/ngoai-tuyen")
    await expect(
      page.getByRole("heading", { level: 1, name: "Đọc ngoại tuyến" })
    ).toBeVisible()

    await page.evaluate(async () => {
      await fetch("/api/v1/genres").catch(() => {})
      await fetch("/api/v1/me").catch(() => {})
    })

    const cachedPaths = await page.evaluate(async () => {
      const names = await caches.keys()
      const paths: string[] = []
      for (const name of names) {
        const cache = await caches.open(name)
        const keys = await cache.keys()
        for (const req of keys) {
          paths.push(new URL(req.url).pathname)
        }
      }
      return paths
    })

    const forbiddenRe =
      /^\/(?:api|auth|me|studio|mod|admin|dang-nhap|dang-ky|quen-mat-khau|dat-lai-mat-khau|xac-minh-mfa)(?:\/|$)/i
    const violations = cachedPaths.filter((p) => forbiddenRe.test(p))
    expect(violations).toEqual([])
  })

  test("passes WCAG 2.2 AA and has no horizontal overflow at 375px and 1280px", async ({
    page,
  }) => {
    const runtime = await trackRuntimeErrors(page)
    const { featuredNovel } = CATALOG_E2E_DATA

    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto("/ngoai-tuyen")
    await expect(
      page.getByRole("heading", { level: 1, name: "Đọc ngoại tuyến" })
    ).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    // Save a chapter and check populated list + offline reader at both 1280px and 375px.
    await page.goto(
      `/truyen/${featuredNovel.slug}/chuong-${featuredNovel.firstChapter.number}`
    )
    const reader = await waitForHydratedReader(page)
    await reader.getByRole("button", { name: "Lưu để đọc ngoại tuyến" }).click()
    await expect(
      reader.getByRole("button", { name: "Gỡ bản lưu ngoại tuyến" })
    ).toBeVisible()

    await page.goto("/ngoai-tuyen")
    await expect(
      page.getByRole("button", { name: "Đọc chương" }).first()
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Kiểm tra lại khi có mạng" })
    ).toBeEnabled()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    await page.getByRole("button", { name: "Đọc chương" }).first().click()
    await expect(page.locator('[data-offline-reader="true"]')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertAccessible(page)

    runtime.assertClean()
  })
})
