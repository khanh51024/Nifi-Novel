import { z } from "zod";
import { targetTypeSchema } from "@/lib/contracts/community";
import { contentHashSchema, queueSourceSchema, queueStatusSchema, reportStatusSchema } from "@/lib/contracts/moderation";
import { communityPaginationSchema } from "./community";

export const queueQuerySchema = communityPaginationSchema.extend({
  type: targetTypeSchema.optional(),
  source: queueSourceSchema.optional(),
  status: queueStatusSchema.default("pending"),
});
export const modReportQuerySchema = communityPaginationSchema.extend({
  status: reportStatusSchema.optional(),
  targetType: targetTypeSchema.optional(),
});

const noteSchema = z.string().trim().refine((value) => [...value].length <= 500);
const requiredNoteSchema = noteSchema.refine((value) => value.length > 0);

export const queueDecisionInputSchema = z.strictObject({
  approve: z.boolean(),
  reason: noteSchema.nullable(),
  contentHash: contentHashSchema,
}).refine(({ approve, reason }) => approve || !!reason, {
  path: ["reason"], message: "Rejection requires a reason",
});

export const reportDecisionInputSchema = z.strictObject({
  action: z.enum(["dismiss", "uphold"]),
  note: noteSchema.nullable(),
});
export const commentVisibilityInputSchema = z.strictObject({
  visible: z.boolean(),
  reason: requiredNoteSchema,
});
export const warnInputSchema = z.strictObject({ message: requiredNoteSchema });
export const muteInputSchema = z.strictObject({ until: z.iso.datetime({ offset: true }), reason: requiredNoteSchema });
export const banInputSchema = muteInputSchema.extend({ until: z.iso.datetime({ offset: true }).nullable() });
export const appealInputSchema = z.strictObject({
  message: z.string().trim().min(1).refine((value) => [...value].length <= 1000),
});

export type QueueQuery = z.infer<typeof queueQuerySchema>;
export type ModReportQuery = z.infer<typeof modReportQuerySchema>;
export type QueueDecisionInput = z.infer<typeof queueDecisionInputSchema>;
export type ReportDecisionInput = z.infer<typeof reportDecisionInputSchema>;
export type CommentVisibilityInput = z.infer<typeof commentVisibilityInputSchema>;
export type WarnInput = z.infer<typeof warnInputSchema>;
export type MuteInput = z.infer<typeof muteInputSchema>;
export type BanInput = z.infer<typeof banInputSchema>;
export type AppealInput = z.infer<typeof appealInputSchema>;
