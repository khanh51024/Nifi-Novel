import { z } from "zod";
import { uuidSchema } from "../schemas/common";
import { chapterPayloadSchema, chapterNumberSchema } from "./catalog";
import { errorCodes } from "./errors";

// Unwrap the catalog field so the GET contract keeps its paragraph-range check.
const translationSchema = chapterPayloadSchema.shape.translation.unwrap();
const paragraphIndexSchema = z.int32().nonnegative();
const retryAfterSchema = z.int32().nonnegative();

export const translateRequestSchema = z.strictObject({
  translationId: uuidSchema.nullable(),
  force: z.boolean(),
});

export const translationEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("meta"),
    translationId: uuidSchema,
    status: z.enum(["cached", "started", "resumed", "busy"]),
    totalParagraphs: translationSchema.shape.totalParagraphs,
    nextIndex: paragraphIndexSchema,
    stale: z.boolean(),
    retryAfter: retryAfterSchema.optional(),
    paragraphs: translationSchema.shape.paragraphs.optional(),
    title: z.string().optional(),
  }),
  z.object({ type: z.literal("title"), text: z.string() }),
  z.object({ type: z.literal("paragraph"), index: paragraphIndexSchema, text: z.string() }),
  z.object({ type: z.literal("replace"), index: paragraphIndexSchema, text: z.string() }),
  z.object({ type: z.literal("partial"), translationId: uuidSchema, nextIndex: paragraphIndexSchema }),
  z.object({ type: z.literal("done"), translationId: uuidSchema }),
  z.object({ type: z.literal("error"), code: z.enum(errorCodes), retryable: z.boolean(), message: z.string().optional() }),
]);

export const translationStateSchema = translationSchema.safeExtend({
  leaseActive: z.boolean(),
  retryAfter: retryAfterSchema.nullable(),
});

export const privateTranslationStateSchema = translationStateSchema.safeExtend({
  status: translationSchema.shape.status.exclude(["superseded"]),
  expiresAt: z.iso.datetime({ offset: true }),
});

export const translationQuotaSchema = z.object({
  charsUsed: z.int32().nonnegative(),
  charsLimit: z.int32().nonnegative(),
  privateChaptersUsed: z.int32().nonnegative(),
  privateChaptersLimit: z.int32().nonnegative(),
  privateTranslationEnabled: z.boolean(),
  resetsAt: z.iso.datetime({ offset: true }),
});

export const feedbackStatusSchema = z.enum(["open", "resolved", "dismissed"]);
export const translationFeedbackSchema = z.object({
  id: uuidSchema,
  translationId: uuidSchema,
  chapter: z.object({ id: uuidSchema, number: chapterNumberSchema, title: z.string() }),
  paragraphIndex: paragraphIndexSchema,
  message: z.string(),
  status: feedbackStatusSchema,
  reporter: z.object({ username: z.string(), displayName: z.string() }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  handledAt: z.iso.datetime({ offset: true }).nullable(),
});

export const feedbackCreateInputSchema = z.strictObject({
  paragraphIndex: paragraphIndexSchema,
  message: z.string().min(1).refine((value) => [...value].length <= 500),
});
export const feedbackResolveInputSchema = z.strictObject({
  status: feedbackStatusSchema.exclude(["open"]),
});
export const paragraphEditInputSchema = z.strictObject({
  text: z.string().min(1).refine((value) => [...value].length <= 5000),
});

export type TranslateRequest = z.infer<typeof translateRequestSchema>;
export type TranslationEvent = z.infer<typeof translationEventSchema>;
export type TranslationState = z.infer<typeof translationStateSchema>;
export type PrivateTranslationState = z.infer<typeof privateTranslationStateSchema>;
export type TranslationQuota = z.infer<typeof translationQuotaSchema>;
export type FeedbackStatus = z.infer<typeof feedbackStatusSchema>;
export type TranslationFeedback = z.infer<typeof translationFeedbackSchema>;
export type FeedbackCreateInput = z.infer<typeof feedbackCreateInputSchema>;
export type FeedbackResolveInput = z.infer<typeof feedbackResolveInputSchema>;
export type ParagraphEditInput = z.infer<typeof paragraphEditInputSchema>;
