import { z } from "zod";
import { feedbackStatusSchema } from "../contracts/translation";
import { paginationSchema } from "./common";

export {
  translateRequestSchema, feedbackCreateInputSchema, feedbackResolveInputSchema, paragraphEditInputSchema,
} from "../contracts/translation";

export const feedbackListQuerySchema = paginationSchema.extend({ status: feedbackStatusSchema.optional() });
export type FeedbackListQuery = z.infer<typeof feedbackListQuerySchema>;
