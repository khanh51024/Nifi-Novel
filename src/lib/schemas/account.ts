import { z } from "zod";
import { uuidSchema } from "./common";

const email = z.email().max(254);
const password = z.string().min(1).max(1024);
const newPassword = password.min(8);
const captchaToken = z.string().min(1).max(4096).optional();
const tokenHash = z.string().min(1).max(1024);

export const signInSchema = z.strictObject({ email, password, captchaToken });
export const signUpSchema = z.strictObject({ email, password: newPassword, captchaToken });
export const forgotPasswordSchema = z.strictObject({ email, captchaToken });
export const resetPasswordSchema = z.strictObject({ tokenHash, password: newPassword });

export const oauthProviderSchema = z.literal("google");
export const authCodeSchema = z.string().min(1).max(1024);
export const emailConfirmationSchema = z.object({
  tokenHash,
  type: z.enum(["signup", "email", "recovery"]),
});

export const mfaChallengeSchema = z.strictObject({ factorId: uuidSchema });
export const mfaVerifySchema = mfaChallengeSchema.extend({
  challengeId: uuidSchema,
  code: z.string().regex(/^\d{6}$/),
});
