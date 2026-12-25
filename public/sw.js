// @ts-check
"use strict";

/**
 * Nifi Novel Service Worker (hand-written, zero external dependencies).
 *
 * Rules:
 * - Same-origin GET requests only.
 * - `/_next/static/*`: cache-first with capped runtime cache; `/ngoai-tuyen` build assets
 *   live in a separate atomic shell cache never trimmed by the static cap.
 * - Navigation to `/ngoai-tuyen`: network-first; on success atomically refresh HTML + HTML-referenced
 *   static assets into a new shell cache (writing HTML last as commit marker); on network failure
 *   serve the latest complete cached `/ngoai-tuyen`.
 * - Other navigations: network-only; on network failure redirect (302) to `/ngoai-tuyen`.
 * - NEVER cache `/api/*`, `/me`, `/studio`, `/mod`, `/admin`, `/auth`, auth pages, or other HTML.
 * - Emergency kill switch: flip `SW_DISABLED = true` to purge all caches and unregister.
 */

const SW_DISABLED = false;
const CACHE_VERSION = "v1";
const STATIC_CACHE = "nifi-static-" + CACHE_VERSION;
const SHELL_CACHE_PREFIX = "nifi-offline-shell-" + CACHE_VERSION + "-";
const OFFLINE_PATH = "/ngoai-tuyen";
const MAX_STATIC_ENTRIES = 120;

const NEVER_CACHE_RE =
  /^\/(?:api|auth|me|studio|mod|admin|dang-nhap|dang-ky|quen-mat-khau|dat-lai-mat-khau|xac-minh-mfa)(?:\/|$)/i;
const STATIC_ASSET_RE = /\/_next\/static\/[^\s"'`<>\\)]+/g;

let shellSeq = 0;
let activeShellRefresh = null;
let inProgressShellCacheName = null;

function isCacheableResponse(response) {
  return (
    Boolean(response) &&
    response.ok &&
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected
  );
}

function getOfflineUrl() {
  return new URL(OFFLINE_PATH, self.location.origin).href;
}

function extractHtmlStaticUrls(htmlText) {
  const urls = new Set();
  const normalized = htmlText.replace(/\\\//g, "/");
  let match;
  STATIC_ASSET_RE.lastIndex = 0;
  while ((match = STATIC_ASSET_RE.exec(normalized)) !== null) {
    const raw = match[0].replace(/[;,]+$/, "");
    if (!raw || raw.includes("&quot;") || raw.includes("\\u")) continue;
    try {
      const resolved = new URL(raw, self.location.origin);
      if (
        resolved.origin === self.location.origin &&
        resolved.pathname.startsWith("/_next/static/") &&
        !NEVER_CACHE_RE.test(resolved.pathname)
      ) {
        urls.add(resolved.href);
      }
    } catch {
      // Ignore malformed asset reference.
    }
  }
  return urls;
}

async function findLatestShellCacheName() {
  const offlineUrl = getOfflineUrl();
  const names = await caches.keys();
  const shellNames = names
    .filter((name) => name.startsWith(SHELL_CACHE_PREFIX))
    .sort();
  for (let i = shellNames.length - 1; i >= 0; i -= 1) {
    const name = shellNames[i];
    if (name === inProgressShellCacheName) continue;
    const htmlHit = await caches.match(offlineUrl, { cacheName: name });
    if (htmlHit) return name;
  }
  return null;
}

async function deleteOtherShellCaches(keepName) {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter(
        (name) =>
          name.startsWith(SHELL_CACHE_PREFIX) &&
          name !== keepName &&
          name !== inProgressShellCacheName
      )
      .map((name) => caches.delete(name))
  );
}

async function resolveShellAssetResponse(assetUrl, previousShellName) {
  if (previousShellName) {
    const fromPreviousShell = await caches.match(assetUrl, {
      cacheName: previousShellName,
    });
    if (fromPreviousShell && isCacheableResponse(fromPreviousShell)) {
      return fromPreviousShell;
    }
  }

  const fromStatic = await caches.match(assetUrl, { cacheName: STATIC_CACHE });
  if (fromStatic && isCacheableResponse(fromStatic)) {
    return fromStatic;
  }

  const assetRes = await fetch(assetUrl, {
    credentials: "omit",
    redirect: "error",
  });
  if (!isCacheableResponse(assetRes)) {
    throw new Error("Offline shell asset not cacheable: " + assetUrl);
  }
  return assetRes;
}

/**
 * Atomically fetches `/ngoai-tuyen` HTML (credentials: "omit", cache: "no-store") and
 * caches only static assets referenced in the HTML (reusing existing cached hashed assets
 * when available). Writes the HTML last so incomplete caches are never treated as ready,
 * and deletes older/incomplete shell caches only after commit succeeds.
 */
async function performOfflineShellRefresh() {
  const offlineUrl = getOfflineUrl();
  const htmlResponse = await fetch(offlineUrl, {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!isCacheableResponse(htmlResponse)) {
    throw new Error("Offline shell HTML is not cacheable");
  }
  const contentType = htmlResponse.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    throw new Error("Offline shell response is not HTML");
  }

  const htmlText = await htmlResponse.clone().text();
  const assetUrls = extractHtmlStaticUrls(htmlText);
  const previousShellName = await findLatestShellCacheName();

  shellSeq += 1;
  const nextCacheName =
    SHELL_CACHE_PREFIX +
    String(Date.now()).padStart(14, "0") +
    "-" +
    String(shellSeq).padStart(4, "0");

  inProgressShellCacheName = nextCacheName;
  try {
    const nextCache = await caches.open(nextCacheName);

    await Promise.all(
      Array.from(assetUrls).map(async (assetUrl) => {
        const assetRes = await resolveShellAssetResponse(
          assetUrl,
          previousShellName
        );
        await nextCache.put(assetUrl, assetRes);
      })
    );

    // Commit marker: write HTML last after all referenced assets are stored.
    await nextCache.put(offlineUrl, htmlResponse);
    inProgressShellCacheName = null;

    await deleteOtherShellCaches(nextCacheName);
  } catch (error) {
    if (inProgressShellCacheName === nextCacheName) {
      inProgressShellCacheName = null;
    }
    await caches.delete(nextCacheName);
    throw error;
  } finally {
    if (inProgressShellCacheName === nextCacheName) {
      inProgressShellCacheName = null;
    }
  }
}

function refreshOfflineShell() {
  if (!activeShellRefresh) {
    activeShellRefresh = performOfflineShellRefresh()
      .catch(() => {
        // Keep previous complete shell cache intact on transient errors.
      })
      .finally(() => {
        activeShellRefresh = null;
      });
  }
  return activeShellRefresh;
}

async function trimStaticCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_STATIC_ENTRIES) return;
  const excess = keys.length - MAX_STATIC_ENTRIES;
  for (let i = 0; i < excess; i += 1) {
    await cache.delete(keys[i]);
  }
}

async function handleStaticAsset(request) {
  const assetKey = request.url;
  const latestShellName = await findLatestShellCacheName();
  if (latestShellName) {
    const shellHit = await caches.match(assetKey, {
      cacheName: latestShellName,
    });
    if (shellHit) return shellHit;
  }

  const staticHit = await caches.match(assetKey, { cacheName: STATIC_CACHE });
  if (staticHit) return staticHit;

  const networkResponse = await fetch(request);
  if (isCacheableResponse(networkResponse)) {
    const staticCache = await caches.open(STATIC_CACHE);
    await staticCache.put(assetKey, networkResponse.clone());
    await trimStaticCache(staticCache);
  }
  return networkResponse;
}

async function handleOfflinePageNavigation(event, request) {
  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      event.waitUntil(refreshOfflineShell());
    }
    return networkResponse;
  } catch {
    const latestShellName = await findLatestShellCacheName();
    if (latestShellName) {
      const cached = await caches.match(getOfflineUrl(), {
        cacheName: latestShellName,
      });
      if (cached) return cached;
    }
    return new Response("Offline", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function handleOtherNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    return Response.redirect(getOfflineUrl(), 302);
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  if (SW_DISABLED) return;
  event.waitUntil(refreshOfflineShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (SW_DISABLED) {
        const allNames = await caches.keys();
        await Promise.all(allNames.map((name) => caches.delete(name)));
        await self.registration.unregister();
        return;
      }

      if (activeShellRefresh) {
        await activeShellRefresh;
      }

      const activeWrite = inProgressShellCacheName;
      const allNames = await caches.keys();
      const latestShell = await findLatestShellCacheName();
      await Promise.all(
        allNames
          .filter(
            (name) =>
              name !== STATIC_CACHE &&
              name !== latestShell &&
              name !== activeWrite &&
              name !== inProgressShellCacheName
          )
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  if (SW_DISABLED) return;
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (
    url.pathname.startsWith("/_next/static/") &&
    !NEVER_CACHE_RE.test(url.pathname)
  ) {
    event.respondWith(handleStaticAsset(request));
    return;
  }

  if (request.mode === "navigate") {
    if (
      url.pathname === OFFLINE_PATH ||
      url.pathname === OFFLINE_PATH + "/"
    ) {
      event.respondWith(handleOfflinePageNavigation(event, request));
      return;
    }
    event.respondWith(handleOtherNavigation(request));
  }
});
