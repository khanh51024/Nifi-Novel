import { z } from "zod";
import { targetTypeSchema } from "../contracts/community";
import { uuidSchema } from "./common";

export const contentTypeSchema = targetTypeSchema.extract(["novel", "chapter", "comment", "rating"]);
export const contentStatusParamsSchema = z.strictObject({ type: contentTypeSchema, id: uuidSchema });

export type ContentType = z.infer<typeof contentTypeSchema>;
export type ContentStatusParams = z.infer<typeof contentStatusParamsSchema>;
