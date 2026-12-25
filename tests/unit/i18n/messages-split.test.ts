import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { config as zodCoreConfig } from "zod/v4/core"

import { registerMessages, t } from "@/components/i18n/t"

import {
  buildSplitBundles,
  scanNamespaceReferences,
  serializeBundle,
  SPLIT_NAMESPACES,
} from "../../../scripts/i18n/split-messages.mjs"

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  ".."
)
const SOURCE_PATH = path.join(ROOT_DIR, "messages", "vi.json")
const GENERATED_DIR = path.join(
  ROOT_DIR,
  "src",
  "components",
  "i18n",
  "generated"
)

function flattenLeaves(
  obj: Record<string, unknown>,
  prefix = "",
  out: Record<string, string> = {}
): Record<string, string> {
  for (const [key, value] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === "object" && !Array.isArray(value)) {
      flattenLeaves(value as Record<string, unknown>, next, out)
    } else if (typeof value === "string") {
      out[next] = value
    }
  }
  return out
}

function resolveImportTarget(fromFile: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith("@/")) {
    base = path.join(ROOT_DIR, "src", specifier.slice(2))
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), specifier)
  } else {
    return null
  }

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mjs`,
    `${base}.js`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate
    }
  }
  return null
}

function collectTransitiveImports(entryFiles: string[]): Set<string> {
  const visited = new Set<string>()
  const queue = [...entryFiles]
  // Match value imports (static `import ... from "..."`, side-effect `import "..."`, re-exports `export ... from "..."`)
  // while skipping `import type` / `export type`.
  const staticImportRe =
    /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s+)?["']([^"']+)["']/g

  while (queue.length > 0) {
    const current = queue.pop()!
    if (visited.has(current)) continue
    visited.add(current)

    const ext = path.extname(current)
    if (ext !== ".ts" && ext !== ".tsx") continue

    const content = fs.readFileSync(current, "utf8")
    for (const match of content.matchAll(staticImportRe)) {
      const specifier = match[1]
      const target = resolveImportTarget(current, specifier)
      if (target && !visited.has(target)) {
        queue.push(target)
      }
    }
  }

  return visited
}

describe("i18n split bundles & static import coverage", () => {
  const sourceMessages = JSON.parse(
    fs.readFileSync(SOURCE_PATH, "utf8")
  ) as Record<string, unknown>
  const expectedBundles = buildSplitBundles(
    sourceMessages
  ) as unknown as Record<string, Record<string, unknown>>

  it("keeps generated JSON bundles byte-for-byte in sync with messages/vi.json", () => {
    const expectedFiles = Object.keys(expectedBundles)
      .map((name) => `${name}.json`)
      .sort()
    const actualFiles = fs
      .readdirSync(GENERATED_DIR)
      .filter((name) => name.endsWith(".json"))
      .sort()

    expect(actualFiles).toEqual(expectedFiles)

    for (const [name, bundle] of Object.entries(expectedBundles)) {
      const filePath = path.join(GENERATED_DIR, `${name}.json`)
      const actual = fs.readFileSync(filePath, "utf8")
      const expected = serializeBundle(bundle)
      expect(
        actual,
        `Generated bundle ${name}.json drifted from messages/vi.json — run \`node scripts/i18n/split-messages.mjs\``
      ).toBe(expected)
    }
  })

  it("partitions messages/vi.json with zero lost or duplicated leaf keys", () => {
    const sourceLeaves = flattenLeaves(sourceMessages)
    const reconstructed: Record<string, string> = {}
    const duplicates: string[] = []

    for (const [name, bundle] of Object.entries(expectedBundles)) {
      const bundleLeaves = flattenLeaves(bundle)
      for (const [key, value] of Object.entries(bundleLeaves)) {
        if (key in reconstructed) {
          duplicates.push(`${key} (also in ${name})`)
        }
        reconstructed[key] = value
      }
    }

    expect(duplicates).toEqual([])
    expect(reconstructed).toEqual(sourceLeaves)
  })

  it("requires every file using a split namespace key or template prefix to statically import its register module", () => {
    const refs = scanNamespaceReferences(ROOT_DIR, expectedBundles)
    const missing: string[] = []

    for (const item of refs) {
      for (const [ns, keys] of Object.entries(item.namespaces)) {
        if (!item.registeredImports.includes(ns)) {
          missing.push(
            `${item.file} uses [${ns}] (${(keys as string[]).slice(0, 3).join(", ")}) without \`import "@/components/i18n/register-${ns}"\``
          )
        }
      }
    }

    expect(missing).toEqual([])
    // Quét toàn bộ mã nguồn: lượt đầu đọc đĩa lạnh có thể quá 5 giây mặc định
  }, 30_000)

  it("prevents public routes and common components from transitively pulling split area bundles", () => {
    const publicEntries = [
      path.join(ROOT_DIR, "src/app/layout.tsx"),
      path.join(ROOT_DIR, "src/app/(public)/page.tsx"),
      path.join(ROOT_DIR, "src/app/(public)/xep-hang/page.tsx"),
      path.join(ROOT_DIR, "src/app/(public)/tim-kiem/page.tsx"),
      path.join(ROOT_DIR, "src/app/(public)/truyen/[slug]/page.tsx"),
      path.join(ROOT_DIR, "src/app/(public)/truyen/[slug]/[chapter]/page.tsx"),
      path.join(ROOT_DIR, "src/components/common/moderation-notice.tsx"),
    ]

    const reachable = collectTransitiveImports(publicEntries)
    const forbidden = SPLIT_NAMESPACES.map((ns) =>
      path.join(ROOT_DIR, "src/components/i18n", `register-${ns}.ts`)
    )

    const leaked = forbidden
      .filter((file) => reachable.has(file))
      .map((file) => path.relative(ROOT_DIR, file).replace(/\\/g, "/"))

    expect(leaked).toEqual([])
  })

  it("keeps /tro-giup isolated from legal bundle and /dieu-khoan isolated from help bundle", () => {
    const helpReachable = collectTransitiveImports([
      path.join(ROOT_DIR, "src/app/(public)/tro-giup/page.tsx"),
    ])
    const legalReachable = collectTransitiveImports([
      path.join(ROOT_DIR, "src/app/(public)/dieu-khoan/page.tsx"),
    ])

    const registerLegal = path.join(
      ROOT_DIR,
      "src/components/i18n/register-legal.ts"
    )
    const registerHelp = path.join(
      ROOT_DIR,
      "src/components/i18n/register-help.ts"
    )

    expect(helpReachable.has(registerHelp)).toBe(true)
    expect(helpReachable.has(registerLegal)).toBe(false)

    expect(legalReachable.has(registerLegal)).toBe(true)
    expect(legalReachable.has(registerHelp)).toBe(false)
  })
})

describe("t() runtime & registerMessages idempotency", () => {
  it("resolves core keys and interpolates parameters synchronously", () => {
    expect(t("app.name")).toBe("Nifi Novel")
    expect(t("errors.RATE_LIMITED", { seconds: 30 })).toContain("30")
    expect(t("errors.RATE_LIMITED", { seconds: undefined })).toContain("{seconds}")
  })

  it("returns the key as fallback when missing", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect(t("nonexistent.key.for.test")).toBe("nonexistent.key.for.test")
    warnSpy.mockRestore()
  })

  it("supports idempotent registerMessages and merges shared studio core keys with studio bundle", async () => {
    // Shared fallback key from core.json works before studio bundle is loaded.
    expect(t("studio.novels.list.errorTitle")).not.toBe(
      "studio.novels.list.errorTitle"
    )

    await import("@/components/i18n/register-studio")
    await import("@/components/i18n/register-admin")
    await import("@/components/i18n/register-mod")
    await import("@/components/i18n/register-help")
    await import("@/components/i18n/register-dev")
    await import("@/components/i18n/register-legal")
    await import("@/components/i18n/register-offline")
    await import("@/components/i18n/register-translationProfile")

    // Re-registering same bundleId must be a safe no-op.
    registerMessages("studio", { studio: { layout: { heading: "OVERWRITTEN" } } })

    const sourceMessages = JSON.parse(
      fs.readFileSync(SOURCE_PATH, "utf8")
    ) as Record<string, unknown>
    const allLeaves = flattenLeaves(sourceMessages)

    for (const [key, expected] of Object.entries(allLeaves)) {
      expect(t(key)).toBe(expected)
    }
  })
})

describe("zod/v4/core jitless configuration", () => {
  it("propagates config({ jitless: true }) to schemas created via zod", () => {
    zodCoreConfig({ jitless: true })
    expect(z.config().jitless).toBe(true)

    const schema = z.object({
      title: z.string().min(1),
      count: z.number().int().nonnegative(),
    })
    expect(schema.parse({ title: "Nifi", count: 3 })).toEqual({
      title: "Nifi",
      count: 3,
    })
  })
})
