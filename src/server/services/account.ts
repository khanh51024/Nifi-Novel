import "server-only";

import type { AuthError } from "@supabase/supabase-js";
import { z } from "zod";
import { appOriginSchema } from "@/env";
import {
  accountPaths,
  type ForgotPasswordRequest,
  type MeResponse,
  type MfaChallengeResponse,
  type MfaEnrollResponse,
  type MfaStatusResponse,
  type MfaVerifyRequest,
  type ResetPasswordRequest,
  type SignInRequest,
  type SignUpRequest,
} from "@/lib/contracts/account";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Actor } from "@/server/auth/get-actor";
import { ApiProblem } from "@/server/http/errors";

const profileSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  display_name: z.string(),
  bio: z.string().nullable(),
  avatar_path: z.string().nullable(),
  public_favorites: z.boolean(),
  created_at: z.string(),
});
const settingsSchema = z.object({
  reader: z.record(z.string(), z.unknown()),
  voice: z.record(z.string(), z.unknown()),
  notify: z.record(z.string(), z.unknown()),
  show_mature: z.boolean(),
  updated_at: z.string(),
});

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

export const accountOk = { ok: true } as const;

export async function readAccountInput<Schema extends z.ZodType>(request: Request, schema: Schema) {
  const body: unknown = await request.json().catch(() => {
    throw new ApiProblem("VALIDATION_FAILED");
  });
  return schema.parse(body);
}

function appOrigin() {
  const result = appOriginSchema.safeParse(
    process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined),
  );
  if (!result.success) throw new ApiProblem("INTERNAL");
  return result.data;
}

export function accountDestination(next: string | null): URL {
  const origin = appOrigin();
  const fallback = new URL("/", origin);
  if (!next?.startsWith("/") || next.startsWith("//") || /[\\\p{Cc}]/u.test(next)) return fallback;

  try {
    const destination = new URL(next, origin);
    const path = decodeURIComponent(destination.pathname);
    if (destination.origin === origin && !path.startsWith("//") && !/[\\\p{Cc}]/u.test(path)) {
      return destination;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function accountRedirect(destination: URL): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: destination.href,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export function authLinkError(): Response {
  const destination = accountDestination(accountPaths.signIn);
  destination.searchParams.set("authError", "invalid_link");
  return accountRedirect(destination);
}

function authProblem(error: AuthError, rejected: "UNAUTHENTICATED" | "VALIDATION_FAILED" = "VALIDATION_FAILED") {
  if (error.status === 429) return new ApiProblem("RATE_LIMITED");
  if (error.code === "session_not_found" || error.code === "session_expired" || error.status === 401) {
    return new ApiProblem("UNAUTHENTICATED");
  }
  if (error.code === "captcha_failed") return new ApiProblem("VALIDATION_FAILED");
  if (error.code === "insufficient_aal") return new ApiProblem("MFA_REQUIRED");
  if (error.status && error.status >= 400 && error.status < 500) return new ApiProblem(rejected);
  return new ApiProblem("INTERNAL");
}

// Lỗi đầu vào không phụ thuộc việc email đã tồn tại → trả cho người dùng sửa; các lỗi khác nuốt để không lộ tài khoản.
const inputErrorCodes = new Set(["captcha_failed", "weak_password", "email_address_invalid", "validation_failed"]);

function checkEmailRequest(error: AuthError | null) {
  if (!error) return;
  if (error.code && inputErrorCodes.has(error.code)) throw authProblem(error);
  // Per-address throttling and mail delivery failures can reveal whether an address exists.
  if (!error.status || error.status >= 500) {
    console.error("Auth email request failed");
  }
}

export async function signUp({ email, password, captchaToken }: SignUpRequest) {
  const confirmUrl = accountDestination("/auth/confirm");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signUp({
    email, password,
    options: { emailRedirectTo: confirmUrl.href, captchaToken },
  });
  checkEmailRequest(error);
}

export async function signIn({ email, password, captchaToken }: SignInRequest) {
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } });
  if (error) {
    const problem = authProblem(error, "UNAUTHENTICATED");
    if (problem.kind === "UNAUTHENTICATED") {
      throw new ApiProblem("UNAUTHENTICATED", { detail: "Không thể đăng nhập bằng thông tin đã nhập." });
    }
    throw problem;
  }
}

export async function signOut(scope: "local" | "global") {
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signOut({ scope });
  if (error) throw authProblem(error);
}

export async function forgotPassword({ email, captchaToken }: ForgotPasswordRequest) {
  const confirmUrl = accountDestination("/auth/confirm");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: confirmUrl.href,
    captchaToken,
  });
  checkEmailRequest(error);
}

export async function resetPassword({ tokenHash, password }: ResetPasswordRequest) {
  const supabase = await createServerSupabaseClient();
  const verification = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  if (verification.error) throw authProblem(verification.error);
  if (!verification.data.session) throw new ApiProblem("UNAUTHENTICATED");

  const update = await supabase.auth.updateUser({ password });
  if (update.error) throw authProblem(update.error);

  const revoke = await supabase.auth.signOut({ scope: "others" });
  if (revoke.error) throw authProblem(revoke.error);
}

export async function startGoogleOAuth(next: string | null) {
  const destination = accountDestination(next);
  const callback = new URL("/auth/callback", destination.origin);
  callback.searchParams.set("next", destination.pathname + destination.search + destination.hash);
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.href, skipBrowserRedirect: true },
  });
  if (error) throw authProblem(error);
  if (!data.url) throw new ApiProblem("INTERNAL");
  return accountRedirect(new URL(data.url));
}

export async function exchangeAccountCode(code: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  return !error && Boolean(data.session);
}

export async function confirmAccountEmail(tokenHash: string, type: "email" | "signup") {
  // An email link opened by a browser must not switch that browser to another account.
  const supabase = await createServerSupabaseClient({ readOnly: true });
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  return !error;
}

export function recoveryRedirect(tokenHash: string) {
  const destination = accountDestination(accountPaths.resetPassword);
  // The reset form reads the fragment and POSTs the token with the new password.
  destination.hash = new URLSearchParams({ tokenHash }).toString();
  return accountRedirect(destination);
}

async function listFactors(supabase: Supabase) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw authProblem(error);
  return data.all;
}

function findTotpFactor(factors: Awaited<ReturnType<typeof listFactors>>, factorId: string) {
  const factor = factors.find((item) => item.id === factorId && item.factor_type === "totp");
  if (!factor) throw new ApiProblem("VALIDATION_FAILED");
  return factor;
}

export async function getMfaStatus(actor: Actor): Promise<MfaStatusResponse> {
  const supabase = await createServerSupabaseClient();
  const factors = await listFactors(supabase);
  return {
    aal: actor.aal,
    factors: factors.filter((factor) => factor.factor_type === "totp").map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name ?? null,
      status: factor.status,
    })),
  };
}

function requireMfaForNewFactor(actor: Actor, factors: Awaited<ReturnType<typeof listFactors>>) {
  if (actor.aal !== "aal2" && factors.some((factor) => factor.status === "verified")) {
    throw new ApiProblem("MFA_REQUIRED");
  }
}

export async function enrollTotp(actor: Actor): Promise<MfaEnrollResponse> {
  const supabase = await createServerSupabaseClient();
  requireMfaForNewFactor(actor, await listFactors(supabase));
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Nifi Novel" });
  if (error) throw authProblem(error);
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
}

export async function challengeTotp(factorId: string): Promise<MfaChallengeResponse> {
  const supabase = await createServerSupabaseClient();
  findTotpFactor(await listFactors(supabase), factorId);
  const { data, error } = await supabase.auth.mfa.challenge({ factorId });
  if (error) throw authProblem(error);
  return { challengeId: data.id, expiresAt: data.expires_at };
}

export async function verifyTotp(actor: Actor, input: MfaVerifyRequest) {
  const supabase = await createServerSupabaseClient();
  const factors = await listFactors(supabase);
  const factor = findTotpFactor(factors, input.factorId);
  if (factor.status === "unverified") requireMfaForNewFactor(actor, factors);

  const { error } = await supabase.auth.mfa.verify(input);
  if (error) throw authProblem(error);
}

export async function getCurrentAccount(actor: Actor): Promise<MeResponse> {
  const supabase = await createServerSupabaseClient();
  const [profileResult, settingsResult] = await Promise.all([
    supabase.from("profiles").select("id, username, display_name, bio, avatar_path, public_favorites, created_at")
      .eq("id", actor.userId).single(),
    supabase.from("user_settings").select("reader, voice, notify, show_mature, updated_at")
      .eq("user_id", actor.userId).single(),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (settingsResult.error) throw settingsResult.error;

  const profile = profileSchema.safeParse(profileResult.data);
  const settings = settingsSchema.safeParse(settingsResult.data);
  if (!profile.success || !settings.success) throw new ApiProblem("INTERNAL");

  return {
    profile: {
      id: profile.data.id,
      username: profile.data.username,
      displayName: profile.data.display_name,
      bio: profile.data.bio,
      avatarPath: profile.data.avatar_path,
      publicFavorites: profile.data.public_favorites,
      createdAt: profile.data.created_at,
    },
    roles: actor.roles,
    aal: actor.aal,
    settings: {
      reader: settings.data.reader,
      voice: settings.data.voice,
      notify: settings.data.notify,
      showMature: settings.data.show_mature,
      updatedAt: settings.data.updated_at,
    },
  };
}
