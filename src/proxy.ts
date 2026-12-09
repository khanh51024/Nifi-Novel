import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/env";
import { sessionCookieOptions } from "@/lib/supabase/cookie-options";
import { accountPaths } from "@/lib/contracts/account";
import { createNoncePolicy } from "@/server/security/csp";
import { cspReportOnlyHeader } from "@/server/security/headers";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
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
