import { z } from "zod";
import {
  chapterNumberSchema,
  genreSlugSchema,
  novelStatusSchema,
  rankingTypeSchema,
  sourceLangSchema,
} from "@/lib/contracts/catalog";
import { paginationSchema } from "./common";

const queryInteger = z.union([
  z.number(),
  z.string().regex(/^\d+$/).transform(Number),
]);

const catalogPaginationSchema = paginationSchema.extend({
  limit: queryInteger.pipe(z.number().int().min(1).max(50)).default(20),
});

export const searchQuerySchema = catalogPaginationSchema.extend({
  q: z.string().max(200).trim().optional(),
  genres: z.string().transform((value) => value === "" ? [] : value.split(","))
    .pipe(z.array(genreSlugSchema).max(10)).optional(),
  status: novelStatusSchema.optional(),
  lang: sourceLangSchema.optional(),
  viOnly: z.stringbool({ truthy: ["true", "1"], falsy: ["false", "0"] }).default(false),
  minChapters: queryInteger.pipe(z.int32().nonnegative()).optional(),
  author: z.string().max(200).trim().optional(),
  sort: z.enum(["relevance", "updated", "new", "favorites", "views", "trending", "rating"])
    .default("updated"),
});

export const tocQuerySchema = z.strictObject({
  from: queryInteger.pipe(chapterNumberSchema).default(1),
  to: queryInteger.pipe(chapterNumberSchema).optional(),
}).transform(({ from, to }) => ({ from, to: to ?? Math.min(from + 199, 2_147_483_647) }))
  .refine(({ from, to }) => to >= from && to - from < 200, {
    path: ["to"],
    message: "Chapter range must contain between 1 and 200 numbers",
  });

export const rankingQuerySchema = catalogPaginationSchema.pick({ limit: true }).extend({
  type: rankingTypeSchema.default("trending"),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;
export type TocQuery = z.infer<typeof tocQuerySchema>;
export type RankingQuery = z.infer<typeof rankingQuerySchema>;
