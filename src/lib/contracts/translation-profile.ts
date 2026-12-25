import { z } from "zod";
import { uuidSchema } from "../schemas/common";

export const MAX_TRANSLATION_PROFILE_CONTEXT = 2_000;

function profileText(max: number) {
  return z.string().refine((value) => !value.includes("\0") && [...value].length <= max);
}

const termSchema = z.strictObject({
  source: profileText(100).refine((value) => value.trim().length > 0),
  target: profileText(200).refine((value) => value.trim().length > 0),
});

export const translationProfileInputSchema = z.strictObject({
  // Version 0 represents an absent profile. Existing versions are opaque.
  version: z.int32().nonnegative(),
  context: profileText(MAX_TRANSLATION_PROFILE_CONTEXT),
  enabled: z.boolean(),
  useSharedGlossary: z.boolean().default(true),
  terms: z.array(termSchema),
});

export const translationProfileSchema = translationProfileInputSchema.extend({
  novelId: uuidSchema,
  version: z.int32().positive(),
  useSharedGlossary: z.boolean(),
});

export type TranslationProfileInput = z.input<typeof translationProfileInputSchema>;
export type TranslationProfile = z.infer<typeof translationProfileSchema>;
