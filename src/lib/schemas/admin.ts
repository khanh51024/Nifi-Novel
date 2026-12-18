import { z } from "zod";
import { genreSlugSchema } from "../contracts/catalog";
import { announcementLevelSchema } from "../contracts/notifications";
import { authorRequestStatusSchema } from "../contracts/takedown";
import { p5PaginationSchema, p5TextSchema, studioStatsQuerySchema } from "./studio";

export const appRoleSchema = z.enum(["reader", "author", "moderator", "admin"]);
export const trustLevelSchema = z.int().min(0).max(3);
export const adminUserQuerySchema = p5PaginationSchema.extend({
  q: p5TextSchema(2, 320).optional(),
  role: appRoleSchema.optional(),
});

export const roleChangeInputSchema = z.strictObject({ role: appRoleSchema, grant: z.boolean() });
export const trustLevelInputSchema = z.strictObject({ trustLevel: trustLevelSchema });
export const authorRequestQuerySchema = p5PaginationSchema.extend({
  status: authorRequestStatusSchema.default("pending"),
});
export const authorRequestDecisionInputSchema = z.strictObject({
  approve: z.boolean(),
  reason: p5TextSchema(1, 500).nullable(),
}).refine(({ approve, reason }) => approve || reason !== null, { path: ["reason"] });

export const configKeySchema = z.string().regex(/^[a-z0-9_.]{1,100}$/);
const nonnegativeInt = z.int32().nonnegative();
const positiveInt = z.int32().positive();
const providerOrderSchema = z.array(z.enum(["gemini", "openrouter", "grok"])).min(1).max(3)
  .refine((providers) => new Set(providers).size === providers.length);
const modelIdSchema = z.string().regex(/^[\w./:-]{1,100}$/);
const modelsSchema = z.strictObject({
  translate: z.array(modelIdSchema),
  moderate: z.array(modelIdSchema),
  extract: z.array(modelIdSchema),
});
const limitsSchema = z.strictObject({ rpm: nonnegativeInt, tpm: nonnegativeInt, rpd: nonnegativeInt });

export const CONFIG_VALUE_SCHEMAS = {
  "quota.translate_chars.reader": nonnegativeInt,
  "quota.translate_chars.author": nonnegativeInt,
  "quota.translate_chars.moderator": nonnegativeInt,
  "quota.translate_chars.admin": nonnegativeInt,
  "ai.daily_budget_chars": nonnegativeInt,
  "ai.moderation_reserve_pct": z.int().min(0).max(100),
  "ai.translate_lease_seconds": positiveInt,
  "ai.providers.translate": providerOrderSchema,
  "ai.providers.moderate": providerOrderSchema,
  "ai.providers.extract": providerOrderSchema,
  "ai.models.gemini": modelsSchema,
  "ai.models.openrouter": modelsSchema.refine((models) => Object.values(models).flat().every((id) => id.endsWith(":free"))),
  "ai.models.grok": modelsSchema,
  "ai.limits.gemini": limitsSchema,
  "ai.limits.openrouter": limitsSchema,
  "ai.limits.grok": limitsSchema,
  "ai.timeouts": z.strictObject({ firstTokenMs: positiveInt, chunkMs: positiveInt }),
  "ai.chars_per_token": z.strictObject({ en: z.number().positive(), zh: z.number().positive(), vi: z.number().positive() }),
  "ai.breaker_failures": positiveInt,
  "rate.comment_per_minute": nonnegativeInt,
  "rate.comment_per_day": nonnegativeInt,
  "rate.submit_per_hour.reader": nonnegativeInt,
  "rate.submit_per_hour.author": nonnegativeInt,
  "rate.retranslate_per_day": nonnegativeInt,
  "rate.explain_per_minute": nonnegativeInt,
  "rank.trend_half_life_days": positiveInt,
  "rank.trend_favorite_weight": nonnegativeInt,
  "rank.rating_prior_votes": nonnegativeInt,
  "rank.rating_min_votes": nonnegativeInt,
  "rank.similar_top_k": positiveInt,
  "rank.coread_min_support": positiveInt,
  "rank.coread_max_items_per_user": positiveInt,
  "rank.genre_pool_size": positiveInt,
  "moderation.report_threshold": positiveInt,
  "moderation.auto_approve_trust": trustLevelSchema,
  "feature.maintenance": z.boolean(),
  "feature.giphy": z.boolean(),
} as const;

export const CONFIG_KEYS = Object.keys(CONFIG_VALUE_SCHEMAS) as (keyof typeof CONFIG_VALUE_SCHEMAS)[];
const knownConfigKeySchema = configKeySchema.pipe(z.enum(CONFIG_KEYS));
export const configUpdateInputSchema = z.strictObject({
  key: knownConfigKeySchema,
  value: z.json(),
  isPublic: z.boolean(),
}).refine(({ key, value }) => CONFIG_VALUE_SCHEMAS[key].safeParse(value).success, {
  path: ["value"],
  message: "Invalid value for this configuration key",
});

export const genreInputSchema = z.strictObject({
  slug: genreSlugSchema,
  name: p5TextSchema(1, 60),
  description: p5TextSchema(0, 500).nullable(),
  sortOrder: z.int().min(-32768).max(32767),
});
export const genreUpdateSchema = genreInputSchema.partial().refine(
  (input) => Object.values(input).some((value) => value !== undefined),
);

export const STICKER_MAX_BYTES = 300 * 1024;
export const STICKER_MIME = ["image/webp", "image/png"] as const;
const stickerFieldsSchema = z.strictObject({ pack: p5TextSchema(1, 50), name: p5TextSchema(1, 50) });
export const stickerUploadSchema = stickerFieldsSchema.extend({
  file: z.file().min(1).max(STICKER_MAX_BYTES).mime([...STICKER_MIME]),
});
export const stickerUpdateSchema = stickerFieldsSchema.extend({ isActive: z.boolean() }).partial().refine(
  (input) => Object.values(input).some((value) => value !== undefined),
);

export const bannedTermLevelSchema = z.enum(["block", "review"]);
export const bannedTermInputSchema = z.strictObject({
  term: p5TextSchema(1, 100),
  level: bannedTermLevelSchema,
});

const timestampSchema = z.iso.datetime({ offset: true });
export const announcementInputSchema = z.strictObject({
  title: p5TextSchema(1, 200),
  body: p5TextSchema(0, 2000).nullable(),
  level: announcementLevelSchema,
  startsAt: timestampSchema,
  endsAt: timestampSchema.nullable(),
}).refine(({ startsAt, endsAt }) => endsAt === null || Date.parse(endsAt) > Date.parse(startsAt), {
  path: ["endsAt"],
});

export const featuredInputSchema = z.strictObject({ until: timestampSchema.nullable() });
export const adminStatsQuerySchema = studioStatsQuerySchema;

export type AppRole = z.infer<typeof appRoleSchema>;
export type AdminUserQuery = z.infer<typeof adminUserQuerySchema>;
export type RoleChangeInput = z.infer<typeof roleChangeInputSchema>;
export type TrustLevelInput = z.infer<typeof trustLevelInputSchema>;
export type AuthorRequestQuery = z.infer<typeof authorRequestQuerySchema>;
export type AuthorRequestDecisionInput = z.infer<typeof authorRequestDecisionInputSchema>;
export type ConfigUpdateInput = z.infer<typeof configUpdateInputSchema>;
export type GenreInput = z.infer<typeof genreInputSchema>;
export type GenreUpdate = z.infer<typeof genreUpdateSchema>;
export type StickerUpload = z.infer<typeof stickerUploadSchema>;
export type StickerUpdate = z.infer<typeof stickerUpdateSchema>;
export type BannedTermInput = z.infer<typeof bannedTermInputSchema>;
export type AnnouncementInput = z.infer<typeof announcementInputSchema>;
export type FeaturedInput = z.infer<typeof featuredInputSchema>;
export type AdminStatsQuery = z.infer<typeof adminStatsQuerySchema>;
