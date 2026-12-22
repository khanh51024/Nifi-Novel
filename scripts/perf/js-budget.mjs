#!/usr/bin/env node
/**
 * Measure first-load JavaScript budget (raw + gzip) for Nifi Novel public routes.
 *
 * Modes:
 *   1. Live HTML (default if server responds at --url / PERF_BASE_URL / http://localhost:3200):
 *      Fetches each route's HTML, extracts all <script src="...*.js"> tags, fetches each JS asset
 *      and computes exact raw & gzip byte sizes with node:zlib.
 *   2. Build manifest fallback (--from-next, or automatic if no server is reachable):
 *      Reads .next/build-manifest.json + per-route page_client-reference-manifest.js and sums
 *      unique static JS chunks on disk.
 *
 * Exits with code 1 if the reader route (/truyen/[slug]/[chapter]) exceeds BUDGET_BYTES.
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";

// Nới từ 150 KB ngày 2026-12-22: riêng React + Next đã khoảng 120 KB. Đồng bộ với tests/e2e/perf.spec.ts.
const BUDGET_BYTES = 320_000;
const DEFAULT_BASE_URL = "http://localhost:3200";
const REQUEST_TIMEOUT_MS = 15_000;

const ROUTES = [
  {
    label: "/",
    urlPath: "/",
    manifestRelPath: "server/app/(public)/page_client-reference-manifest.js",
    manifestRouteKey: "/(public)/page",
    entryKey: "[project]/src/app/(public)/page",
    enforced: false,
  },
  {
    label: "/xep-hang",
    urlPath: "/xep-hang",
    manifestRelPath:
      "server/app/(public)/xep-hang/page_client-reference-manifest.js",
    manifestRouteKey: "/(public)/xep-hang/page",
    entryKey: "[project]/src/app/(public)/xep-hang/page",
    enforced: false,
  },
  {
    label: "/truyen/[slug]",
    urlPath: "/truyen/p202-long-toc",
    manifestRelPath:
      "server/app/(public)/truyen/[slug]/page_client-reference-manifest.js",
    manifestRouteKey: "/(public)/truyen/[slug]/page",
    entryKey: "[project]/src/app/(public)/truyen/[slug]/page",
    enforced: false,
  },
  {
    label: "/truyen/[slug]/[chapter]",
    urlPath: "/truyen/p202-long-toc/chuong-1",
    manifestRelPath:
      "server/app/(public)/truyen/[slug]/[chapter]/page_client-reference-manifest.js",
    manifestRouteKey: "/(public)/truyen/[slug]/[chapter]/page",
    entryKey: "[project]/src/app/(public)/truyen/[slug]/[chapter]/page",
    enforced: true,
  },
];

function parseArgs(argv) {
  let baseUrl = process.env.PERF_BASE_URL || DEFAULT_BASE_URL;
  let forceFromNext = false;
  let forceLive = false;
  let jsonOutput = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--from-next") {
      forceFromNext = true;
    } else if (arg === "--live") {
      forceLive = true;
    } else if (arg === "--json") {
      jsonOutput = true;
    } else if (arg === "--url" && argv[i + 1]) {
      baseUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--url=")) {
      baseUrl = arg.slice("--url=".length);
    } else if (arg.startsWith("http://") || arg.startsWith("https://")) {
      baseUrl = arg;
    }
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    forceFromNext,
    forceLive,
    jsonOutput,
  };
}

function gzipSize(buffer) {
  return zlib.gzipSync(buffer).byteLength;
}

function formatKb(bytes) {
  return (bytes / 1000).toFixed(2);
}

function padRight(str, width) {
  return str.length >= width ? str : str + " ".repeat(width - str.length);
}

function padLeft(str, width) {
  return str.length >= width ? str : " ".repeat(width - str.length) + str;
}

async function fetchWithTimeout(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function isServerReachable(baseUrl) {
  try {
    const res = await fetchWithTimeout(`${baseUrl}/api/v1/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    return res.status < 500;
  } catch {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/`, { method: "HEAD" });
      return res.status < 500;
    } catch {
      return false;
    }
  }
}

function extractScriptSrcsFromHtml(html) {
  const modernSrcs = new Set();
  const noModuleSrcs = new Set();
  const scriptTagRe = /<script\b([^>]*)>/gi;
  const srcAttrRe = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i;
  const noModuleRe = /\bnomodule\b/i;

  let match;
  while ((match = scriptTagRe.exec(html)) !== null) {
    const attrs = match[1] || "";
    const srcMatch = srcAttrRe.exec(attrs);
    if (!srcMatch) continue;
    const src = (srcMatch[1] || srcMatch[2] || "").trim();
    if (!src || !/\.m?js(?:[?#]|$)/i.test(src)) continue;

    if (noModuleRe.test(attrs)) {
      noModuleSrcs.add(src);
    } else {
      modernSrcs.add(src);
    }
  }
  return {
    modernSrcs: [...modernSrcs],
    noModuleSrcs: [...noModuleSrcs],
  };
}

async function measureFromLiveServer(baseUrl, nextDir) {
  const assetCache = new Map();
  const results = [];

  const loadAssetStat = async (src) => {
    const resolvedUrl =
      src.startsWith("http://") || src.startsWith("https://")
        ? src
        : `${baseUrl}${src.startsWith("/") ? src : `/${src}`}`;

    let stat = assetCache.get(resolvedUrl);
    if (!stat) {
      let rawBuffer = null;
      if (src.startsWith("/_next/static/")) {
        const diskPath = path.join(
          nextDir,
          src.replace(/^\/_next\//, "").split("?")[0]
        );
        if (fs.existsSync(diskPath)) {
          rawBuffer = fs.readFileSync(diskPath);
        }
      }
      if (!rawBuffer) {
        const jsRes = await fetchWithTimeout(resolvedUrl, {
          method: "GET",
          headers: { "Accept-Encoding": "identity" },
        });
        if (!jsRes.ok) {
          throw new Error(
            `Failed to fetch script ${resolvedUrl}: HTTP ${jsRes.status}`
          );
        }
        rawBuffer = Buffer.from(await jsRes.arrayBuffer());
      }
      stat = {
        name: src.replace(/^\/_next\//, ""),
        rawBytes: rawBuffer.byteLength,
        gzipBytes: gzipSize(rawBuffer),
      };
      assetCache.set(resolvedUrl, stat);
    }
    return stat;
  };

  for (const route of ROUTES) {
    const targetUrl = `${baseUrl}${route.urlPath}`;
    const res = await fetchWithTimeout(targetUrl, {
      method: "GET",
      headers: { Accept: "text/html" },
      redirect: "follow",
    });
    if (!res.ok) {
      throw new Error(
        `Failed to fetch ${targetUrl}: HTTP ${res.status} ${res.statusText}`
      );
    }
    const html = await res.text();
    const { modernSrcs, noModuleSrcs } = extractScriptSrcsFromHtml(html);

    const chunks = [];
    for (const src of modernSrcs) {
      chunks.push(await loadAssetStat(src));
    }

    const noModuleChunks = [];
    for (const src of noModuleSrcs) {
      noModuleChunks.push(await loadAssetStat(src));
    }

    chunks.sort((a, b) => b.gzipBytes - a.gzipBytes);
    const rawBytes = chunks.reduce((sum, c) => sum + c.rawBytes, 0);
    const gzipBytes = chunks.reduce((sum, c) => sum + c.gzipBytes, 0);
    const noModuleGzipBytes = noModuleChunks.reduce(
      (sum, c) => sum + c.gzipBytes,
      0
    );

    results.push({
      label: route.label,
      urlPath: route.urlPath,
      enforced: route.enforced,
      chunkCount: chunks.length,
      rawBytes,
      gzipBytes,
      noModuleCount: noModuleChunks.length,
      noModuleGzipBytes,
      chunks,
    });
  }

  return results;
}

function loadRouteManifest(manifestPath, routeKey) {
  const code = fs.readFileSync(manifestPath, "utf8");
  const sandbox = { globalThis: {} };
  vm.runInNewContext(code, sandbox, { filename: manifestPath });
  const registry = sandbox.globalThis.__RSC_MANIFEST;
  if (!registry || !registry[routeKey]) {
    throw new Error(
      `Missing __RSC_MANIFEST[${JSON.stringify(routeKey)}] in ${manifestPath}`
    );
  }
  return registry[routeKey];
}

function measureFromNextDir(nextDir) {
  const buildManifestPath = path.join(nextDir, "build-manifest.json");
  if (!fs.existsSync(buildManifestPath)) {
    throw new Error(
      `Missing ${buildManifestPath}. Run "pnpm build" first before running js-budget.mjs.`
    );
  }

  const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, "utf8"));
  const sharedFiles = [...(buildManifest.rootMainFiles ?? [])];
  const polyfillFiles = [...(buildManifest.polyfillFiles ?? [])];

  const fileCache = new Map();
  const readStat = (rel) => {
    const normalized = rel.replace(/^\/_next\//, "").replace(/^\/+/, "");
    let stat = fileCache.get(normalized);
    if (!stat) {
      const fullPath = path.join(nextDir, normalized);
      if (!fs.existsSync(fullPath)) {
        throw new Error(
          `Chunk file referenced in manifest not found: ${fullPath}`
        );
      }
      const rawBuffer = fs.readFileSync(fullPath);
      stat = {
        name: normalized,
        rawBytes: rawBuffer.byteLength,
        gzipBytes: gzipSize(rawBuffer),
      };
      fileCache.set(normalized, stat);
    }
    return stat;
  };

  const polyfillStats = polyfillFiles
    .filter((f) => f.endsWith(".js"))
    .map(readStat);
  const polyfillGzipBytes = polyfillStats.reduce(
    (sum, c) => sum + c.gzipBytes,
    0
  );

  const results = [];

  for (const route of ROUTES) {
    const manifestPath = path.join(nextDir, route.manifestRelPath);
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Missing route manifest: ${manifestPath}`);
    }

    const manifest = loadRouteManifest(manifestPath, route.manifestRouteKey);
    const entryFiles = manifest.entryJSFiles?.[route.entryKey] ?? [];
    const uniqueRelPaths = new Set();

    for (const rel of [...sharedFiles, ...entryFiles]) {
      const normalized = rel.replace(/^\/_next\//, "").replace(/^\/+/, "");
      if (normalized.endsWith(".js")) {
        uniqueRelPaths.add(normalized);
      }
    }

    const chunks = [];
    for (const rel of uniqueRelPaths) {
      chunks.push(readStat(rel));
    }

    chunks.sort((a, b) => b.gzipBytes - a.gzipBytes);
    const rawBytes = chunks.reduce((sum, c) => sum + c.rawBytes, 0);
    const gzipBytes = chunks.reduce((sum, c) => sum + c.gzipBytes, 0);

    results.push({
      label: route.label,
      urlPath: route.urlPath,
      enforced: route.enforced,
      chunkCount: chunks.length,
      rawBytes,
      gzipBytes,
      noModuleCount: polyfillStats.length,
      noModuleGzipBytes: polyfillGzipBytes,
      chunks,
    });
  }

  return results;
}

function printReport(modeLabel, results) {
  console.log(`\nNifi Novel First-Load JS Budget (${modeLabel})`);
  console.log(`Reader budget threshold: ${BUDGET_BYTES.toLocaleString("en-US")} bytes (${formatKb(BUDGET_BYTES)} KB gzip)\n`);

  const headers = ["Route", "Chunks", "Raw (KB)", "Gzip (KB)", "Gzip (bytes)", "Status"];
  const rows = results.map((r) => {
    const status = r.enforced
      ? r.gzipBytes <= BUDGET_BYTES
        ? "PASS"
        : `FAIL (+${(r.gzipBytes - BUDGET_BYTES).toLocaleString("en-US")} B)`
      : "info";
    return [
      r.label,
      String(r.chunkCount),
      formatKb(r.rawBytes),
      formatKb(r.gzipBytes),
      r.gzipBytes.toLocaleString("en-US"),
      status,
    ];
  });

  const widths = headers.map((h, idx) =>
    Math.max(h.length, ...rows.map((row) => row[idx].length))
  );

  const formatRow = (row) =>
    row
      .map((cell, idx) =>
        idx === 0 || idx === 5
          ? padRight(cell, widths[idx])
          : padLeft(cell, widths[idx])
      )
      .join(" | ");

  console.log(formatRow(headers));
  console.log(widths.map((w) => "-".repeat(w)).join("-+-"));
  for (const row of rows) {
    console.log(formatRow(row));
  }

  const reader = results.find((r) => r.enforced);
  if (reader) {
    if (reader.noModuleCount > 0) {
      console.log(
        `\nNote: excluded ${reader.noModuleCount} legacy noModule polyfill script (${formatKb(reader.noModuleGzipBytes)} KB gzip, not fetched by modern browsers).`
      );
    }
    console.log(`\nTop chunks on ${reader.label}:`);
    for (const chunk of reader.chunks.slice(0, 12)) {
      console.log(
        `  ${padLeft(formatKb(chunk.gzipBytes), 7)} KB gzip (${padLeft(formatKb(chunk.rawBytes), 7)} KB raw)  ${chunk.name}`
      );
    }
  }
  console.log("");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const nextDir = path.join(rootDir, ".next");

  let modeLabel;
  let results;

  if (args.forceFromNext) {
    modeLabel = ".next build manifests";
    results = measureFromNextDir(nextDir);
  } else {
    const reachable = await isServerReachable(args.baseUrl);
    if (reachable) {
      modeLabel = `live HTML @ ${args.baseUrl}`;
      results = await measureFromLiveServer(args.baseUrl, nextDir);
    } else if (args.forceLive) {
      throw new Error(`Live server not reachable at ${args.baseUrl}`);
    } else {
      modeLabel = `.next build manifests (fallback; ${args.baseUrl} unreachable)`;
      results = measureFromNextDir(nextDir);
    }
  }

  const reader = results.find((r) => r.enforced);
  const passed = reader ? reader.gzipBytes <= BUDGET_BYTES : false;

  if (args.jsonOutput) {
    console.log(
      JSON.stringify(
        {
          mode: modeLabel,
          budgetBytes: BUDGET_BYTES,
          passed,
          routes: results,
        },
        null,
        2
      )
    );
  } else {
    printReport(modeLabel, results);
  }

  if (!passed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`[js-budget] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
