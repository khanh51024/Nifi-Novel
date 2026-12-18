import { z } from "zod";
import { uuidSchema } from "../schemas/common";
import { takedownEmailSchema, takedownUrlSchema } from "../schemas/takedown";
import { novelSummarySchema } from "./catalog";
import { publicUserSchema } from "./community";
import { reportStatusSchema } from "./moderation";

const timestampSchema = z.iso.datetime({ offset: true });

export const takedownCreatedSchema = z.object({ id: uuidSchema });
export const modTakedownSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  email: takedownEmailSchema,
  url: takedownUrlSchema,
  novel: novelSummarySchema.pick({ id: true, slug: true, title: true }).nullable(),
  description: z.string(),
  status: reportStatusSchema,
  createdAt: timestampSchema,
  handledAt: timestampSchema.nullable(),
  handledBy: publicUserSchema.nullable(),
  note: z.string().nullable(),
  queueId: uuidSchema.nullable(),
});
export const modTakedownPageSchema = z.object({
  items: z.array(modTakedownSchema),
  nextCursor: z.string().min(1).nullable(),
});

export const authorRequestStatusSchema = z.enum(["pending", "approved", "rejected"]);
export const authorRequestSchema = z.object({
  id: uuidSchema,
  status: authorRequestStatusSchema,
  message: z.string(),
  reason: z.string().nullable(),
  createdAt: timestampSchema,
  decidedAt: timestampSchema.nullable(),
});
export const myAuthorRequestSchema = authorRequestSchema.nullable();

export type TakedownCreated = z.infer<typeof takedownCreatedSchema>;
export type ModTakedown = z.infer<typeof modTakedownSchema>;
export type ModTakedownPage = z.infer<typeof modTakedownPageSchema>;
export type AuthorRequestStatus = z.infer<typeof authorRequestStatusSchema>;
export type AuthorRequest = z.infer<typeof authorRequestSchema>;
export type MyAuthorRequest = z.infer<typeof myAuthorRequestSchema>;
