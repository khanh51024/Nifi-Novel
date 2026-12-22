import {
  type APIRequestContext,
  type APIResponse,
  expect,
  type Locator,
  type Page,
} from "@playwright/test"

import { SEED_LOCAL_PASSWORD } from "../fixtures/seed-accounts"

export const XSS_PAYLOADS = {
  scriptTag: "<script>window.__xss=1</script>",
  imgOnerror: '<img src=x onerror="window.__xss=1">',
  javascriptUri: "javascript:window.__xss=1",
  svgOnload: '"><svg onload="window.__xss=1">',
  markdownJsLink: "[xem](javascript:window.__xss=1)",
} as const

export const ALL_XSS_PAYLOADS: readonly string[] = [
  XSS_PAYLOADS.scriptTag,
  XSS_PAYLOADS.imgOnerror,
  XSS_PAYLOADS.javascriptUri,
  XSS_PAYLOADS.svgOnload,
  XSS_PAYLOADS.markdownJsLink,
]

export function makeSecurityTag(projectName: string): string {
  return `sec-${projectName}-${crypto.randomUUID().slice(0, 8)}`
}

export function combineXssPayloads(tag: string): string {
  return `${ALL_XSS_PAYLOADS.join(" | ")} ${tag}`
}

export function trackDialogs(page: Page) {
  const dialogs: Array<{ type: string; message: string }> = []

  page.on("dialog", async (dialog) => {
    dialogs.push({ type: dialog.type(), message: dialog.message() })
    await dialog.dismiss().catch(() => {})
  })

  return {
    assertNone: () => {
      expect(dialogs, "Unexpected browser dialog (XSS alert/confirm/prompt)").toEqual([])
    },
  }
}

export async function signInSeedAccount(
  req: APIRequestContext,
  origin: string,
  email: string
) {
  const res = await req.post("/api/v1/auth/sign-in", {
    headers: { Origin: origin },
    data: { email, password: SEED_LOCAL_PASSWORD },
  })
  return { ok: res.ok(), status: res.status(), origin }
}

export async function signUpAndSignInTempMember(
  req: APIRequestContext,
  origin: string,
  scope: string,
  projectName: string
) {
  const host = new URL(origin).hostname
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(host)

  const email = `e2e-sec-${scope}-${projectName}-${crypto.randomUUID().slice(0, 8)}@example.test`
  const credentials = {
    headers: { Origin: origin },
    data: { email, password: SEED_LOCAL_PASSWORD },
  }

  let res = await req.post("/api/v1/auth/sign-in", credentials)
  if (res.status() === 401) {
    const signUpRes = await req.post("/api/v1/auth/sign-up", credentials)
    if (!signUpRes.ok()) {
      return { ok: false, status: signUpRes.status(), email, origin }
    }
    res = await req.post("/api/v1/auth/sign-in", credentials)
  }

  return { ok: res.ok(), status: res.status(), email, origin }
}

export function assertSecurityHeaders(
  response: APIResponse,
  options: {
    routeLabel: string
    expectNonce: boolean
    expectedStatus?: number
  }
) {
  const { routeLabel, expectNonce, expectedStatus } = options

  if (expectedStatus !== undefined) {
    expect(response.status(), `Status on ${routeLabel}`).toBe(expectedStatus)
  }

  const headers = response.headers()

  expect(headers["strict-transport-security"], `HSTS on ${routeLabel}`).toBe(
    "max-age=63072000; includeSubDomains; preload"
  )
  expect(headers["x-content-type-options"], `nosniff on ${routeLabel}`).toBe(
    "nosniff"
  )
  expect(headers["referrer-policy"], `Referrer-Policy on ${routeLabel}`).toBe(
    "strict-origin-when-cross-origin"
  )
  expect(
    headers["permissions-policy"],
    `Permissions-Policy on ${routeLabel}`
  ).toBe("camera=(), microphone=(), geolocation=()")
  expect(
    headers["cross-origin-opener-policy"],
    `COOP on ${routeLabel}`
  ).toBe("same-origin")
  expect(headers["x-frame-options"], `X-Frame-Options on ${routeLabel}`).toBe(
    "DENY"
  )
  expect(headers["x-powered-by"], `X-Powered-By absent on ${routeLabel}`).toBeUndefined()

  const csp =
    headers["content-security-policy"] ??
    headers["content-security-policy-report-only"]
  expect(csp, `CSP header present on ${routeLabel}`).toBeTruthy()
  expect(csp, `CSP default-src on ${routeLabel}`).toContain("default-src 'self'")
  expect(csp, `CSP object-src on ${routeLabel}`).toContain("object-src 'none'")
  expect(csp, `CSP base-uri on ${routeLabel}`).toContain("base-uri 'self'")
  expect(csp, `CSP form-action on ${routeLabel}`).toContain("form-action 'self'")
  expect(csp, `CSP frame-ancestors on ${routeLabel}`).toContain(
    "frame-ancestors 'none'"
  )

  if (expectNonce) {
    expect(csp, `CSP nonce on ${routeLabel}`).toMatch(/'nonce-[A-Za-z0-9+/=]+'/)
  }
}

interface DomAuditResult {
  xssGlobal: unknown
  dangerousLinks: Array<{ tag: string; attr: string; value: string }>
  inlineEventElements: Array<{ tag: string; attr: string; value: string }>
  unexpectedScripts: Array<{ src: string | null; type: string | null; snippet: string }>
  injectedXssScripts: Array<{ src: string | null; type: string | null; snippet: string }>
}

export async function assertNoXssInDom(
  page: Page,
  options?: {
    expectedTexts?: readonly string[]
    scope?: Locator
  }
) {
  const audit = await page.evaluate<DomAuditResult>(() => {
    const xssGlobal = (window as unknown as Record<string, unknown>).__xss

    const dangerousLinks: Array<{ tag: string; attr: string; value: string }> = []
    for (const el of Array.from(document.querySelectorAll("a[href], area[href], form[action]"))) {
      for (const attr of ["href", "action"]) {
        const value = el.getAttribute(attr)
        if (value && /^\s*(?:javascript|vbscript):/i.test(value)) {
          dangerousLinks.push({
            tag: el.tagName.toLowerCase(),
            attr,
            value,
          })
        }
      }
    }

    const inlineEventElements: Array<{ tag: string; attr: string; value: string }> = []
    for (const el of Array.from(document.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase()
        if (
          (name === "onerror" || name === "onload" || name.startsWith("on")) &&
          attr.value.includes("__xss")
        ) {
          inlineEventElements.push({
            tag: el.tagName.toLowerCase(),
            attr: name,
            value: attr.value,
          })
        }
      }
    }

    const unexpectedScripts: Array<{
      src: string | null
      type: string | null
      snippet: string
    }> = []
    const injectedXssScripts: Array<{
      src: string | null
      type: string | null
      snippet: string
    }> = []

    const isKnownInlineScript = (text: string, type: string | null) => {
      const trimmed = text.trim()
      if (trimmed === "") return true
      if (type === "application/ld+json") return true
      // Next.js 16 & React 19 Fizz RSC flight payload and Suspense streaming runtime helpers.
      if (
        trimmed.startsWith("(self.__next_f=") ||
        trimmed.startsWith("self.__next_f.push(") ||
        trimmed.startsWith("(self.__next_s=") ||
        trimmed.startsWith("self.__next_s.push(") ||
        trimmed.startsWith("self.__next_c=") ||
        trimmed.startsWith("self.__next_r=") ||
        // Turbopack inlines its chunk bootstrap in production builds only (not in `next dev`).
        trimmed.startsWith('(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push(') ||
        trimmed.startsWith("requestAnimationFrame(function(){$RT=") ||
        /^\$R[BCVSXT](?:=|\()/.test(trimmed) ||
        trimmed.includes("document.querySelectorAll('body link[rel=\"icon\"]")
      ) {
        return true
      }
      // Static theme init script in RootLayout (src/components/common/theme-provider.tsx).
      if (trimmed.includes('"nifi-theme"') && trimmed.includes("data-theme")) {
        return true
      }
      // Static reader settings init script (src/features/reader/reader-settings-store.ts).
      if (
        trimmed.includes("nifi-reader-settings") ||
        trimmed.includes("--reader-font-size")
      ) {
        return true
      }
      return false
    }

    for (const script of Array.from(document.querySelectorAll("script"))) {
      const src = script.getAttribute("src")
      const type = script.getAttribute("type")
      const text = script.textContent ?? ""

      if (src) {
        let pathname = src
        try {
          pathname = new URL(src, window.location.origin).pathname
        } catch {
          pathname = src
        }
        if (!pathname.startsWith("/_next/")) {
          unexpectedScripts.push({ src, type, snippet: text.slice(0, 120) })
        }
        continue
      }

      const trimmed = text.trim()
      const isRscPayload =
        trimmed.startsWith("(self.__next_f=") ||
        trimmed.startsWith("self.__next_f.push(")

      if (!isRscPayload && text.includes("window.__xss")) {
        injectedXssScripts.push({ src, type, snippet: trimmed.slice(0, 160) })
      }
      if (/^\s*window\.__xss\b/.test(trimmed)) {
        injectedXssScripts.push({ src, type, snippet: trimmed.slice(0, 160) })
      }

      if (!isKnownInlineScript(text, type)) {
        unexpectedScripts.push({ src, type, snippet: trimmed.slice(0, 160) })
      }
    }

    return {
      xssGlobal,
      dangerousLinks,
      inlineEventElements,
      unexpectedScripts,
      injectedXssScripts,
    }
  })

  expect(audit.xssGlobal, "window.__xss must remain undefined").toBeUndefined()
  expect(audit.dangerousLinks, "No javascript:/vbscript: links in DOM").toEqual([])
  expect(
    audit.inlineEventElements,
    "No injected onerror/onload event handler elements in DOM"
  ).toEqual([])
  expect(
    audit.injectedXssScripts,
    "No injected XSS <script> tags in DOM"
  ).toEqual([])
  expect(
    audit.unexpectedScripts,
    "No unexpected <script> tags outside Next.js and app init scripts"
  ).toEqual([])

  if (options?.expectedTexts && options.expectedTexts.length > 0) {
    const target = options.scope ?? page.locator("main")
    const content = (await target.textContent()) ?? ""
    for (const expected of options.expectedTexts) {
      expect(content, `Expected literal plain text: ${expected}`).toContain(
        expected
      )
    }
  }
}
