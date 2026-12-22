import { z } from "zod";
import { appRoleSchema, bannedTermLevelSchema, configKeySchema, trustLevelSchema } from "../schemas/admin";
import { uuidSchema } from "../schemas/common";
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

export const opsAlertsQuerySchema = z.strictObject({
  status: z.enum(["open", "all"]).default("open"),
});
export const acknowledgeOpsAlertInputSchema = z.strictObject({ acknowledged: z.literal(true) });

const opsAlertBaseSchema = z.object({
  id: uuidSchema,
  severity: z.literal("warning"),
  firstSeen: timestampSchema,
  lastSeen: timestampSchema,
  count: z.int().positive(),
  acknowledgedBy: uuidSchema.nullable(),
  acknowledgedAt: timestampSchema.nullable(),
});
export const opsAlertSchema = z.discriminatedUnion("kind", [
  opsAlertBaseSchema.extend({
    kind: z.literal("db_capacity"),
    details: z.object({ sizeBytes: countSchema, limitBytes: z.int().positive() }),
  }),
  opsAlertBaseSchema.extend({
    kind: z.literal("daily_translation_budget"),
    details: z.object({ date: z.iso.date(), usedChars: countSchema, limitChars: z.int().positive() }),
  }),
  opsAlertBaseSchema.extend({
    kind: z.literal("manual_queue_backlog"),
    details: z.object({ pendingCount: countSchema, limit: countSchema }),
  }),
  opsAlertBaseSchema.extend({
    kind: z.literal("moderation_queue_overdue"),
    details: z.object({ overdueCount: countSchema, oldestPendingAt: timestampSchema }),
  }),
  opsAlertBaseSchema.extend({
    kind: z.literal("role_changed"),
    details: z.object({
      auditId: z.string().regex(/^[1-9]\d*$/),
      action: z.enum(["INSERT", "UPDATE", "DELETE"]),
      role: appRoleSchema,
      userId: uuidSchema,
      actorId: uuidSchema.nullable(),
      changedAt: timestampSchema,
    }),
  }),
]);
export const opsAlertsSchema = z.object({ items: z.array(opsAlertSchema) });

export type OpsAlert = z.infer<typeof opsAlertSchema>;
export type OpsAlertsQuery = z.infer<typeof opsAlertsQuerySchema>;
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
