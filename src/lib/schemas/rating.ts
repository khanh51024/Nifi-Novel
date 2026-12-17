import { z } from "zod";
import { ratingSchema } from "@/lib/contracts/rating";
import { communityPaginationSchema } from "./community";

export const ratingInputSchema = z.strictObject({
  score: ratingSchema.shape.score,
  review: z.string().normalize().refine((value) => [...value].length <= 1000).nullable(),
});
export const ratingListQuerySchema = communityPaginationSchema;

export type RatingInput = z.infer<typeof ratingInputSchema>;
export type RatingListQuery = z.infer<typeof ratingListQuerySchema>;
