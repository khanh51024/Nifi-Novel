import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/env";
import { novelSlugSchema } from "@/lib/contracts/catalog";
import { sessionCookieOptions } from "@/lib/supabase/cookie-options";
import { accountPaths } from "@/lib/contracts/account";
import { createNoncePolicy, getCspResponseHeader } from "@/server/security/csp";
import { cspHeader, cspReportOnlyHeader } from "@/server/security/headers";

const sessionPath = /^\/(?:me|studio|mod|admin|dang-nhap|dang-ky|quen-mat-khau|dat-lai-mat-khau|xac-minh-mfa)(?:\/|$)/i;

function nonceRequestHeaders(request: NextRequest, nonce: string, policy: string) {
  const headers = new Headers(request.headers);
  // Next reads the request CSP even when the browser receives Report-Only.
  headers.set(cspHeader, policy);
  headers.delete(cspReportOnlyHeader);
  headers.set("x-nonce", nonce);
  return headers;
}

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
    if (match && novelSlugSchema.safeParse(match[1]).success) {
      const target = await lookupPublicSlug(match[1]);
      if (target) {
        const destination = request.nextUrl.clone();
        destination.pathname = `/truyen/${target}${match[2] ?? ""}`;
        return NextResponse.redirect(destination, 301);
      }
    }
  }

  const { nonce, policy } = createNoncePolicy();
  const policyHeader = getCspResponseHeader();
  if (!sessionPath.test(pathname)) {
    const response = NextResponse.next({ request: { headers: nonceRequestHeaders(request, nonce, policy) } });
    response.headers.set(policyHeader, policy);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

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

  const response = destination
    ? NextResponse.redirect(destination)
    : NextResponse.next({ request: { headers: nonceRequestHeaders(request, nonce, policy) } });
  for (const { name, value, options } of responseCookies) response.cookies.set(name, value, options);
  responseHeaders.forEach((value, name) => response.headers.set(name, value));
  response.headers.set(policyHeader, policy);
  return response;
}

export const config = {
  // App Router documents, including 404s, contain executable inline Flight scripts.
  matcher: [
    "/((?!(?:api|auth|_next|_vercel)(?:/|$)|(?:favicon\\.ico|file\\.svg|globe\\.svg|next\\.svg|vercel\\.svg|window\\.svg|sw\\.js)$).*)",
  ],
};
