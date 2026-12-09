import { NextResponse } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const { cookies } = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => ({ cookies }));
// connection() needs a request scope; the cookie behaviour under test does not.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["development", "production"])("sets HttpOnly session cookies in %s", async (nodeEnv) => {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://nifi.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-publishable-key");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    user: { id: "8c47e127-9e2b-499f-8e7e-3396b99fb5dd" },
  })));
  const response = new NextResponse();
  cookies.mockResolvedValue(response.cookies);

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword({ email: "reader@nifi.example", password: "test-password" });

  expect(error).toBeNull();
  const setCookies = response.headers.getSetCookie();
  expect(setCookies.length).toBeGreaterThan(0);
  for (const cookie of setCookies) {
    expect(cookie).toMatch(/;\s*HttpOnly(?:;|$)/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax(?:;|$)/i);
    expect(/;\s*Secure(?:;|$)/i.test(cookie)).toBe(nodeEnv === "production");
  }
});

it.each([
  ["https://nifinovel.example", true],
  ["http://localhost:3100", false],
  ["http://127.0.0.1:3000", false],
  ["http://nifinovel.example", true],
  [undefined, true],
])("production cookies with APP_ORIGIN=%s are Secure=%s", async (origin, secure) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_ORIGIN", origin);
  const { sessionCookieOptions } = await import("@/lib/supabase/cookie-options");
  expect(sessionCookieOptions()).toEqual({ httpOnly: true, sameSite: "lax", secure });
});
