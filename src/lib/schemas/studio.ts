import { z } from "zod";
import { chapterNumberSchema, genreSlugSchema, novelStatusSchema, sourceLangSchema } from "../contracts/catalog";
import { moderationStatusSchema } from "../contracts/community";
import { paginationSchema, uuidSchema } from "./common";
import { sanitizeCommentText } from "./community";

export const novelStateSchema = moderationStatusSchema;
export const chapterStateSchema = moderationStatusSchema;

export const CHAPTER_BATCH_MAX = 200;
export const CHAPTER_CONTENT_MAX = 100_000;

export function p5TextSchema(min: number, max: number) {
  return z.string()
    .transform((value) => sanitizeCommentText(value.replace(/\r\n?/g, "\n").replace(/\u061c/gu, "")))
    .refine((value) => {
      const length = [...value].length;
      return length >= min && length <= max;
    }, `Expected ${min}–${max} characters`);
}

export const p5PaginationSchema = paginationSchema.extend({
  cursor: z.string().min(1).optional(),
  limit: paginationSchema.shape.limit.unwrap().pipe(z.int().max(50)).default(20),
});

function hasPatchFields(input: object): boolean {
  return Object.values(input).some((value) => value !== undefined);
}

const novelDraftFieldsSchema = z.strictObject({
  title: p5TextSchema(1, 200),
  titleOriginal: p5TextSchema(0, 300).nullable(),
  altTitles: z.array(p5TextSchema(1, 300)).max(10),
  authorName: p5TextSchema(0, 200).nullable(),
  sourceLang: sourceLangSchema,
  originLang: sourceLangSchema.nullable(),
  description: p5TextSchema(0, 5000).nullable(),
  genres: z.array(genreSlugSchema).min(1).max(5),
  isMature: z.boolean(),
  status: novelStatusSchema,
});

export const novelDraftInputSchema = novelDraftFieldsSchema.extend({
  rightsConfirmed: z.literal(true),
}).refine(({ sourceLang, originLang }) => sourceLang === "vi" || originLang === null, { path: ["originLang"] });

export const novelUpdateInputSchema = novelDraftFieldsSchema.partial()
  .refine(hasPatchFields)
  .refine(({ sourceLang, originLang }) => sourceLang === undefined || sourceLang === "vi" || originLang == null, {
    path: ["originLang"],
  });

export const studioNovelListQuerySchema = p5PaginationSchema.extend({ state: novelStateSchema.optional() });

export const studioStatsQuerySchema = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
}).refine(({ from, to }) => {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  return days >= 1 && days <= 90;
}, { path: ["to"], message: "Expected an inclusive range of 1–90 days" });

export const withdrawInputSchema = z.strictObject({
  targetType: z.enum(["novel", "chapter"]),
  targetId: uuidSchema,
});

const chapterFieldsSchema = z.strictObject({
  title: p5TextSchema(0, 200).nullable(),
  label: p5TextSchema(0, 50).nullable(),
  volume: z.int().min(1).max(999).nullable(),
  content: p5TextSchema(1, CHAPTER_CONTENT_MAX),
});

export const chapterDraftSchema = chapterFieldsSchema.extend({ number: chapterNumberSchema.optional() });
export const chapterCreateInputSchema = z.strictObject({
  chapters: z.array(chapterDraftSchema).min(1).max(CHAPTER_BATCH_MAX),
});

export const chapterSubmitInputSchema = z.strictObject({
  chapterIds: z.array(uuidSchema).min(1).max(CHAPTER_BATCH_MAX),
});

export const chapterOrderInputSchema = z.strictObject({
  order: z.array(uuidSchema.transform((id) => id.toLowerCase())).min(1).max(10_000)
    .refine((ids) => new Set(ids).size === ids.length, "Chapter IDs must be unique"),
});

export const chapterUpdateInputSchema = chapterFieldsSchema.partial().refine(hasPatchFields);

export const studioChapterListQuerySchema = p5PaginationSchema.extend({
  status: chapterStateSchema.optional(),
  // Không đi qua paginationSchema (tối đa 100): danh sách chương studio cho phép tới CHAPTER_BATCH_MAX.
  limit: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
    .pipe(z.int().min(1).max(CHAPTER_BATCH_MAX)).default(20),
});

export type NovelState = z.infer<typeof novelStateSchema>;
export type ChapterState = z.infer<typeof chapterStateSchema>;
export type NovelDraftInput = z.infer<typeof novelDraftInputSchema>;
export type NovelUpdateInput = z.infer<typeof novelUpdateInputSchema>;
export type StudioNovelListQuery = z.infer<typeof studioNovelListQuerySchema>;
export type StudioStatsQuery = z.infer<typeof studioStatsQuerySchema>;
export type WithdrawInput = z.infer<typeof withdrawInputSchema>;
export type ChapterDraft = z.infer<typeof chapterDraftSchema>;
export type ChapterCreateInput = z.infer<typeof chapterCreateInputSchema>;
export type ChapterSubmitInput = z.infer<typeof chapterSubmitInputSchema>;
export type ChapterOrderInput = z.infer<typeof chapterOrderInputSchema>;
export type ChapterUpdateInput = z.infer<typeof chapterUpdateInputSchema>;
export type StudioChapterListQuery = z.infer<typeof studioChapterListQuerySchema>;
