import { z } from "zod";
import { termStatusSchema } from "../contracts/glossary";
import { paginationSchema, uuidSchema } from "./common";

export { termProposeInputSchema, termDecisionInputSchema } from "../contracts/glossary";

export const termListQuerySchema = paginationSchema.extend({ status: termStatusSchema.optional() });
export type TermListQuery = z.infer<typeof termListQuerySchema>;

export const glossaryCursorSchema = z.strictObject({
  createdAt: z.iso.datetime({ offset: true }),
  id: uuidSchema,
});
