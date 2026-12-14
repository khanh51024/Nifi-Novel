import { z } from "zod";
import { termStatusSchema } from "../contracts/glossary";
import { paginationSchema } from "./common";

export { termProposeInputSchema, termDecisionInputSchema } from "../contracts/glossary";

export const termListQuerySchema = paginationSchema.extend({ status: termStatusSchema.optional() });
export type TermListQuery = z.infer<typeof termListQuerySchema>;
