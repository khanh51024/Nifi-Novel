#!/usr/bin/env node
/**
 * Sinh các gói từ điển theo khu từ nguồn duy nhất `messages/vi.json`
 * vào `src/components/i18n/generated/*.json`.
 *
 * Cách chạy:
 *   node scripts/i18n/split-messages.mjs          # sinh / cập nhật file trong src/components/i18n/generated/
 *   node scripts/i18n/split-messages.mjs --check  # kiểm tra file sinh ra khớp tuyệt đối với messages/vi.json
 *   node scripts/i18n/split-messages.mjs --audit  # thống kê kích thước namespace và quét file dùng key khu riêng
 */

import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import { fileURLToPath } from "node:url"

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..", "..")
const SOURCE_PATH = path.join(ROOT_DIR, "messages", "vi.json")
const GENERATED_DIR = path.join(
  ROOT_DIR,
  "src",
  "components",
  "i18n",
  "generated"
)

export const SPLIT_NAMESPACES = [
  "studio",
  "admin",
  "mod",
  "help",
  "dev",
  "legal",
  "offline",
  "translationProfile",
]

/**
 * Các nhánh con nằm trong namespace khu riêng nhưng được dùng chéo ở component công khai
 * nên giữ ở `core.json` để component công khai không kéo toàn bộ khu riêng.
 * Lý do: `src/components/common/moderation-notice.tsx` (dùng trong bình luận công khai)
 * import `studio-novels-api.ts` và `studio-chapters-api.ts`. Giữ 8 chuỗi fallback lỗi nhỏ
 * (~0,2 KB gzip) trong `core.json` tránh kéo gói `studio.json` (~9,7 KB gzip) vào trang công khai.
 */
export const CORE_SHARED_SUBPATHS = [
  "studio.chapters.list.errorTitle",
  "studio.chapters.editor.errorTitle",
  "studio.novels.cover.errorServer400",
  "studio.novels.cover.errorServer413",
  "studio.novels.list.errorTitle",
  "studio.novels.editor.notFoundTitle",
  "studio.novels.editor.fields.genresError",
  "studio.novels.stats.errorTitle",
  // Dải báo mất mạng (mọi trang) và nút lưu chương (trang đọc); phần còn lại chỉ dùng ở /ngoai-tuyen.
  "offline.banner",
  "offline.saveButton",
]

function setNestedPath(target, segments, value) {
  let cursor = target
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i]
    if (
      !(seg in cursor) ||
      typeof cursor[seg] !== "object" ||
      cursor[seg] === null
    ) {
      cursor[seg] = {}
    }
    cursor = cursor[seg]
  }
  cursor[segments[segments.length - 1]] = value
}

function deleteNestedPath(target, segments) {
  if (segments.length === 0) return
  if (segments.length === 1) {
    delete target[segments[0]]
    return
  }
  const [head, ...rest] = segments
  if (target && typeof target[head] === "object" && target[head] !== null) {
    deleteNestedPath(target[head], rest)
    if (Object.keys(target[head]).length === 0) {
      delete target[head]
    }
  }
}

function getNestedPath(source, segments) {
  let cursor = source
  for (const seg of segments) {
    if (
      cursor &&
      typeof cursor === "object" &&
      seg in cursor
    ) {
      cursor = cursor[seg]
    } else {
      return undefined
    }
  }
  return cursor
}

export function buildSplitBundles(sourceMessages) {
  const splitSet = new Set(SPLIT_NAMESPACES)
  const core = {}
  const bundles = {}

  for (const ns of SPLIT_NAMESPACES) {
    if (!(ns in sourceMessages)) {
      throw new Error(`Missing top-level namespace "${ns}" in messages/vi.json`)
    }
    bundles[ns] = {
      [ns]: structuredClone(sourceMessages[ns]),
    }
  }

  for (const [key, value] of Object.entries(sourceMessages)) {
    if (!splitSet.has(key)) {
      core[key] = value
    }
  }

  for (const sharedPath of CORE_SHARED_SUBPATHS) {
    const segments = sharedPath.split(".")
    const rootNs = segments[0]
    if (!splitSet.has(rootNs)) {
      throw new Error(
        `CORE_SHARED_SUBPATHS entry "${sharedPath}" does not start with a split namespace`
      )
    }
    const value = getNestedPath(sourceMessages, segments)
    if (value === undefined) {
      throw new Error(
        `CORE_SHARED_SUBPATHS entry "${sharedPath}" not found in messages/vi.json`
      )
    }
    setNestedPath(core, segments, structuredClone(value))
    deleteNestedPath(bundles[rootNs], segments)
  }

  return {
    core,
    ...bundles,
  }
}

export function serializeBundle(bundle) {
  return `${JSON.stringify(bundle, null, 2)}\n`
}

function walkSourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === "generated" && full.endsWith(path.join("i18n", "generated"))) {
        continue
      }
      walkSourceFiles(full, out)
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts") && !entry.name.endsWith(".test.tsx")) {
      out.push(full)
    }
  }
  return out
}

function collectValidPrefixes(obj, prefix = "", out = new Set()) {
  if (!obj || typeof obj !== "object") return out
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k
    out.add(next)
    if (v && typeof v === "object") {
      collectValidPrefixes(v, next, out)
    }
  }
  return out
}

export function scanNamespaceReferences(rootDir, bundles) {
  const srcDir = path.join(rootDir, "src")
  const files = walkSourceFiles(srcDir)
  const prefixesByNs = {}
  for (const ns of SPLIT_NAMESPACES) {
    prefixesByNs[ns] = collectValidPrefixes(bundles[ns])
  }

  const keyLiteralRe = /["'`]((?:studio|admin|mod|help|dev|legal|translationProfile)\.[A-Za-z0-9_.$-]*)["'`]/g
  const templatePrefixRe = /`((?:studio|admin|mod|help|dev|legal|translationProfile)\.[A-Za-z0-9_.-]*)\$\{/g

  const results = []

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, "/")
    const content = fs.readFileSync(filePath, "utf8")
    const usedByNs = new Map()

    for (const match of content.matchAll(keyLiteralRe)) {
      const raw = match[1]
      const clean = raw.split("${")[0].replace(/\.$/, "")
      const ns = clean.split(".")[0]
      if (clean === ns || prefixesByNs[ns]?.has(clean)) {
        if (!usedByNs.has(ns)) usedByNs.set(ns, new Set())
        usedByNs.get(ns).add(clean === ns ? `${ns}.*` : clean)
      }
    }

    for (const match of content.matchAll(templatePrefixRe)) {
      const clean = match[1].replace(/\.$/, "")
      const ns = clean.split(".")[0]
      if (clean === ns || prefixesByNs[ns]?.has(clean)) {
        if (!usedByNs.has(ns)) usedByNs.set(ns, new Set())
        usedByNs.get(ns).add(`${clean}.*`)
      }
    }

    if (usedByNs.size > 0) {
      const imports = new Set()
      for (const ns of SPLIT_NAMESPACES) {
        const importRe = new RegExp(
          `import\\s+["']@/components/i18n/register-${ns}["']`
        )
        if (importRe.test(content)) {
          imports.add(ns)
        }
      }
      results.push({
        file: rel,
        namespaces: Object.fromEntries(
          [...usedByNs.entries()].map(([ns, keys]) => [ns, [...keys].sort()])
        ),
        registeredImports: [...imports],
      })
    }
  }

  return results
}

function insertRegisterImports(filePath, missingNamespaces) {
  const original = fs.readFileSync(filePath, "utf8")
  const eol = original.includes("\r\n") ? "\r\n" : "\n"
  const lines = original.split(eol)
  const importLines = missingNamespaces.map(
    (ns) => `import "@/components/i18n/register-${ns}"`
  )

  let insertIdx = 0
  while (insertIdx < lines.length) {
    const trimmed = lines[insertIdx].trim()
    if (
      trimmed === '"use client"' ||
      trimmed === "'use client'" ||
      trimmed === '"use client";' ||
      trimmed === "'use client';" ||
      trimmed === 'import "server-only"' ||
      trimmed === "import 'server-only'" ||
      trimmed === 'import "server-only";' ||
      trimmed === "import 'server-only';"
    ) {
      insertIdx += 1
      continue
    }
    if (insertIdx > 0 && trimmed === "") {
      insertIdx += 1
      continue
    }
    break
  }

  const before = lines.slice(0, insertIdx)
  const after = lines.slice(insertIdx)
  const prefix =
    before.length > 0 && before[before.length - 1].trim() !== "" ? [""] : []
  const suffix = after.length > 0 && after[0].trim() !== "" ? [""] : []

  const next = [...before, ...prefix, ...importLines, ...suffix, ...after].join(
    eol
  )
  fs.writeFileSync(filePath, next, "utf8")
}

function runCli() {
  const args = new Set(process.argv.slice(2))
  const checkOnly = args.has("--check")
  const auditOnly = args.has("--audit")
  const syncImports = args.has("--sync-imports")

  const sourceMessages = JSON.parse(fs.readFileSync(SOURCE_PATH, "utf8"))
  const bundles = buildSplitBundles(sourceMessages)

  if (syncImports) {
    const refs = scanNamespaceReferences(ROOT_DIR, bundles)
    let updatedCount = 0
    for (const item of refs) {
      const needed = Object.keys(item.namespaces).filter(
        (ns) => !item.registeredImports.includes(ns)
      )
      if (needed.length > 0) {
        insertRegisterImports(path.join(ROOT_DIR, item.file), needed)
        updatedCount += 1
      }
    }
    console.log(`[split-messages] Updated imports in ${updatedCount} files.`)
    return
  }

  if (auditOnly) {
    console.log("=== Top-level namespace sizes in messages/vi.json ===")
    const entries = Object.entries(sourceMessages)
      .map(([key, val]) => {
        const raw = Buffer.from(JSON.stringify({ [key]: val }))
        return {
          key,
          rawBytes: raw.byteLength,
          gzipBytes: zlib.gzipSync(raw).byteLength,
        }
      })
      .sort((a, b) => b.gzipBytes - a.gzipBytes)

    for (const item of entries) {
      const tag = SPLIT_NAMESPACES.includes(item.key) ? "[SPLIT]" : "[core] "
      console.log(
        `  ${tag} ${item.key.padEnd(18)} ${(item.gzipBytes / 1000).toFixed(2).padStart(6)} KB gzip  (${(item.rawBytes / 1000).toFixed(2).padStart(6)} KB raw)`
      )
    }

    const coreBuf = Buffer.from(serializeBundle(bundles.core))
    const fullBuf = fs.readFileSync(SOURCE_PATH)
    console.log(
      `\nFull vi.json: ${(zlib.gzipSync(fullBuf).byteLength / 1000).toFixed(2)} KB gzip`
    )
    console.log(
      `core.json:    ${(zlib.gzipSync(coreBuf).byteLength / 1000).toFixed(2)} KB gzip`
    )

    console.log("\n=== Files referencing split namespaces ===")
    const refs = scanNamespaceReferences(ROOT_DIR, bundles)
    for (const item of refs) {
      const nsList = Object.keys(item.namespaces).join(", ")
      const sampleKeys = Object.values(item.namespaces)
        .flat()
        .slice(0, 4)
        .join(", ")
      console.log(`  [${nsList}] ${item.file}  (${sampleKeys})`)
    }
    return
  }

  if (checkOnly) {
    const errors = []
    for (const [name, bundle] of Object.entries(bundles)) {
      const outPath = path.join(GENERATED_DIR, `${name}.json`)
      const expected = serializeBundle(bundle)
      if (!fs.existsSync(outPath)) {
        errors.push(`Missing generated file: ${path.relative(ROOT_DIR, outPath)}`)
        continue
      }
      const actual = fs.readFileSync(outPath, "utf8")
      if (actual !== expected) {
        errors.push(
          `Out-of-date generated file: ${path.relative(ROOT_DIR, outPath)}`
        )
      }
    }
    if (errors.length > 0) {
      for (const err of errors) console.error(`[split-messages] ${err}`)
      console.error(
        "[split-messages] Run `node scripts/i18n/split-messages.mjs` to regenerate."
      )
      process.exitCode = 1
      return
    }
    console.log("[split-messages] All generated i18n bundles match messages/vi.json.")
    return
  }

  fs.mkdirSync(GENERATED_DIR, { recursive: true })
  for (const [name, bundle] of Object.entries(bundles)) {
    const outPath = path.join(GENERATED_DIR, `${name}.json`)
    fs.writeFileSync(outPath, serializeBundle(bundle), "utf8")
  }
  console.log(
    `[split-messages] Generated ${Object.keys(bundles).length} bundles in ${path.relative(ROOT_DIR, GENERATED_DIR)}`
  )
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runCli()
}
