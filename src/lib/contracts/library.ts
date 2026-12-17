import { z } from "zod";
import { novelCardSchema, novelSummarySchema, tocItemSchema } from "./catalog";
import { uuidSchema } from "@/lib/schemas/common";
import {
  bookmarkExcerptSchema,
  bookmarkNoteSchema,
  historySyncItemSchema,
  type bookmarkCreateSchema,
  type bookmarkPatchSchema,
  type favoriteInputSchema,
  type historySyncInputSchema,
  type progressInputSchema,
  type readerSettingsSchema,
  type userSettingsResponseSchema,
  type settingsUpdateSchema,
} from "@/lib/schemas/library";

export {
  DEFAULT_VOICE_SETTINGS, readerSettingsSchema, settingsUpdateSchema,
  userSettingsResponseSchema as userSettingsSchema, voiceSettingsSchema,
} from "@/lib/schemas/library";
export type { VoiceSettings } from "@/lib/schemas/library";

const chapterSummarySchema = tocItemSchema.pick({ number: true, title: true });
const timestampSchema = z.iso.datetime({ offset: true });

export const historyItemSchema = historySyncItemSchema.extend({
  novel: novelSummarySchema.nullable(),
  chapter: chapterSummarySchema.nullable(),
  updatedAt: timestampSchema,
});

export const historyPageSchema = z.object({
  items: z.array(historyItemSchema),
  nextCursor: z.base64url().min(1).nullable(),
});

export const favoriteItemSchema = z.object({
  novelId: uuidSchema,
  novel: novelCardSchema.nullable(),
  notifyNewChapter: z.boolean(),
  createdAt: timestampSchema,
  hasUnreadChapters: z.boolean(),
});

export const bookmarkSchema = z.object({
  id: uuidSchema,
  novelId: uuidSchema,
  chapterId: uuidSchema,
  novel: novelSummarySchema.nullable(),
  chapter: chapterSummarySchema.nullable(),
  paragraphIndex: historySyncItemSchema.shape.paragraphIndex,
  excerpt: bookmarkExcerptSchema,
  note: bookmarkNoteSchema,
  createdAt: timestampSchema,
});

export type HistoryItem = z.infer<typeof historyItemSchema>;
export type ProgressInput = z.infer<typeof progressInputSchema>;
export type FavoriteItem = z.infer<typeof favoriteItemSchema>;
export type FavoriteInput = z.infer<typeof favoriteInputSchema>;
export type Bookmark = z.infer<typeof bookmarkSchema>;
export type BookmarkCreate = z.infer<typeof bookmarkCreateSchema>;
export type BookmarkPatch = z.infer<typeof bookmarkPatchSchema>;
export type ReaderSettings = z.infer<typeof readerSettingsSchema>;
export type UserSettings = z.infer<typeof userSettingsResponseSchema>;
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;
export type HistorySyncInput = z.infer<typeof historySyncInputSchema>;

export const DEFAULT_READER_SETTINGS: Readonly<ReaderSettings> = {
  theme: "system",
  backgroundColor: "#ffffff",
  textColor: "#171717",
  fontFamily: "serif",
  fontSize: 18,
  lineHeight: 1.8,
  paragraphSpacing: 1,
  contentWidth: "medium",
  textAlign: "left",
  readingMode: "scroll",
  displayLanguage: "translation",
  indentFirstLine: false,
  keepAwake: "while-listening",
};
