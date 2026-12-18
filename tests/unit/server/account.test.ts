import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as me } from "@/app/api/v1/me/route";
import { POST as signOutAll } from "@/app/api/v1/me/sign-out-all/route";
import { POST as signUp } from "@/app/api/v1/auth/sign-up/route";
import { POST as signIn } from "@/app/api/v1/auth/sign-in/route";
import { POST as signOut } from "@/app/api/v1/auth/sign-out/route";
import { POST as forgot } from "@/app/api/v1/auth/password/forgot/route";
import { POST as reset } from "@/app/api/v1/auth/password/reset/route";
import { GET as mfaStatus } from "@/app/api/v1/auth/mfa/route";
import { POST as enroll } from "@/app/api/v1/auth/mfa/enroll/route";
import { POST as challenge } from "@/app/api/v1/auth/mfa/challenge/route";
import { POST as verify } from "@/app/api/v1/auth/mfa/verify/route";
import { GET as callback } from "@/app/auth/callback/route";
import { GET as confirm } from "@/app/auth/confirm/route";
import { GET as oauth } from "@/app/auth/oauth/[provider]/route";
import { createServerSupabaseClient } from "@/lib/supabase/server";

vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => {},
}));

const origin = "https://nifi.example";
const userId = "80000000-0000-4000-8000-000000000001";
const factorId = "80000000-0000-4000-8000-000000000002";
const challengeId = "80000000-0000-4000-8000-000000000003";
const fakeSession = { access_token: "mock-session" };
const credentials = { email: "reader@example.test", password: "mock-password", captchaToken: "mock-captcha" };
const profile = {
  id: userId, username: "reader", display_name: "Bạn đọc", avatar_path: null,
  bio: null, public_favorites: true, created_at: "2026-12-08T00:00:00Z",
};
const settings = {
  reader: { fontSize: 20 }, voice: {}, notify: {}, show_mature: false, updated_at: "2026-12-08T00:00:00Z",
};
const factor = { id: factorId, factor_type: "totp", status: "verified", friendly_name: "Máy cá nhân" };

function success<Data>(data: Data) {
  return { data, error: null };
}

function mockClient() {
  return {
    auth: {
      getClaims: vi.fn().mockResolvedValue(success({ claims: { sub: userId, aal: "aal1" } })),
      signUp: vi.fn().mockResolvedValue(success({ session: null })),
      signInWithPassword: vi.fn().mockResolvedValue(success({ session: fakeSession })),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue(success({})),
      verifyOtp: vi.fn().mockResolvedValue(success({ session: fakeSession })),
      updateUser: vi.fn().mockResolvedValue(success({})),
      signInWithOAuth: vi.fn().mockResolvedValue(success({ url: "https://auth.example/auth/v1/authorize" })),
      exchangeCodeForSession: vi.fn().mockResolvedValue(success({ session: fakeSession })),
      mfa: {
        listFactors: vi.fn().mockResolvedValue(success({ all: [factor] })),
        enroll: vi.fn().mockResolvedValue(success({
          id: factorId, totp: { qr_code: "qr", secret: "mock-totp", uri: "otpauth://totp/mock" },
        })),
        challenge: vi.fn().mockResolvedValue(success({ id: challengeId, expires_at: 123456 })),
        verify: vi.fn().mockResolvedValue(success({ access_token: "mock-mfa-session" })),
      },
    },
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => {
          if (table === "user_roles") return Promise.resolve(success([{ role: "moderator" }]));
          return { single: vi.fn().mockResolvedValue(success(table === "profiles" ? profile : settings)) };
        }),
      })),
    })),
  };
}

let client: ReturnType<typeof mockClient>;

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", origin);
  client = mockClient();
  vi.mocked(createServerSupabaseClient).mockResolvedValue(
    client as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>,
  );
});

afterEach(() => vi.unstubAllEnvs());

function get(path: string, params?: Record<string, string>) {
  const url = new URL(path, "https://internal.example");
  url.search = new URLSearchParams(params).toString();
  return new NextRequest(url);
}

function post(input?: unknown, requestOrigin = origin) {
  return new NextRequest(origin + "/api/v1/test", {
    method: "POST",
    headers: { Origin: requestOrigin, "Content-Type": "application/json" },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
}

describe("email and password routes", () => {
  it("passes the CAPTCHA on signup and uses the same response for an existing address", async () => {
    const first = await signUp(post(credentials), {});
    client.auth.signUp.mockResolvedValueOnce({ error: { code: "user_already_exists", status: 422 } });
    const second = await signUp(post(credentials), {});
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await first.json()).toEqual(await second.json());
    expect(client.auth.signUp).toHaveBeenCalledWith({
      email: credentials.email,
      password: credentials.password,
      options: { captchaToken: credentials.captchaToken, emailRedirectTo: origin + "/auth/confirm" },
    });
  });

  it("reports input errors on signup that do not depend on the address existing", async () => {
    for (const code of ["weak_password", "email_address_invalid"]) {
      client.auth.signUp.mockResolvedValueOnce({ error: { code, status: 422 } });
      const response = await signUp(post(credentials), {});
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
    }
  });

  it("logs in on the server and gives the same problem for rejected credentials", async () => {
    const response = await signIn(post(credentials), {});
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(client.auth.signInWithPassword).toHaveBeenCalledWith({
      email: credentials.email, password: credentials.password, options: { captchaToken: credentials.captchaToken },
    });
    for (const code of ["invalid_credentials", "email_not_confirmed", "user_not_found"]) {
      client.auth.signInWithPassword.mockResolvedValueOnce({ error: { code, status: 400 } });
      const rejected = await signIn(post(credentials), {});
      expect(rejected.status).toBe(401);
      expect(await rejected.json()).toMatchObject({
        code: "UNAUTHENTICATED", detail: "Không thể đăng nhập bằng thông tin đã nhập.",
      });
    }
  });

  it("rejects foreign origins before performing a local sign-out", async () => {
    expect((await signOut(post(undefined, "https://other.example"), {})).status).toBe(403);
    expect(client.auth.signOut).not.toHaveBeenCalled();
    expect((await signOut(post(), {})).status).toBe(200);
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("forwards CAPTCHA and returns the same recovery response for a throttled or unknown address", async () => {
    const input = { email: credentials.email, captchaToken: credentials.captchaToken };
    for (const error of [null, { status: 429 }, { status: 404 }]) {
      client.auth.resetPasswordForEmail.mockResolvedValueOnce({ error });
      const response = await forgot(post(input), {});
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    }
    expect(client.auth.resetPasswordForEmail).toHaveBeenCalledWith(input.email, {
      captchaToken: input.captchaToken, redirectTo: origin + "/auth/confirm",
    });
    expect((await forgot(post({ email: "bad-email" }), {})).status).toBe(400);
  });

  it("consumes a recovery OTP, updates the password, then revokes other sessions", async () => {
    const response = await reset(post({ tokenHash: "mock-recovery", password: credentials.password }), {});
    expect(response.status).toBe(200);
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "mock-recovery" });
    expect(client.auth.updateUser).toHaveBeenCalledWith({ password: credentials.password });
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(client.auth.verifyOtp).toHaveBeenCalledBefore(client.auth.updateUser);
    expect(client.auth.updateUser).toHaveBeenCalledBefore(client.auth.signOut);
  });

  it("rejects a missing or expired recovery token without changing the password", async () => {
    expect((await reset(post({ password: credentials.password }), {})).status).toBe(400);
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
    client.auth.verifyOtp.mockResolvedValueOnce({ error: { status: 403, code: "otp_expired" } });
    expect((await reset(post({ tokenHash: "expired", password: credentials.password }), {})).status).toBe(400);
    expect(client.auth.updateUser).not.toHaveBeenCalled();
    expect(client.auth.signOut).not.toHaveBeenCalled();
  });
});

describe("auth redirects", () => {
  it.each([
    "https://evil.example", "//evil.example", "/\\evil.example", "/%5cevil.example",
    "/%2f/evil.example", "/somewhere/..//evil.example", "/\n/evil.example",
  ])("keeps callback redirect %j on the configured origin", async (next) => {
    const response = await callback(get("/auth/callback", { code: "mock-code", next }), {});
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(origin + "/");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("exchanges a PKCE code and preserves a local destination", async () => {
    const response = await callback(get("/auth/callback", { code: "mock-code", next: "/me?tab=1#profile" }), {});
    expect(client.auth.exchangeCodeForSession).toHaveBeenCalledWith("mock-code");
    expect(response.headers.get("location")).toBe(origin + "/me?tab=1#profile");
  });

  it("handles a rejected PKCE code without relaying provider details", async () => {
    client.auth.exchangeCodeForSession.mockResolvedValueOnce({ error: { message: "raw provider details" } });
    const response = await callback(get("/auth/callback", { code: "bad" }), {});
    expect(response.headers.get("location")).toBe(origin + "/dang-nhap?authError=invalid_link");
  });

  it("starts OAuth for Google and rejects other providers", async () => {
    const request = get("/auth/oauth/google", { next: "//evil.example" });
    expect((await oauth(request, { params: Promise.resolve({ provider: "github" }) })).status).toBe(404);
    expect(client.auth.signInWithOAuth).not.toHaveBeenCalled();
    const response = await oauth(request, { params: Promise.resolve({ provider: "google" }) });
    expect(response.headers.get("location")).toBe("https://auth.example/auth/v1/authorize");
    expect(client.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google", options: { redirectTo: origin + "/auth/callback?next=%2F", skipBrowserRedirect: true },
    });
  });

  it("verifies email and revalidates the redirect destination", async () => {
    const response = await confirm(get("/auth/confirm", { token_hash: "verify-me", type: "email", next: "//evil.example" }), {});
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "verify-me", type: "email" });
    expect(createServerSupabaseClient).toHaveBeenLastCalledWith({ readOnly: true });
    expect(response.headers.get("location")).toBe(origin + "/dang-nhap?next=%2F");
  });

  it("keeps the recovery token in a fragment until the reset form submits", async () => {
    const response = await confirm(get("/auth/confirm", { token_hash: "recover-me", type: "recovery" }), {});
    expect(response.headers.get("location")).toBe(origin + "/dat-lai-mat-khau#tokenHash=recover-me");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("account and MFA", () => {
  it("rejects an anonymous account read with an RFC 9457 problem and no data queries", async () => {
    client.auth.getClaims.mockResolvedValueOnce(success(null));
    const response = await me(get("/api/v1/me"), {});
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("reads profile and settings with the verified actor and returns camelCase", async () => {
    const response = await me(get("/api/v1/me"), {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      profile: {
        id: userId, username: "reader", displayName: "Bạn đọc", avatarPath: null,
        bio: null, publicFavorites: true, createdAt: profile.created_at,
      },
      settings: { reader: settings.reader, voice: {}, notify: {}, showMature: false, updatedAt: settings.updated_at },
      aal: "aal1", roles: ["moderator"],
    });
  });

  it("requires a verified user to sign out all sessions", async () => {
    client.auth.getClaims.mockResolvedValueOnce(success(null));
    expect((await signOutAll(post(), {})).status).toBe(401);
    expect(client.auth.signOut).not.toHaveBeenCalled();
    expect((await signOutAll(post(), {})).status).toBe(200);
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });

  it("checks auth before listing factors and only returns factor metadata", async () => {
    client.auth.getClaims.mockResolvedValueOnce(success(null));
    expect((await mfaStatus(get("/api/v1/auth/mfa"), {})).status).toBe(401);
    expect(client.auth.mfa.listFactors).not.toHaveBeenCalled();
    const response = await mfaStatus(get("/api/v1/auth/mfa"), {});
    expect(await response.json()).toEqual({
      aal: "aal1", factors: [{ id: factorId, friendlyName: "Máy cá nhân", status: "verified" }],
    });
  });

  it("enrolls a first TOTP factor and requires aal2 to enroll another", async () => {
    expect((await enroll(post(), {})).status).toBe(403);
    expect(client.auth.mfa.enroll).not.toHaveBeenCalled();
    client.auth.mfa.listFactors.mockResolvedValueOnce(success({ all: [] }));
    const response = await enroll(post(), {});
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      factorId, qrCode: "qr", secret: "mock-totp", uri: "otpauth://totp/mock",
    });
  });

  it("challenges a TOTP factor and rejects malformed IDs", async () => {
    expect((await challenge(post({ factorId: "bad" }), {})).status).toBe(400);
    expect(client.auth.mfa.challenge).not.toHaveBeenCalled();
    const response = await challenge(post({ factorId }), {});
    expect(await response.json()).toEqual({ challengeId, expiresAt: 123456 });
  });

  it("verifies a challenge without returning the refreshed session", async () => {
    const input = { factorId, challengeId, code: "000123" };
    expect((await verify(post({ ...input, code: "123" }), {})).status).toBe(400);
    expect(client.auth.mfa.verify).not.toHaveBeenCalled();
    const response = await verify(post(input), {});
    expect(await response.json()).toEqual({ aal: "aal2" });
    expect(client.auth.mfa.verify).toHaveBeenCalledWith(input);
  });

  it("rejects verification of an unverified factor at aal1 if another is already verified", async () => {
    client.auth.mfa.listFactors.mockResolvedValueOnce(success({
      all: [{ ...factor, id: challengeId }, { ...factor, status: "unverified" }],
    }));
    const response = await verify(post({ factorId, challengeId, code: "123456" }), {});
    expect(response.status).toBe(403);
    expect(client.auth.mfa.verify).not.toHaveBeenCalled();
  });
});
