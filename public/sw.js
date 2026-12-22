// @ts-check
"use strict";

/**
 * Nifi Novel Service Worker (hand-written, zero external dependencies).
 *
 * Rules:
 * - Same-origin GET requests only.
 * - `/_next/static/*`: cache-first with capped runtime cache; `/ngoai-tuyen` build assets
 *   live in a separate atomic shell cache never trimmed by the static cap.
 * - Navigation to `/ngoai-tuyen`: network-first; on success atomically refresh HTML + JS/CSS/fonts
 *   in a new shell cache; on network failure serve cached `/ngoai-tuyen`.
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
const CSS_URL_RE = /url\(\s*(?:(["'])([^"']+)\1|([^)\s]+))\s*\)/g;

let shellSeq = 0;
let activeShellRefresh = null;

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

function extractCssStaticUrls(cssText, cssUrl) {
  const urls = new Set();
  let match;
  CSS_URL_RE.lastIndex = 0;
  while ((match = CSS_URL_RE.exec(cssText)) !== null) {
    const raw = (match[2] || match[3] || "").trim();
    if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) continue;
    try {
      const resolved = new URL(raw, cssUrl);
      if (
        resolved.origin === self.location.origin &&
        resolved.pathname.startsWith("/_next/static/") &&
        !NEVER_CACHE_RE.test(resolved.pathname)
      ) {
        urls.add(resolved.href);
      }
    } catch {
      // Ignore malformed CSS url().
    }
  }
  return urls;
}

async function findLatestShellCacheName() {
  const names = await caches.keys();
  const shellNames = names
    .filter((name) => name.startsWith(SHELL_CACHE_PREFIX))
    .sort();
  return shellNames.length > 0 ? shellNames[shellNames.length - 1] : null;
}

async function deleteOtherShellCaches(keepName) {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== keepName)
      .map((name) => caches.delete(name))
  );
}

/**
 * Atomically fetches `/ngoai-tuyen` HTML (credentials: "omit") and all its JS/CSS/font
 * assets into a fresh shell cache. Only deletes old shell caches once the new set is complete.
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

  shellSeq += 1;
  const nextCacheName =
    SHELL_CACHE_PREFIX +
    String(Date.now()).padStart(14, "0") +
    "-" +
    String(shellSeq).padStart(4, "0");

  const nextCache = await caches.open(nextCacheName);
  try {
    await nextCache.put(offlineUrl, htmlResponse);

    const cssAssets = [];
    await Promise.all(
      Array.from(assetUrls).map(async (assetUrl) => {
        const assetRes = await fetch(assetUrl, {
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
        });
        if (!isCacheableResponse(assetRes)) {
          throw new Error("Offline shell asset not cacheable: " + assetUrl);
        }
        const pathname = new URL(assetUrl).pathname;
        if (pathname.endsWith(".css")) {
          const cssText = await assetRes.clone().text();
          cssAssets.push({ url: assetUrl, text: cssText });
        }
        await nextCache.put(assetUrl, assetRes);
      })
    );

    const fontAndMediaUrls = new Set();
    for (const css of cssAssets) {
      for (const nestedUrl of extractCssStaticUrls(css.text, css.url)) {
        if (!assetUrls.has(nestedUrl)) {
          fontAndMediaUrls.add(nestedUrl);
        }
      }
    }

    await Promise.all(
      Array.from(fontAndMediaUrls).map(async (nestedUrl) => {
        const nestedRes = await fetch(nestedUrl, {
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
        });
        if (!isCacheableResponse(nestedRes)) {
          return;
        }
        await nextCache.put(nestedUrl, nestedRes);
      })
    );

    await deleteOtherShellCaches(nextCacheName);
  } catch (error) {
    await caches.delete(nextCacheName);
    throw error;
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
    const shellCache = await caches.open(latestShellName);
    const shellHit = await shellCache.match(assetKey);
    if (shellHit) return shellHit;
  }

  const staticCache = await caches.open(STATIC_CACHE);
  const staticHit = await staticCache.match(assetKey);
  if (staticHit) return staticHit;

  const networkResponse = await fetch(request);
  if (isCacheableResponse(networkResponse)) {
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
      const shellCache = await caches.open(latestShellName);
      const cached = await shellCache.match(getOfflineUrl());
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

      const latestShell = await findLatestShellCacheName();
      const allNames = await caches.keys();
      await Promise.all(
        allNames
          .filter((name) => name !== STATIC_CACHE && name !== latestShell)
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
