import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { novelSummarySchema, tocItemSchema } from "./catalog";
import { publicUserSchema, targetTypeSchema } from "./community";

const notificationBaseSchema = z.object({
  id: z.int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  readAt: z.iso.datetime({ offset: true }).nullable(),
  actor: publicUserSchema.nullable(),
  novel: novelSummarySchema.pick({ id: true, slug: true, title: true }).nullable(),
  chapter: tocItemSchema.pick({ id: true, number: true, title: true })
    .extend({ title: tocItemSchema.shape.title.nullable() }).nullable(),
  commentId: uuidSchema.nullable(),
});

const countDataSchema = z.object({ count: z.int().positive() });
const decisionDataSchema = z.object({ approved: z.boolean(), reason: z.string().nullable() });
const queueDecisionDataSchema = decisionDataSchema.extend({
  targetType: targetTypeSchema,
  targetId: uuidSchema,
  queueId: uuidSchema,
  canAppeal: z.boolean(),
  event: z.literal("takedown").optional(),
});
const warningDataSchema = z.union([
  z.object({ event: z.literal("warning"), message: z.string() }),
  z.object({ event: z.literal("banned"), until: z.iso.datetime({ offset: true }).nullable(), reason: z.string().nullable() }),
  z.object({ event: z.literal("muted"), until: z.iso.datetime({ offset: true }), reason: z.string().nullable() }),
  z.object({ event: z.undefined().optional(), reason: z.string().nullable() }),
]);

// Object schemas project only fields produced by the notification writers.
export const notificationSchema = z.discriminatedUnion("type", [
  notificationBaseSchema.extend({
    type: z.literal("new_chapter"),
    data: countDataSchema.extend({ lastNumber: tocItemSchema.shape.number }),
  }),
  notificationBaseSchema.extend({ type: z.literal("comment_reply"), data: z.object({}) }),
  notificationBaseSchema.extend({ type: z.literal("comment_reaction"), data: countDataSchema }),
  notificationBaseSchema.extend({ type: z.literal("novel_comment"), data: countDataSchema }),
  notificationBaseSchema.extend({
    type: z.literal("moderation_result"),
    data: z.union([queueDecisionDataSchema, z.object({ event: z.literal("staff_edit") })]),
  }),
  notificationBaseSchema.extend({
    type: z.literal("report_result"),
    data: z.object({ targetType: targetTypeSchema, actionTaken: z.boolean() }),
  }),
  notificationBaseSchema.extend({ type: z.literal("author_request_result"), data: decisionDataSchema }),
  notificationBaseSchema.extend({
    type: z.literal("comment_hidden"),
    data: z.object({
      status: z.enum(["rejected", "flagged"]),
      // Existing trigger rows may only have a status. P4 moderation adds a reason.
      reason: z.string().nullable().optional(),
    }),
  }),
  notificationBaseSchema.extend({ type: z.literal("warning"), data: warningDataSchema }),
]);

export const notificationTypeSchema = z.enum([
  "new_chapter", "comment_reply", "comment_reaction", "novel_comment", "moderation_result",
  "report_result", "author_request_result", "comment_hidden", "warning",
]);

export const notificationPageSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.string().min(1).nullable(),
});
export const unreadCountSchema = z.object({ count: z.int().nonnegative() });
export const markReadResultSchema = z.object({ updated: z.int().nonnegative() });

export const announcementLevelSchema = z.enum(["info", "warning"]);
export const announcementSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  body: z.string().nullable(),
  level: announcementLevelSchema,
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).nullable(),
});

const notificationPrefFields = z.strictObject({
  newChapter: z.boolean().optional(),
  commentReply: z.boolean().optional(),
  commentReaction: z.boolean().optional(),
  novelComment: z.boolean().optional(),
});

const notificationPrefKeys = {
  newChapter: "new_chapter",
  commentReply: "comment_reply",
  commentReaction: "comment_reaction",
  novelComment: "novel_comment",
} as const;

// The existing settings endpoint returns the stored JSON, including empty legacy objects.
export const legacyNotificationPrefsSchema = z.looseObject({
  new_chapter: z.boolean().optional(),
  comment_reply: z.boolean().optional(),
  comment_reaction: z.boolean().optional(),
  novel_comment: z.boolean().optional(),
}).refine((value) => Object.keys(notificationPrefKeys).every((key) => !Object.hasOwn(value, key)));

export const notificationPrefsSchema = z.object({
  ...notificationPrefFields.shape,
  ...legacyNotificationPrefsSchema.shape,
})
  .transform((value) => ({
    newChapter: value.newChapter ?? value.new_chapter ?? true,
    commentReply: value.commentReply ?? value.comment_reply ?? true,
    commentReaction: value.commentReaction ?? value.comment_reaction ?? true,
    novelComment: value.novelComment ?? value.novel_comment ?? true,
  }));

export const notificationPrefsInputSchema = notificationPrefFields.pipe(notificationPrefsSchema);

export function toStoredNotificationPrefs(prefs: NotificationPrefs) {
  const { newChapter, commentReply, commentReaction, novelComment } = prefs;
  return {
    [notificationPrefKeys.newChapter]: newChapter,
    [notificationPrefKeys.commentReply]: commentReply,
    [notificationPrefKeys.commentReaction]: commentReaction,
    [notificationPrefKeys.novelComment]: novelComment,
  };
}

export type NotificationType = z.infer<typeof notificationTypeSchema>;
export type Notification = z.infer<typeof notificationSchema>;
export type NotificationPage = z.infer<typeof notificationPageSchema>;
export type UnreadCount = z.infer<typeof unreadCountSchema>;
export type MarkReadResult = z.infer<typeof markReadResultSchema>;
export type AnnouncementLevel = z.infer<typeof announcementLevelSchema>;
export type Announcement = z.infer<typeof announcementSchema>;
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;
