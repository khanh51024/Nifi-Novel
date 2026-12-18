import { z } from "zod";
import { uuidSchema } from "../schemas/common";
import { contentStatusParamsSchema } from "../schemas/content-status";

type ContentAction = "submit" | "withdraw" | "edit" | "appeal" | "unhide" | "none";

function notice<Actions extends readonly ContentAction[]>(code: string, ...actions: Actions) {
  return { messageKey: `moderation.contentStatus.${code}`, actions };
}

export const CONTENT_REASON_NOTICES = {
  NOVEL_DRAFT: notice("NOVEL_DRAFT", "submit"),
  CHAPTER_DRAFT: notice("CHAPTER_DRAFT", "submit"),
  NOVEL_PENDING: notice("NOVEL_PENDING", "withdraw"),
  CHAPTER_PENDING: notice("CHAPTER_PENDING", "withdraw"),
  NOVEL_REJECTED: notice("NOVEL_REJECTED", "edit", "appeal"),
  CHAPTER_REJECTED: notice("CHAPTER_REJECTED", "edit", "appeal"),
  COMMENT_REJECTED: notice("COMMENT_REJECTED", "edit", "appeal"),
  COMMENT_PENDING: notice("COMMENT_PENDING", "none"),
  COMMENT_FLAGGED: notice("COMMENT_FLAGGED", "none"),
  NOVEL_FLAGGED: notice("NOVEL_FLAGGED", "none"),
  CHAPTER_FLAGGED: notice("CHAPTER_FLAGGED", "none"),
  COMMENT_DRAFT: notice("COMMENT_DRAFT", "none"),
  RATING_PENDING: notice("RATING_PENDING", "none"),
  RATING_FLAGGED: notice("RATING_FLAGGED", "none"),
  RATING_REJECTED: notice("RATING_REJECTED", "edit", "appeal"),
  NOVEL_HIDDEN_BY_AUTHOR: notice("NOVEL_HIDDEN_BY_AUTHOR", "unhide"),
  NOVEL_DELETED: notice("NOVEL_DELETED", "none"),
  CHAPTER_DELETED: notice("CHAPTER_DELETED", "none"),
  COMMENT_DELETED: notice("COMMENT_DELETED", "none"),
  NO_PUBLIC_CHAPTER: notice("NO_PUBLIC_CHAPTER", "submit"),
  MATURE_ONLY: notice("MATURE_ONLY", "none"),
  NOVEL_REVISION_PENDING: notice("NOVEL_REVISION_PENDING", "withdraw"),
  CHAPTER_REVISION_PENDING: notice("CHAPTER_REVISION_PENDING", "withdraw"),
  NOT_AVAILABLE: notice("NOT_AVAILABLE", "none"),
} as const;

export const contentReasonCodeSchema = z.enum(Object.keys(CONTENT_REASON_NOTICES) as (keyof typeof CONTENT_REASON_NOTICES)[]);
export const contentReasonSchema = z.object({
  code: contentReasonCodeSchema,
  reason: z.string().nullable().default(null),
  queueId: uuidSchema.nullable().default(null),
  canAppeal: z.boolean().default(false),
});

export const contentStatusSchema = contentStatusParamsSchema.extend({
  visible: z.boolean(),
  reasons: z.array(contentReasonSchema),
});

export type ContentReasonCode = z.infer<typeof contentReasonCodeSchema>;
export type ContentReason = z.infer<typeof contentReasonSchema>;
export type ContentStatus = z.infer<typeof contentStatusSchema>;

export function contentReasonActions({ code, canAppeal }: ContentReason) {
  return CONTENT_REASON_NOTICES[code].actions.filter((action) => action !== "appeal" || canAppeal);
}
