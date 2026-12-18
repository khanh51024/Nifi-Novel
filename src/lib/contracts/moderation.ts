import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { novelSummarySchema, tocItemSchema } from "./catalog";
import { gifAttachmentSchema, moderationStatusSchema, publicUserSchema, reportReasonSchema, stickerSchema, targetTypeSchema } from "./community";

export const queueStatusSchema = z.enum(["pending", "approved", "rejected"]);
export const queueSourceSchema = z.enum(["submit", "revision", "report", "ai_flag", "appeal"]);
export const autoDecisionSchema = z.enum(["approve", "review", "reject", "error"]);
export const reportStatusSchema = z.enum(["open", "resolved", "dismissed"]);
export const contentHashSchema = z.string().regex(/^[a-f0-9]{64}$/);

const revisionSnapshotSchema = z.object({
  title: z.string().nullable(),
  description: z.string().nullable(),
  coverPreviewUrl: z.string().nullable(),
  content: z.string().refine((value) => [...value].length <= 20_000).nullable(),
});

export const modTargetPreviewSchema = z.object({
  targetType: targetTypeSchema,
  targetId: uuidSchema,
  title: z.string().nullable(),
  excerpt: z.string().refine((value) => [...value].length <= 2000).nullable(),
  gif: gifAttachmentSchema.nullable(),
  sticker: stickerSchema.nullable(),
  author: publicUserSchema.nullable(),
  novel: novelSummarySchema.pick({ id: true, slug: true, title: true }).nullable(),
  chapter: tocItemSchema.pick({ id: true, number: true }).nullable(),
  moderationStatus: moderationStatusSchema.nullable(),
  isDeleted: z.boolean(),
  coverPreviewUrl: z.string().nullable().default(null).optional(),
  revision: z.object({ before: revisionSnapshotSchema, after: revisionSnapshotSchema }).nullable().default(null).optional(),
  chapters: z.array(tocItemSchema.pick({ id: true, number: true, title: true }).extend({
    title: z.string().nullable(),
  })).max(50).nullable().default(null).optional(),
});

const autoResultSchema = z.object({
  category: z.string().nullable().default(null),
  severity: z.number().min(0).max(1).nullable().default(null),
  reason: z.string().nullable().default(null),
});

export const queueItemSchema = z.object({
  id: uuidSchema,
  targetType: targetTypeSchema,
  targetId: uuidSchema,
  source: queueSourceSchema,
  status: queueStatusSchema,
  priority: z.int().min(0).max(9),
  autoDecision: autoDecisionSchema.nullable(),
  autoResult: autoResultSchema.nullable(),
  // Some rows have no target hash, e.g. glossary reports under the current RPC.
  contentHash: contentHashSchema.nullable(),
  reportCount: z.int().nonnegative(),
  reportWeight: z.int().nonnegative(),
  appealOf: uuidSchema.nullable(),
  appealMessage: z.string().nullable(),
  decisionReason: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
  target: modTargetPreviewSchema,
});

export const modReportSchema = z.object({
  id: uuidSchema,
  targetType: targetTypeSchema,
  targetId: uuidSchema,
  reason: reportReasonSchema,
  detail: z.string().nullable(),
  weight: z.int().min(0).max(3),
  status: reportStatusSchema,
  reporter: publicUserSchema.nullable(),
  handledBy: publicUserSchema.nullable(),
  resolutionNote: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  handledAt: z.iso.datetime({ offset: true }).nullable(),
  target: modTargetPreviewSchema,
});

export const queuePageSchema = z.object({
  items: z.array(queueItemSchema),
  nextCursor: z.string().min(1).nullable(),
});
export const modReportPageSchema = queuePageSchema.extend({ items: z.array(modReportSchema) });

export const modUserProfileSchema = z.object({
  user: publicUserSchema.extend({
    createdAt: z.iso.datetime({ offset: true }),
    trustLevel: z.int().min(0).max(3),
    roles: z.array(z.enum(["reader", "author", "moderator", "admin"])),
    // api.ban_user stores an indefinite ban as Postgres infinity.
    bannedUntil: z.union([z.iso.datetime({ offset: true }), z.literal("infinity")]).nullable(),
    mutedUntil: z.iso.datetime({ offset: true }).nullable(),
  }),
  counts: z.object({
    reportsAgainst: z.int().nonnegative(),
    rejectedContent: z.int().nonnegative(),
    warnings: z.int().nonnegative(),
  }),
  history: z.array(z.object({
    at: z.iso.datetime({ offset: true }),
    kind: z.enum(["report", "decision", "warning", "mute", "ban", "unban", "hide"]),
    summary: z.string(),
    actor: publicUserSchema.nullable(),
  })).max(50),
});

export const appealCreatedSchema = z.object({ queueId: uuidSchema });

export type QueueStatus = z.infer<typeof queueStatusSchema>;
export type QueueSource = z.infer<typeof queueSourceSchema>;
export type AutoDecision = z.infer<typeof autoDecisionSchema>;
export type ReportStatus = z.infer<typeof reportStatusSchema>;
export type ModTargetPreview = z.infer<typeof modTargetPreviewSchema>;
export type QueueItem = z.infer<typeof queueItemSchema>;
export type QueuePage = z.infer<typeof queuePageSchema>;
export type ModReport = z.infer<typeof modReportSchema>;
export type ModReportPage = z.infer<typeof modReportPageSchema>;
export type ModUserProfile = z.infer<typeof modUserProfileSchema>;
export type AppealCreated = z.infer<typeof appealCreatedSchema>;
