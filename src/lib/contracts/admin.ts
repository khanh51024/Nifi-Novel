import { z } from "zod";
import { appRoleSchema, bannedTermLevelSchema, configKeySchema, trustLevelSchema } from "../schemas/admin";
import { genreSchema } from "./catalog";
import { publicUserSchema, stickerSchema } from "./community";
import { modUserProfileSchema } from "./moderation";
import { authorRequestSchema } from "./takedown";

const timestampSchema = z.iso.datetime({ offset: true });
const countSchema = z.int().nonnegative();

export const adminUserSchema = publicUserSchema.extend({
  email: z.email(),
  createdAt: timestampSchema,
  roles: z.array(appRoleSchema),
  trustLevel: trustLevelSchema,
  bannedUntil: modUserProfileSchema.shape.user.shape.bannedUntil,
  mutedUntil: timestampSchema.nullable(),
  novelCount: countSchema,
});
export const adminUserPageSchema = z.object({
  items: z.array(adminUserSchema),
  nextCursor: z.string().min(1).nullable(),
});

export const adminAuthorRequestSchema = authorRequestSchema.extend({ user: publicUserSchema });
export const adminAuthorRequestPageSchema = adminUserPageSchema.extend({ items: z.array(adminAuthorRequestSchema) });

export const adminConfigEntrySchema = z.object({
  key: configKeySchema,
  value: z.json(),
  isPublic: z.boolean(),
  updatedAt: timestampSchema,
});
export const adminConfigSchema = z.object({ entries: z.array(adminConfigEntrySchema) });

export const bannedTermMatchTypeSchema = z.enum(["word", "substring", "regex"]);
export const bannedTermSchema = z.object({
  id: z.int32().positive(),
  term: z.string(),
  level: bannedTermLevelSchema,
  matchType: bannedTermMatchTypeSchema,
  createdAt: timestampSchema,
});
export const adminGenreSchema = genreSchema.extend({ id: z.int().positive() });
export const adminStickerSchema = stickerSchema.extend({ isActive: z.boolean() });

export const adminStatsSchema = z.object({
  range: z.object({ from: z.iso.date(), to: z.iso.date() }),
  days: z.array(z.object({
    date: z.iso.date(),
    novels: countSchema,
    chapters: countSchema,
    translations: countSchema,
    aiCalls: countSchema,
    aiChars: countSchema,
  })),
  queue: z.object({ pending: countSchema, manual: countSchema }),
  db: z.object({ sizeBytes: countSchema, limitBytes: z.int().positive() }),
});

export type AdminUser = z.infer<typeof adminUserSchema>;
export type AdminUserPage = z.infer<typeof adminUserPageSchema>;
export type AdminAuthorRequest = z.infer<typeof adminAuthorRequestSchema>;
export type AdminAuthorRequestPage = z.infer<typeof adminAuthorRequestPageSchema>;
export type AdminConfigEntry = z.infer<typeof adminConfigEntrySchema>;
export type AdminConfig = z.infer<typeof adminConfigSchema>;
export type BannedTerm = z.infer<typeof bannedTermSchema>;
export type AdminStats = z.infer<typeof adminStatsSchema>;
export type AdminGenre = z.infer<typeof adminGenreSchema>;
export type AdminSticker = z.infer<typeof adminStickerSchema>;
