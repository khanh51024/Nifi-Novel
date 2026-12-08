import { z } from "zod";

export const uuidSchema = z.uuid();
export const idempotencyKeySchema = z.string().min(8).max(100);
export const paginationSchema = z.strictObject({
  cursor: z.base64url().min(1).optional(),
  limit: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
    .pipe(z.number().int().min(1).max(100)).default(20),
});
