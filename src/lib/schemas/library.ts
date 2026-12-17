import { z } from "zod";
import {
  legacyNotificationPrefsSchema, notificationPrefsInputSchema, notificationPrefsSchema, toStoredNotificationPrefs,
} from "@/lib/contracts/notifications";
import { uuidSchema } from "./common";

export const progressInputSchema = z.strictObject({
  chapterId: uuidSchema,
  paragraphIndex: z.int32().nonnegative(),
  percent: z.number().min(0).max(1),
  clientTs: z.iso.datetime({ offset: true }),
});

export const historySyncItemSchema = progressInputSchema.extend({ novelId: uuidSchema });
export const historySyncInputSchema = z.strictObject({
  items: z.array(historySyncItemSchema).max(200),
});

export const favoriteInputSchema = z.strictObject({
  notifyNewChapter: z.boolean().optional(),
});

export const bookmarkExcerptSchema = z.string().min(1)
  .refine((text) => [...text].length <= 80, "Excerpt must contain at most 80 characters");
export const bookmarkNoteSchema = z.string()
  .refine((text) => [...text].length <= 300, "Note must contain at most 300 characters")
  .nullable();

export const bookmarkCreateSchema = z.strictObject({
  chapterId: uuidSchema,
  paragraphIndex: progressInputSchema.shape.paragraphIndex,
  excerpt: bookmarkExcerptSchema,
  note: bookmarkNoteSchema.optional(),
});

export const bookmarkPatchSchema = z.strictObject({ note: bookmarkNoteSchema });

const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
export const readerSettingsSchema = z.strictObject({
  theme: z.enum(["system", "light", "sepia", "soft-blue", "dark", "oled", "custom"]),
  backgroundColor: colorSchema,
  textColor: colorSchema,
  fontFamily: z.enum(["serif", "sans-serif", "accessible", "system"]),
  fontSize: z.number().int().min(14).max(32),
  lineHeight: z.number().min(1.4).max(2.2),
  paragraphSpacing: z.number().min(0.5).max(2),
  contentWidth: z.enum(["narrow", "medium", "wide", "full"]),
  textAlign: z.enum(["left", "justify"]),
  readingMode: z.enum(["scroll", "paginated"]),
  displayLanguage: z.enum(["translation", "original", "bilingual"]),
  indentFirstLine: z.boolean(),
  keepAwake: z.enum(["off", "while-listening", "always"]),
});

const defaultLanguageVoice = { voiceURI: null, rate: 1, pitch: 1, volume: 1 };
const languageVoiceSchema = z.object({
  voiceURI: z.string().nullable().default(defaultLanguageVoice.voiceURI),
  rate: z.number().min(0.5).max(2).default(defaultLanguageVoice.rate),
  pitch: z.number().min(0).max(2).default(defaultLanguageVoice.pitch),
  volume: z.number().min(0).max(1).default(defaultLanguageVoice.volume),
});

export const voiceSettingsSchema = z.object({
  vi: languageVoiceSchema.prefault({}),
  en: languageVoiceSchema.prefault({}),
  zh: languageVoiceSchema.prefault({}),
  offlineOnly: z.boolean().default(true),
  autoNextChapter: z.boolean().default(false),
  sleepMinutes: z.literal([0, 15, 30, 45, 60]).default(0),
  highlight: z.boolean().default(true),
});

export type VoiceSettings = z.infer<typeof voiceSettingsSchema>;
export const DEFAULT_VOICE_SETTINGS: Readonly<VoiceSettings> = voiceSettingsSchema.parse({});

// Preserve legacy settings on the wire. Consumers can normalize them with voiceSettingsSchema.
const legacyVoiceSettingsSchema = z.looseObject({}).refine(
  (value) => Object.keys(voiceSettingsSchema.shape).every((key) => !Object.hasOwn(value, key)),
);

export const userSettingsResponseSchema = z.strictObject({
  reader: readerSettingsSchema,
  voice: z.union([legacyVoiceSettingsSchema, voiceSettingsSchema]),
  notify: z.union([legacyNotificationPrefsSchema, notificationPrefsInputSchema]),
  showMature: z.boolean(),
});

export const settingsUpdateSchema = userSettingsResponseSchema.extend({
  notify: z.union([notificationPrefsInputSchema, legacyNotificationPrefsSchema.pipe(notificationPrefsSchema)]),
}).partial();

// The existing PUT handler passes this output directly to api.update_settings.
export const userSettingsSchema = userSettingsResponseSchema.extend({
  notify: z.union([
    legacyNotificationPrefsSchema,
    notificationPrefsInputSchema.transform(toStoredNotificationPrefs),
  ]),
});
