import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";

export const sourceLangSchema = z.enum(["en", "zh", "vi"]);
export const novelStatusSchema = z.enum(["ongoing", "completed", "hiatus"]);
export const novelSlugSchema = z.string().regex(/^[a-z0-9-]{1,120}$/);
export const genreSlugSchema = z.string().regex(/^[a-z0-9-]{1,60}$/);
export const chapterNumberSchema = z.int32().positive();
const timestampSchema = z.iso.datetime({ offset: true });

const genreLabelSchema = z.object({
  slug: genreSlugSchema,
  name: z.string(),
});

export const genreSchema = genreLabelSchema.extend({
  description: z.string().nullable(),
  sortOrder: z.number().int(),
});

export const novelCardSchema = z.object({
  id: uuidSchema,
  slug: novelSlugSchema,
  title: z.string(),
  titleOriginal: z.string().nullable(),
  coverUrl: z.string().nullable(),
  genres: z.array(genreSlugSchema),
  status: novelStatusSchema,
  sourceLang: sourceLangSchema,
  chapterCount: z.number().int().nonnegative(),
  favoriteCount: z.number().int().nonnegative(),
  ratingAvg: z.number().min(1).max(5).nullable(),
  isMature: z.boolean(),
  hasVietnamese: z.boolean(),
  updatedAt: timestampSchema,
});

export const novelPageSchema = z.object({
  items: z.array(novelCardSchema),
  nextCursor: z.base64url().min(1).nullable(),
});

export const tocItemSchema = z.object({
  id: uuidSchema,
  number: chapterNumberSchema,
  label: z.string().nullable(),
  volume: z.number().int().positive().nullable(),
  title: z.string(),
  publishedAt: timestampSchema.nullable(),
});

export const tocRangeSchema = z.object({
  items: z.array(tocItemSchema),
  total: z.number().int().nonnegative(),
  from: chapterNumberSchema,
  to: chapterNumberSchema,
});

export const novelDetailSchema = novelCardSchema.extend({
  genres: z.array(genreLabelSchema),
  description: z.string().nullable(),
  authorName: z.string().nullable(),
  uploader: z.object({
    id: uuidSchema,
    username: z.string(),
    displayName: z.string(),
  }).nullable(),
  ratingCount: z.number().int().nonnegative(),
  viewCount: z.number().int().nonnegative(),
  publishedAt: timestampSchema.nullable(),
  latestChapter: tocItemSchema.nullable(),
  firstChapter: tocItemSchema.nullable(),
});

export const novelResultSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ok"), novel: novelDetailSchema }),
  z.object({ kind: z.literal("redirect"), slug: novelSlugSchema }),
  z.object({ kind: z.literal("gone") }),
  z.object({ kind: z.literal("not_found") }),
]);

export const novelSummarySchema = novelCardSchema.pick({
  id: true,
  slug: true,
  title: true,
  coverUrl: true,
});

const translationSchema = z.object({
  id: uuidSchema,
  title: z.string().nullable(),
  // Partial translations can omit any index without shifting the other paragraphs.
  paragraphs: z.record(z.string().regex(/^(0|[1-9]\d*)$/), z.string()),
  status: z.enum(["processing", "done", "failed", "superseded"]),
  totalParagraphs: z.number().int().positive(),
  isSourceOutdated: z.boolean(),
  isStale: z.boolean(),
}).refine(
  ({ paragraphs, totalParagraphs }) =>
    Object.keys(paragraphs).every((index) => Number(index) < totalParagraphs),
  { path: ["paragraphs"], message: "Paragraph index exceeds the translation range" },
);

export const chapterPayloadSchema = z.object({
  novel: novelSummarySchema.extend({
    sourceLang: sourceLangSchema,
    isMature: z.boolean(),
  }),
  chapter: tocItemSchema.extend({
    novelId: uuidSchema,
    charCount: z.number().int().nonnegative(),
    paragraphs: z.array(z.string()),
  }),
  translation: translationSchema.nullable(),
  // false: bản dịch AI chưa được người hiệu đính, trang đặt noindex và sitemap bỏ qua.
  isIndexable: z.boolean(),
  prevNumber: chapterNumberSchema.nullable(),
  nextNumber: chapterNumberSchema.nullable(),
});

export const rankingTypeSchema = z.enum(["trending", "views7d", "favorites", "rating", "featured"]);

export type NovelCard = z.infer<typeof novelCardSchema>;
export type NovelDetail = z.infer<typeof novelDetailSchema>;
export type NovelResult = z.infer<typeof novelResultSchema>;
export type TocItem = z.infer<typeof tocItemSchema>;
export type TocRange = z.infer<typeof tocRangeSchema>;
export type ChapterPayload = z.infer<typeof chapterPayloadSchema>;
export type Genre = z.infer<typeof genreSchema>;
export type RankingType = z.infer<typeof rankingTypeSchema>;
