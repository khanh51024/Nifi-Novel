import { z } from "zod";
import { gifAttachmentSchema, reactionTypeSchema, reportReasonSchema, stickerSchema, targetTypeSchema } from "@/lib/contracts/community";
import { paginationSchema, uuidSchema } from "./common";

export const communityPaginationSchema = paginationSchema.extend({
  cursor: z.string().min(1).optional(),
  limit: paginationSchema.shape.limit.unwrap().pipe(z.int().max(50)).default(20),
});

export const commentListQuerySchema = communityPaginationSchema.extend({
  novelId: uuidSchema,
  chapterId: uuidSchema.optional(),
  sort: z.enum(["newest", "top"]).default("newest"),
});
export const replyListQuerySchema = communityPaginationSchema;

export const COMMENT_IDEMPOTENCY_HEADER = "Idempotency-Key";
export const commentIdempotencyKeySchema = uuidSchema;

export function sanitizeCommentText(text: string): string {
  return text.replace(/(?!\n)[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").normalize("NFC").trim();
}

const commentTextSchema = z.string().transform(sanitizeCommentText)
  .refine((value) => [...value].length <= 2000, "Comment must contain at most 2000 characters");

export const commentCreateInputSchema = z.strictObject({
  novelId: uuidSchema,
  chapterId: uuidSchema.nullable(),
  parentId: uuidSchema.nullable(),
  body: commentTextSchema.transform((value) => value || null).nullable(),
  gif: gifAttachmentSchema.nullable(),
  stickerId: stickerSchema.shape.id.nullable(),
  isSpoiler: z.boolean(),
}).refine(({ body, gif, stickerId }) => body !== null || gif !== null || stickerId !== null, {
  path: ["body"], message: "Comment must include text, a GIF, or a sticker",
}).refine(({ gif, stickerId }) => gif === null || stickerId === null, {
  path: ["stickerId"], message: "Choose either a GIF or a sticker",
});

export const commentEditInputSchema = z.strictObject({
  body: commentTextSchema.refine((value) => value.length > 0, "Comment text is required"),
});
export const reactionInputSchema = z.strictObject({ reaction: reactionTypeSchema });

export const reportInputSchema = z.strictObject({
  targetType: targetTypeSchema,
  targetId: uuidSchema,
  reason: reportReasonSchema,
  detail: z.string().refine((value) => [...value].length <= 1000).nullable(),
});

export type CommentListQuery = z.infer<typeof commentListQuerySchema>;
export type ReplyListQuery = z.infer<typeof replyListQuerySchema>;
export type CommentCreateInput = z.infer<typeof commentCreateInputSchema>;
export type CommentEditInput = z.infer<typeof commentEditInputSchema>;
export type ReactionInput = z.infer<typeof reactionInputSchema>;
export type ReportInput = z.infer<typeof reportInputSchema>;
