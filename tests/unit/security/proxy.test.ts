import type { CookieMethodsServer, CookieOptions } from "@supabase/ssr";
import {
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../../next.config";
import { config, proxy } from "@/proxy";
import { cspHeader, cspReportOnlyHeader } from "@/server/security/headers";

const { createServerClient, getClaims } = vi.hoisted(() => {
  const getClaims = vi.fn();
  const createServerClient = vi.fn<(
    url: string,
    key: string,
    options: { cookies: CookieMethodsServer; cookieOptions: CookieOptions },
  ) => { auth: { getClaims: typeof getClaims } }>(() => ({ auth: { getClaims } }));
  return { createServerClient, getClaims };
});
vi.mock("@supabase/ssr", () => ({ createServerClient }));

const origin = "https://nifi.example";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CSP_REPORT_ONLY", undefined);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "mock-publishable-key");
  getClaims.mockResolvedValue({ data: { claims: { sub: "user-id", aal: "aal2" } }, error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("security headers and route matching", () => {
  it.each([
    ["/", true],
    ["/truyen/mau", true],
    ["/truyen/mau/chuong-1", true],
    ["/moderation", true],
    ["/api/v1/health", false],
    ["/_next/static/app.js", false],
  ])(
    "serves static security headers on %s",
    async (path, matches) => {
      const url = origin + path;
      expect(unstable_doesMiddlewareMatch({ config, nextConfig, url })).toBe(matches);

      const { headers } = await unstable_getResponseFromNextConfig({ nextConfig, url });
      expect(nextConfig.poweredByHeader).toBe(false);
      expect(headers.get("Strict-Transport-Security")).toBe("max-age=63072000; includeSubDomains; preload");
      expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
      expect(headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
      expect(headers.get("X-Frame-Options")).toBe("DENY");
      expect(headers.has(cspHeader)).toBe(false);
      expect(headers.has(cspReportOnlyHeader)).toBe(false);
      expect(headers.has("Cache-Control")).toBe(false);
    },
  );

  it.each([
    "/me", "/studio/truyen", "/mod", "/admin/tai-khoan",
    "/dang-nhap", "/dang-ky", "/quen-mat-khau", "/dat-lai-mat-khau", "/xac-minh-mfa",
  ])("leaves the CSP for %s to the proxy", async (path) => {
    const url = origin + path;
    expect(unstable_doesMiddlewareMatch({ config, nextConfig, url })).toBe(true);
    const { headers } = await unstable_getResponseFromNextConfig({ nextConfig, url });
    expect(headers.has(cspHeader)).toBe(false);
    expect(headers.has(cspReportOnlyHeader)).toBe(false);
    expect(headers.get("X-Frame-Options")).toBe("DENY");
  });
});

describe("public novel slug redirects", () => {
  it("returns and caches a 301 while preserving the chapter and query", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([{ novels: { slug: "slug-moi" } }]));
    vi.stubGlobal("fetch", fetch);
    const response = await proxy(new NextRequest(origin + "/truyen/slug-cu/chuong-2?tab=binh-luan", { method: "HEAD" }));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(origin + "/truyen/slug-moi/chuong-2?tab=binh-luan");
    expect((await proxy(new NextRequest(origin + "/truyen/slug-cu"))).headers.get("location")).toBe(origin + "/truyen/slug-moi");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map(([url]) => [url.pathname, url.searchParams.get("slug") ?? url.searchParams.get("old_slug")]))
      .toEqual([["/rest/v1/novels", "eq.slug-cu"], ["/rest/v1/novel_slug_history", "eq.slug-cu"]]);
    expect(fetch.mock.calls[0][1].headers).toEqual({ apikey: "mock-publishable-key" });
    expect(response.headers.has("cache-control")).toBe(false);
    expect(response.headers.has(cspHeader)).toBe(false);
    expect(response.headers.has(cspReportOnlyHeader)).toBe(false);
    expect(getClaims).not.toHaveBeenCalled();
  });

  it("caches misses for five minutes and skips history for a current slug", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
    const fetch = vi.fn().mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([{ slug: "slug-khong-co" }]));
    vi.stubGlobal("fetch", fetch);
    const request = new NextRequest(origin + "/truyen/slug-khong-co");
    const first = await proxy(request);
    expect(first.headers.get("x-middleware-next")).toBe("1");
    const nonce = first.headers.get("x-middleware-request-x-nonce");
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(first.headers.get(cspHeader)).toContain(`'nonce-${nonce}' 'strict-dynamic'`);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    await proxy(request);
    expect(fetch).toHaveBeenCalledTimes(2);
    now.mockReturnValue(310_000);
    await proxy(request);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("falls through on timeout and retries on the next request", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetch = vi.fn().mockImplementationOnce((_url: URL, { signal }: RequestInit) =>
      new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true })),
    ).mockResolvedValueOnce(Response.json([{ slug: "slug-timeout" }]));
    vi.stubGlobal("fetch", fetch);
    const request = new NextRequest(origin + "/truyen/slug-timeout");
    expect((await proxy(request)).headers.get("x-middleware-next")).toBe("1");
    expect(timeout).toHaveBeenCalledWith(300);
    await proxy(request);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("proxy", () => {
  it("generates a unique nonce per request and forwards it to Next", async () => {
    async function nonceForRequest() {
      const response = await proxy(new NextRequest(origin + "/me", {
        headers: { "x-nonce": "client-value", "Content-Security-Policy": "default-src *" },
      }));
      const nonce = response.headers.get("x-middleware-request-x-nonce");
      const policy = response.headers.get(cspHeader);

      expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      expect(policy).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
      expect(policy).toContain(`style-src 'self' 'nonce-${nonce}'`);
      expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
      expect(response.headers.has(cspReportOnlyHeader)).toBe(false);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      return nonce;
    }

    expect(await nonceForRequest()).not.toBe(await nonceForRequest());
  });

  it.each([
    [undefined, cspHeader, cspReportOnlyHeader],
    ["1", cspReportOnlyHeader, cspHeader],
  ])("sets the public document's CSP with CSP_REPORT_ONLY=%j", async (mode, active, inactive) => {
    vi.stubEnv("CSP_REPORT_ONLY", mode);
    const response = await proxy(new NextRequest(origin + "/"));
    const nonce = response.headers.get("x-middleware-request-x-nonce");
    const policy = response.headers.get(active);

    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(policy).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(policy).toContain("http://127.0.0.1:54321");
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
    expect(response.headers.has(inactive)).toBe(false);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(getClaims).not.toHaveBeenCalled();
  });

  it("redirects an unauthenticated request to sign-in with a relative return path", async () => {
    getClaims.mockResolvedValueOnce({ data: null, error: { status: 401 } });
    const response = await proxy(new NextRequest(origin + "/admin/tai-khoan?tab=moi"));
    const location = new URL(response.headers.get("Location")!);
    expect(response.status).toBe(307);
    expect(location.origin + location.pathname).toBe(origin + "/dang-nhap");
    expect(location.searchParams.get("next")).toBe("/admin/tai-khoan?tab=moi");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each([
    { aal: "aal1", path: "/mod", redirect: "/xac-minh-mfa" },
    { aal: "aal2", path: "/admin/tai-khoan", redirect: null },
  ])("preserves refreshed cookies with $aal on $path", async ({ aal, path, redirect }) => {
    vi.stubEnv("NODE_ENV", "production");
    getClaims.mockImplementationOnce(async () => {
      const { cookies, cookieOptions } = createServerClient.mock.lastCall![2];
      expect(cookies.getAll()).toEqual([{ name: "sb-session", value: "expired" }]);
      expect(cookieOptions).toEqual({ httpOnly: true, sameSite: "lax", secure: true });
      await cookies.setAll!(
        [{ name: "sb-session", value: "refreshed", options: { ...cookieOptions, path: "/" } }],
        { "Cache-Control": "private, no-store", Pragma: "no-cache", Expires: "0" },
      );
      return { data: { claims: { sub: "user-id", aal } }, error: null };
    });

    const response = await proxy(new NextRequest(origin + path, {
      headers: { Cookie: "sb-session=expired" },
    }));
    expect(getClaims).toHaveBeenCalledOnce();
    expect(response.cookies.get("sb-session")).toMatchObject({
      value: "refreshed", httpOnly: true, secure: true, sameSite: "lax", path: "/",
    });
    expect(response.headers.get("Pragma")).toBe("no-cache");
    expect(response.headers.get("Expires")).toBe("0");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");

    if (redirect) {
      const location = new URL(response.headers.get("Location")!);
      expect(response.status).toBe(307);
      expect(location.pathname).toBe(redirect);
      expect(location.searchParams.get("next")).toBe(path);
    } else {
      expect(response.headers.has("Location")).toBe(false);
      expect(response.headers.get("x-middleware-request-cookie")).toBe("sb-session=refreshed");
    }
  });
});
