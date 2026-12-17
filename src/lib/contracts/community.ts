import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";

export const reactionTypeSchema = z.enum(["like", "love", "haha", "wow", "sad", "angry"]);
export const reactionCountsSchema = z.partialRecord(reactionTypeSchema, z.int().nonnegative())
  .transform(({ like = 0, love = 0, haha = 0, wow = 0, sad = 0, angry = 0 }) => ({
    like, love, haha, wow, sad, angry,
  }));

export const publicUserSchema = z.object({
  id: uuidSchema,
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
});

export const gifAttachmentSchema = z.strictObject({
  provider: z.literal("giphy"),
  id: z.string().regex(/^[A-Za-z0-9]{1,64}$/),
  url: z.url().regex(/^https:\/\/media[0-9]*\.giphy\.com\//),
  width: z.int().min(1).max(2000),
  height: z.int().min(1).max(2000),
});

export const stickerSchema = z.object({
  id: z.int32().positive(),
  pack: z.string(),
  name: z.string(),
  url: z.string(),
});
export const stickerPackSchema = z.object({ pack: z.string(), stickers: z.array(stickerSchema) });
export const stickerListSchema = z.object({ packs: z.array(stickerPackSchema) });

export const moderationStatusSchema = z.enum(["draft", "approved", "pending", "rejected", "flagged"]);
export const targetTypeSchema = z.enum(["novel", "chapter", "comment", "rating", "profile", "glossary_term"]);
export const reportReasonSchema = z.enum(["copyright", "sexual", "violence", "hate", "spam", "other"]);

export const commentSchema = z.object({
  id: uuidSchema,
  novelId: uuidSchema,
  chapterId: uuidSchema.nullable(),
  parentId: uuidSchema.nullable(),
  author: publicUserSchema.nullable(),
  body: z.string().nullable(),
  gif: gifAttachmentSchema.nullable(),
  sticker: stickerSchema.nullable(),
  isSpoiler: z.boolean(),
  moderationStatus: moderationStatusSchema.exclude(["draft"]),
  // Only the owner of a hidden comment receives its moderation details.
  hiddenReason: z.string().nullable(),
  canAppeal: z.boolean(),
  appealQueueId: uuidSchema.nullable(),
  replyCount: z.int().nonnegative(),
  reactionCounts: reactionCountsSchema,
  reactionTotal: z.int().nonnegative(),
  myReaction: reactionTypeSchema.nullable(),
  isMine: z.boolean(),
  canDelete: z.boolean(),
  // For the owner, this is createdAt plus 15 minutes.
  editableUntil: z.iso.datetime({ offset: true }).nullable(),
  // A deleted placeholder has no author, body, GIF or sticker.
  isDeleted: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
  editedAt: z.iso.datetime({ offset: true }).nullable(),
});

export const replySchema = commentSchema.extend({ parentId: uuidSchema });
export const rootCommentSchema = commentSchema.extend({
  parentId: z.null(),
  firstReplies: z.array(replySchema).max(2),
});

export const commentPageSchema = z.object({
  items: z.array(rootCommentSchema),
  nextCursor: z.string().min(1).nullable(),
});
export const replyPageSchema = commentPageSchema.extend({ items: z.array(replySchema) });
export const reportCreatedSchema = z.object({ id: uuidSchema });

export type ReactionType = z.infer<typeof reactionTypeSchema>;
export type ReactionCounts = z.infer<typeof reactionCountsSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type GifAttachment = z.infer<typeof gifAttachmentSchema>;
export type Sticker = z.infer<typeof stickerSchema>;
export type StickerPack = z.infer<typeof stickerPackSchema>;
export type StickerList = z.infer<typeof stickerListSchema>;
export type ModerationStatus = z.infer<typeof moderationStatusSchema>;
export type TargetType = z.infer<typeof targetTypeSchema>;
export type ReportReason = z.infer<typeof reportReasonSchema>;
export type Comment = z.infer<typeof commentSchema>;
export type Reply = z.infer<typeof replySchema>;
export type RootComment = z.infer<typeof rootCommentSchema>;
export type CommentPage = z.infer<typeof commentPageSchema>;
export type ReplyPage = z.infer<typeof replyPageSchema>;
export type ReportCreated = z.infer<typeof reportCreatedSchema>;
