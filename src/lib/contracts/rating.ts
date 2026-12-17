import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { moderationStatusSchema, publicUserSchema } from "./community";

export const ratingSchema = z.object({
  id: uuidSchema,
  novelId: uuidSchema,
  user: publicUserSchema.nullable(),
  score: z.int().min(1).max(5),
  review: z.string().nullable(),
  moderationStatus: moderationStatusSchema.exclude(["draft"]),
  isMine: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export const ratingPageSchema = z.object({
  items: z.array(ratingSchema),
  nextCursor: z.string().min(1).nullable(),
  mine: ratingSchema.nullable(),
});

export type Rating = z.infer<typeof ratingSchema>;
export type RatingPage = z.infer<typeof ratingPageSchema>;
