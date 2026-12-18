import { z } from "zod";
import { reportStatusSchema } from "../contracts/moderation";
import { uuidSchema } from "./common";
import { p5PaginationSchema, p5TextSchema } from "./studio";

export const takedownUrlSchema = z.string().max(500).pipe(z.url({ protocol: /^https?$/ }));
export const takedownEmailSchema = z.string().max(320).pipe(z.email());
export const takedownInputSchema = z.strictObject({
  name: p5TextSchema(1, 100),
  email: takedownEmailSchema,
  url: takedownUrlSchema,
  novelId: uuidSchema.nullable(),
  description: p5TextSchema(20, 5000),
  truthConfirmed: z.literal(true),
  // Rỗng chỉ hợp lệ khi máy chủ bỏ qua siteverify (localhost + chưa đặt TURNSTILE_SECRET_KEY); nơi khác bị từ chối ở server.
  turnstileToken: z.string().max(2048),
});

export const modTakedownQuerySchema = p5PaginationSchema.extend({ status: reportStatusSchema.optional() });
export const takedownDecisionInputSchema = z.strictObject({
  remove: z.boolean(),
  note: p5TextSchema(1, 1000),
  novelId: uuidSchema.nullable(),
});

export function takedownDecisionSchemaFor(existingNovelId: string | null) {
  return takedownDecisionInputSchema.refine(
    ({ remove, novelId }) => !remove || novelId !== null || existingNovelId !== null,
    { path: ["novelId"], message: "A novel is required for removal" },
  );
}

export const authorRequestInputSchema = z.strictObject({ message: p5TextSchema(20, 2000) });

export type TakedownInput = z.infer<typeof takedownInputSchema>;
export type ModTakedownQuery = z.infer<typeof modTakedownQuerySchema>;
export type TakedownDecisionInput = z.infer<typeof takedownDecisionInputSchema>;
export type AuthorRequestInput = z.infer<typeof authorRequestInputSchema>;
