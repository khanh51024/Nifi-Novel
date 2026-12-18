import { z } from "zod";
import { uuidSchema } from "../schemas/common";
import { chapterDraftSchema, chapterStateSchema, CHAPTER_BATCH_MAX, novelStateSchema } from "../schemas/studio";
import { novelCardSchema, sourceLangSchema, tocItemSchema } from "./catalog";

export const COVER_MAX_BYTES = 2 * 1024 * 1024;
export const COVER_MAX_PIXELS = 25_000_000;
export const COVER_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
export const CHAPTER_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

const timestampSchema = z.iso.datetime({ offset: true });
const countSchema = z.int().nonnegative();
const pendingRevisionSchema = z.object({ id: uuidSchema, createdAt: timestampSchema });
const lastDecisionSchema = z.object({
  queueId: uuidSchema,
  approved: z.boolean(),
  reason: z.string().nullable(),
  decidedAt: timestampSchema,
  canAppeal: z.boolean(),
});

export const novelCreatedSchema = novelCardSchema.pick({ id: true, slug: true });
export const novelUpdateResultSchema = z.discriminatedUnion("applied", [
  z.object({ applied: z.literal("direct"), revisionId: z.null() }),
  z.object({ applied: z.literal("revision"), revisionId: uuidSchema }),
]);

const coverPathSchema = z.string().refine((path) => {
  const [novelId, filename, extra] = path.split("/");
  return extra === undefined && uuidSchema.safeParse(novelId).success
    && /^[a-f0-9]{16,64}\.webp$/.test(filename ?? "");
});
export const coverUploadResultSchema = z.object({
  coverPath: coverPathSchema,
  previewUrl: z.string().min(1),
  width: z.literal(600),
  height: z.literal(900),
});

export const studioNovelSchema = novelCardSchema.pick({
  id: true, slug: true, title: true, coverUrl: true, genres: true, status: true, isMature: true, updatedAt: true,
}).extend({
  coverPreviewUrl: z.string().nullable(),
  state: novelStateSchema,
  isHidden: z.boolean(),
  chapterCounts: z.object({ draft: countSchema, pending: countSchema, published: countSchema, rejected: countSchema }),
  pendingRevision: pendingRevisionSchema.nullable(),
  lastDecision: lastDecisionSchema.nullable(),
  viewsTotal: countSchema,
});

/** GET /studio/novels/{id}: bản đang áp dụng (công khai hoặc nháp) để điền form UI-14; chủ truyện hoặc QT. */
export const studioNovelDetailSchema = studioNovelSchema.extend({
  titleOriginal: z.string().nullable(),
  altTitles: z.array(z.string()),
  authorName: z.string().nullable(),
  sourceLang: sourceLangSchema,
  originLang: sourceLangSchema.nullable(),
  description: z.string().nullable(),
  rightsConfirmedAt: timestampSchema.nullable(),
});

export const studioNovelPageSchema = z.object({
  items: z.array(studioNovelSchema),
  nextCursor: z.string().min(1).nullable(),
});

export const studioStatsSchema = z.object({
  days: z.array(z.object({ date: z.iso.date(), views: countSchema })),
  total: countSchema,
});

export const withdrawResultSchema = z.object({ withdrawn: z.enum(["submission", "revision"]) });
export const chapterCreateResultSchema = z.object({ ids: z.array(uuidSchema).min(1).max(CHAPTER_BATCH_MAX) });
export const chapterImportResultSchema = z.object({
  // Nội dung xem trước có thể vượt CHAPTER_CONTENT_MAX (F14 2a): giao diện chặn tạo, không tự cắt.
  chapters: z.array(chapterDraftSchema.extend({ content: z.string().min(1).max(5 * 1024 * 1024) }))
    .max(CHAPTER_BATCH_MAX),
  truncated: z.boolean(),
  warnings: z.array(z.string()),
});

export const chapterSubmitResultSchema = z.object({ submitted: countSchema.max(CHAPTER_BATCH_MAX) });
export const chapterUpdateResultSchema = novelUpdateResultSchema;

export const studioChapterSchema = tocItemSchema.extend({
  title: z.string().nullable(),
  state: chapterStateSchema,
  charCount: countSchema,
  pendingRevision: pendingRevisionSchema.nullable(),
  lastDecision: lastDecisionSchema.nullable(),
  duplicateWarning: z.object({
    kind: z.enum(["exact", "near"]),
    distance: countSchema,
  }).nullable(),
  updatedAt: timestampSchema,
});

export const studioChapterPageSchema = studioNovelPageSchema.extend({ items: z.array(studioChapterSchema) });
export const studioChapterDetailSchema = studioChapterSchema.extend({
  content: z.string(),
  pendingRevisionContent: z.string().nullable(),
});

export type NovelStatus = z.infer<typeof novelCardSchema.shape.status>;
export type NovelCreated = z.infer<typeof novelCreatedSchema>;
export type NovelUpdateResult = z.infer<typeof novelUpdateResultSchema>;
export type CoverUploadResult = z.infer<typeof coverUploadResultSchema>;
export type StudioNovel = z.infer<typeof studioNovelSchema>;
export type StudioNovelDetail = z.infer<typeof studioNovelDetailSchema>;
export type StudioNovelPage = z.infer<typeof studioNovelPageSchema>;
export type StudioStats = z.infer<typeof studioStatsSchema>;
export type WithdrawResult = z.infer<typeof withdrawResultSchema>;
export type ChapterCreateResult = z.infer<typeof chapterCreateResultSchema>;
export type ChapterImportResult = z.infer<typeof chapterImportResultSchema>;
export type ChapterSubmitResult = z.infer<typeof chapterSubmitResultSchema>;
export type ChapterUpdateResult = z.infer<typeof chapterUpdateResultSchema>;
export type StudioChapter = z.infer<typeof studioChapterSchema>;
export type StudioChapterPage = z.infer<typeof studioChapterPageSchema>;
export type StudioChapterDetail = z.infer<typeof studioChapterDetailSchema>;
