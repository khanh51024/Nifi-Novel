import { z } from "zod";
import { notificationTypeSchema } from "@/lib/contracts/notifications";
import { communityPaginationSchema } from "./community";

export const notificationListQuerySchema = communityPaginationSchema.extend({
  type: notificationTypeSchema.optional(),
  unreadOnly: z.union([z.boolean(), z.stringbool({ truthy: ["true"], falsy: ["false"] })]).optional(),
});

export const markReadInputSchema = z.union([
  z.strictObject({ ids: z.array(z.int().positive()).min(1).max(100) }),
  z.strictObject({ all: z.literal(true) }),
]);

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type MarkReadInput = z.infer<typeof markReadInputSchema>;
