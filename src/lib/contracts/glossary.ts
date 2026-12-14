import { z } from "zod";
import { uuidSchema } from "../schemas/common";
import { translationFeedbackSchema } from "./translation";

export const termTypeSchema = z.enum(["person", "place", "sect", "skill", "item", "realm", "other"]);
export const termStatusSchema = z.enum(["proposed", "approved", "rejected", "superseded"]);

const termTextSchema = z.string().normalize().min(1).refine((value) => [...value].length <= 100);
const noteSchema = z.string().refine((value) => [...value].length <= 300);
const aliasesSchema = z.array(z.string()).max(10);
const prioritySchema = z.int32().min(0).max(100);
const dateSchema = z.iso.datetime({ offset: true });

export const glossaryTermSchema = z.object({
  id: uuidSchema,
  glossaryId: uuidSchema,
  sourceTerm: z.string(),
  targetTerm: z.string(),
  termType: termTypeSchema,
  aliases: aliasesSchema,
  status: termStatusSchema,
  replacesTermId: uuidSchema.nullable(),
  proposedBy: z.object({ username: z.string(), displayName: z.string() }).nullable(),
  note: noteSchema.nullable(),
  priority: prioritySchema,
  createdAt: dateSchema,
  decidedAt: dateSchema.nullable(),
});

export const termProposeInputSchema = z.strictObject({
  sourceTerm: termTextSchema,
  targetTerm: termTextSchema,
  termType: termTypeSchema.default("other"),
  aliases: aliasesSchema.default([]),
  note: noteSchema.optional(),
  priority: prioritySchema.default(50),
  replacesTermId: uuidSchema.optional(),
});

export const termDecisionInputSchema = z.strictObject({
  decision: termStatusSchema.extract(["approved", "rejected"]),
  note: noteSchema.optional(),
});

export const termImportResultSchema = z.object({
  inserted: z.int32().nonnegative(),
  skipped: z.int32().nonnegative(),
  errors: z.array(z.object({ line: z.int32().positive(), message: z.string() })),
});

export type TermType = z.infer<typeof termTypeSchema>;
export type TermStatus = z.infer<typeof termStatusSchema>;
export type GlossaryTerm = z.infer<typeof glossaryTermSchema>;
export type TermProposeInput = z.infer<typeof termProposeInputSchema>;
export type TermDecisionInput = z.infer<typeof termDecisionInputSchema>;
export type TermImportResult = z.infer<typeof termImportResultSchema>;

export {
  feedbackCreateInputSchema, feedbackResolveInputSchema, paragraphEditInputSchema, translationFeedbackSchema,
} from "./translation";
export type { FeedbackCreateInput, FeedbackResolveInput, ParagraphEditInput, TranslationFeedback } from "./translation";

export const novelGlossarySchema = z.object({
  glossaryId: uuidSchema.nullable(),
  sourceLang: z.enum(["en", "zh", "vi"]),
  version: z.int32().positive().nullable(),
});

export const glossaryTermCreatedSchema = z.object({
  id: uuidSchema,
  glossaryId: uuidSchema,
  status: termStatusSchema.extract(["proposed", "approved"]),
});
export type NovelGlossary = z.infer<typeof novelGlossarySchema>;
export type GlossaryTermCreated = z.infer<typeof glossaryTermCreatedSchema>;

export const studioTranslationFeedbackSchema = translationFeedbackSchema.extend({
  sourceParagraph: z.string().nullable(),
  translatedParagraph: z.string().nullable(),
});
export type StudioTranslationFeedback = z.infer<typeof studioTranslationFeedbackSchema>;
