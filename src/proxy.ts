import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/env";
import { novelSlugSchema } from "@/lib/contracts/catalog";
import { sessionCookieOptions } from "@/lib/supabase/cookie-options";
import { accountPaths } from "@/lib/contracts/account";
import { createNoncePolicy } from "@/server/security/csp";
import { cspReportOnlyHeader } from "@/server/security/headers";

const slugRedirectCache = new Map<string, { target: string | null; expiresAt: number }>();
const slugCacheTtl = 5 * 60 * 1000;
const slugCacheLimit = 1000;

async function lookupPublicSlug(slug: string): Promise<string | null> {
  const cached = slugRedirectCache.get(slug);
  if (cached && cached.expiresAt > Date.now()) return cached.target;
  slugRedirectCache.delete(slug);

  try {
    const env = getPublicEnv();
    const signal = AbortSignal.timeout(300);
    const headers = { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
    const restUrl = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/";
    async function read(table: string, select: string, column: string): Promise<unknown[]> {
      const url = new URL(table, restUrl);
      url.search = new URLSearchParams({ select, [column]: `eq.${slug}`, limit: "1" }).toString();
      const response = await fetch(url, { headers, signal });
      if (!response.ok) throw new Error("Public slug lookup failed");
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) throw new Error("Invalid public slug response");
      return rows;
    }

    let target = null;
    const current = await read("novels", "slug", "slug");
    if (current.length === 0) {
      const [history] = await read("novel_slug_history", "novels(slug)", "old_slug") as
        { novels: { slug: unknown } | null }[];
      const parsed = novelSlugSchema.safeParse(history?.novels?.slug);
      if (parsed.success && parsed.data !== slug) target = parsed.data;
    }

    if (!slugRedirectCache.has(slug) && slugRedirectCache.size >= slugCacheLimit) {
      const oldest = slugRedirectCache.keys().next();
      if (!oldest.done) slugRedirectCache.delete(oldest.value);
    }
    slugRedirectCache.set(slug, { target, expiresAt: Date.now() + slugCacheTtl });
    return target;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (/^\/truyen\//i.test(pathname)) {
    const match = /^\/truyen\/([a-z0-9-]{1,120})(\/chuong-[1-9]\d*)?\/?$/i.exec(pathname);
    if (!match || !novelSlugSchema.safeParse(match[1]).success) return NextResponse.next();
    const target = await lookupPublicSlug(match[1]);
    if (!target) return NextResponse.next();
    const destination = request.nextUrl.clone();
    destination.pathname = `/truyen/${target}${match[2] ?? ""}`;
    return NextResponse.redirect(destination, 301);
  }
  const { nonce, policy } = createNoncePolicy();
  const responseCookies: Parameters<SetAllCookies>[0] = [];
  const responseHeaders = new Headers({ "Cache-Control": "private, no-store" });
  const env = getPublicEnv();
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        responseCookies.push(...cookiesToSet);
        for (const [name, value] of Object.entries(headers ?? {})) responseHeaders.set(name, value);
      },
    },
  });
  const { data, error } = await supabase.auth.getClaims();

  let destination: URL | undefined;
  // API handlers still verify the session, assurance level, and role.
  if (/^\/(?:mod|admin)(?:\/|$)/i.test(pathname)) {
    const claims = error ? undefined : data?.claims;
    if (!claims?.sub) {
      destination = new URL(accountPaths.signIn, request.url);
    } else if (claims.aal !== "aal2") {
      destination = new URL("/xac-minh-mfa", request.url);
    }
    destination?.searchParams.set("next", pathname + search);
  }

  const requestHeaders = new Headers(request.headers);
  // Next reads the request CSP to attach the nonce during dynamic rendering.
  requestHeaders.set("Content-Security-Policy", policy);
  requestHeaders.set("x-nonce", nonce);

  const response = destination
    ? NextResponse.redirect(destination)
    : NextResponse.next({ request: { headers: requestHeaders } });
  for (const { name, value, options } of responseCookies) response.cookies.set(name, value, options);
  responseHeaders.forEach((value, name) => response.headers.set(name, value));
  response.headers.set(cspReportOnlyHeader, policy);
  return response;
}

export const config = {
  // Route groups are absent from the URL, so match each auth page by its public path.
  matcher: [
    "/truyen/:slug",
    "/truyen/:slug/:chapter",
    "/me/:path*",
    "/studio/:path*",
    "/mod/:path*",
    "/admin/:path*",
    "/dang-nhap/:path*",
    "/dang-ky/:path*",
    "/quen-mat-khau/:path*",
    "/dat-lai-mat-khau/:path*",
    "/xac-minh-mfa/:path*",
  ],
};
