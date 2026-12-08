import type { z } from "zod";
import type {
  forgotPasswordSchema,
  mfaChallengeSchema,
  mfaVerifySchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/schemas/account";

export type SignInRequest = z.infer<typeof signInSchema>;
export type SignUpRequest = z.infer<typeof signUpSchema>;
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordRequest = z.infer<typeof resetPasswordSchema>;
export type MfaChallengeRequest = z.infer<typeof mfaChallengeSchema>;
export type MfaVerifyRequest = z.infer<typeof mfaVerifySchema>;

export type AccountActionResponse = { ok: true };
export type AuthenticatorLevel = "aal1" | "aal2";
export type AccountRole = "reader" | "author" | "moderator" | "admin";

export type MfaFactor = {
  id: string;
  friendlyName: string | null;
  status: "verified" | "unverified";
};
export type MfaStatusResponse = { aal: AuthenticatorLevel; factors: MfaFactor[] };
export type MfaEnrollResponse = { factorId: string; qrCode: string; secret: string; uri: string };
export type MfaChallengeResponse = { challengeId: string; expiresAt: number };
export type MfaVerifyResponse = { aal: "aal2" };

export type MeResponse = {
  profile: {
    id: string;
    username: string;
    displayName: string;
    bio: string | null;
    avatarPath: string | null;
    publicFavorites: boolean;
    createdAt: string;
  };
  roles: AccountRole[];
  aal: AuthenticatorLevel;
  settings: {
    reader: Record<string, unknown>;
    voice: Record<string, unknown>;
    notify: Record<string, unknown>;
    showMature: boolean;
    updatedAt: string;
  };
};

export const accountPaths = {
  signIn: "/dang-nhap",
  resetPassword: "/dat-lai-mat-khau",
  googleOAuth: "/auth/oauth/google",
} as const;

export const accountEndpoints = {
  signUp: "/api/v1/auth/sign-up",
  signIn: "/api/v1/auth/sign-in",
  signOut: "/api/v1/auth/sign-out",
  forgotPassword: "/api/v1/auth/password/forgot",
  resetPassword: "/api/v1/auth/password/reset",
  mfaStatus: "/api/v1/auth/mfa",
  mfaEnroll: "/api/v1/auth/mfa/enroll",
  mfaChallenge: "/api/v1/auth/mfa/challenge",
  mfaVerify: "/api/v1/auth/mfa/verify",
  me: "/api/v1/me",
  signOutAll: "/api/v1/me/sign-out-all",
} as const;
