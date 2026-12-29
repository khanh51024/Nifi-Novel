import { describe, expect, it } from "vitest"
import { z } from "zod"

import {
  parseAnnouncement,
  parseAnnouncementList,
  parsePublicFeatureFlags,
  parseStoredAnnouncementsCache,
  parseUnreadCount,
} from "@/components/common/client-validators"
import { sanitizeReaderSettings } from "@/features/reader/reader-settings-store"
import {
  DEFAULT_READER_SETTINGS as LOCAL_DEFAULT_READER_SETTINGS,
  parseReaderSettings,
} from "@/features/reader/reader-settings-validator"
import { novelSummarySchema, tocItemSchema } from "@/lib/contracts/catalog"
import { publicFeatureFlagsSchema } from "@/lib/contracts/config"
import { DEFAULT_READER_SETTINGS as CONTRACT_DEFAULT_READER_SETTINGS } from "@/lib/contracts/library"
import {
  announcementSchema,
  unreadCountSchema,
} from "@/lib/contracts/notifications"
import { parseGuestHistoryItem } from "@/lib/history/guest-history"
import {
  historySyncItemSchema,
  readerSettingsSchema,
} from "@/lib/schemas/library"

const VALID_UUID_V4 = "550e8400-e29b-41d4-a716-446655440000"
const VALID_UUID_V7 = "01936b8e-7f00-7abc-8def-1234567890ab"
const NIL_UUID = "00000000-0000-0000-0000-000000000000"
const MAX_UUID = "ffffffff-ffff-ffff-ffff-ffffffffffff"

function expectParity<T>(
  schema: z.ZodType<T>,
  validator: (raw: unknown) => T | null,
  cases: ReadonlyArray<{ name: string; input: unknown }>
) {
  for (const { name, input } of cases) {
    const zodResult = schema.safeParse(input)
    const handResult = validator(input)
    if (zodResult.success) {
      expect(handResult, `Expected valid for case "${name}"`).toEqual(
        zodResult.data
      )
    } else {
      expect(handResult, `Expected null for case "${name}"`).toBeNull()
    }
  }
}

describe("client-validators parity with Zod schemas", () => {
  it("matches publicFeatureFlagsSchema (strictObject)", () => {
    expectParity(publicFeatureFlagsSchema, parsePublicFeatureFlags, [
      { name: "both false", input: { maintenance: false, giphy: false } },
      { name: "both true", input: { maintenance: true, giphy: true } },
      { name: "mixed", input: { maintenance: false, giphy: true } },
      {
        name: "extra field rejected (strict)",
        input: { maintenance: false, giphy: true, extra: 1 },
      },
      {
        name: "extra undefined field rejected (strict)",
        input: { maintenance: false, giphy: true, extra: undefined },
      },
      { name: "missing giphy", input: { maintenance: false } },
      { name: "missing maintenance", input: { giphy: true } },
      { name: "wrong type string", input: { maintenance: "false", giphy: true } },
      { name: "wrong type number", input: { maintenance: 0, giphy: 1 } },
      { name: "null", input: null },
      { name: "array", input: [] },
      { name: "primitive", input: "ok" },
    ])
  })

  it("matches unreadCountSchema (object strips extra fields)", () => {
    expectParity(unreadCountSchema, parseUnreadCount, [
      { name: "zero", input: { count: 0 } },
      { name: "positive int", input: { count: 42 } },
      { name: "max safe int", input: { count: Number.MAX_SAFE_INTEGER } },
      { name: "extra field stripped", input: { count: 7, extra: "ignored" } },
      { name: "negative", input: { count: -1 } },
      { name: "float", input: { count: 1.5 } },
      { name: "NaN", input: { count: Number.NaN } },
      { name: "Infinity", input: { count: Number.POSITIVE_INFINITY } },
      {
        name: "above max safe int",
        input: { count: Number.MAX_SAFE_INTEGER + 1 },
      },
      { name: "string number", input: { count: "5" } },
      { name: "missing count", input: {} },
      { name: "null", input: null },
      { name: "array", input: [1] },
    ])
  })

  it("matches announcementSchema & list & cache schemas", () => {
    const base = {
      id: VALID_UUID_V4,
      title: "Bảo trì hệ thống",
      body: "Dự kiến 15 phút",
      level: "warning" as const,
      startsAt: "2026-12-29T10:00:00+07:00",
      endsAt: "2026-12-29T12:00:00Z",
    }

    expectParity(announcementSchema, parseAnnouncement, [
      { name: "valid full", input: base },
      {
        name: "valid nullable body & endsAt",
        input: { ...base, id: VALID_UUID_V7, level: "info", body: null, endsAt: null },
      },
      { name: "valid nil uuid", input: { ...base, id: NIL_UUID } },
      { name: "valid max uuid", input: { ...base, id: MAX_UUID } },
      {
        name: "uppercase max uuid matches Zod",
        input: { ...base, id: MAX_UUID.toUpperCase() },
      },
      {
        name: "extra field stripped",
        input: { ...base, extraField: "should-strip" },
      },
      {
        name: "valid leap year Feb 29",
        input: { ...base, startsAt: "2024-02-29T23:59:59.123456+07:00" },
      },
      {
        name: "negative offset without colon rejected",
        input: { ...base, startsAt: "2026-06-15T08:30:00-0500" },
      },
      {
        name: "hour-only offset rejected",
        input: { ...base, startsAt: "2026-06-15T08:30:00+07" },
      },
      {
        name: "missing seconds rejected",
        input: { ...base, startsAt: "2026-06-15T08:30Z" },
      },
      {
        name: "valid negative offset with colon",
        input: { ...base, startsAt: "2026-06-15T08:30:00-05:00" },
      },
      {
        name: "invalid non-leap Feb 29",
        input: { ...base, startsAt: "2026-02-29T10:00:00Z" },
      },
      {
        name: "invalid April 31",
        input: { ...base, startsAt: "2026-04-31T10:00:00Z" },
      },
      {
        name: "missing timezone offset",
        input: { ...base, startsAt: "2026-12-29T10:00:00" },
      },
      {
        name: "lowercase z offset",
        input: { ...base, startsAt: "2026-12-29T10:00:00z" },
      },
      {
        name: "space separator instead of T",
        input: { ...base, startsAt: "2026-12-29 10:00:00Z" },
      },
      {
        name: "invalid hour 24",
        input: { ...base, startsAt: "2026-12-29T24:00:00Z" },
      },
      {
        name: "invalid endsAt datetime",
        input: { ...base, endsAt: "not-a-date" },
      },
      {
        name: "invalid uuid version 0",
        input: { ...base, id: "550e8400-e29b-01d4-a716-446655440000" },
      },
      {
        name: "invalid uuid version 9",
        input: { ...base, id: "550e8400-e29b-91d4-a716-446655440000" },
      },
      {
        name: "invalid uuid variant c",
        input: { ...base, id: "550e8400-e29b-41d4-c716-446655440000" },
      },
      { name: "invalid level", input: { ...base, level: "error" } },
      { name: "missing title", input: { ...base, title: undefined } },
      { name: "non-string body", input: { ...base, body: 123 } },
      { name: "null input", input: null },
    ])

    const listSchema = z.array(announcementSchema)
    expectParity(listSchema, parseAnnouncementList, [
      { name: "empty array", input: [] },
      { name: "valid list with extra key", input: [{ ...base, ignored: true }] },
      { name: "list with invalid element", input: [base, { ...base, id: "bad" }] },
      { name: "not an array", input: base },
    ])

    const cacheSchema = z.object({
      fetchedAt: z.number().finite(),
      items: z.array(announcementSchema),
    })
    expectParity(cacheSchema, parseStoredAnnouncementsCache, [
      { name: "valid cache", input: { fetchedAt: 1735450000000, items: [base] } },
      {
        name: "valid cache strips extra keys",
        input: {
          fetchedAt: 1735450000000,
          items: [{ ...base, extra: 1 }],
          extraOuter: true,
        },
      },
      { name: "NaN fetchedAt", input: { fetchedAt: Number.NaN, items: [] } },
      {
        name: "Infinity fetchedAt",
        input: { fetchedAt: Number.POSITIVE_INFINITY, items: [] },
      },
      { name: "invalid items", input: { fetchedAt: 123, items: "bad" } },
      { name: "null", input: null },
    ])
  })

  it("matches readerSettingsSchema (strictObject) and keeps DEFAULT_READER_SETTINGS in sync", () => {
    expect(LOCAL_DEFAULT_READER_SETTINGS).toEqual(
      CONTRACT_DEFAULT_READER_SETTINGS
    )

    const valid = { ...CONTRACT_DEFAULT_READER_SETTINGS }

    expectParity(readerSettingsSchema, parseReaderSettings, [
      { name: "default settings", input: valid },
      {
        name: "all boundaries min",
        input: {
          theme: "oled",
          backgroundColor: "#000000",
          textColor: "#abcdef",
          fontFamily: "accessible",
          fontSize: 14,
          lineHeight: 1.4,
          paragraphSpacing: 0.5,
          contentWidth: "narrow",
          textAlign: "justify",
          readingMode: "paginated",
          displayLanguage: "bilingual",
          indentFirstLine: true,
          keepAwake: "always",
        },
      },
      {
        name: "all boundaries max",
        input: {
          theme: "custom",
          backgroundColor: "#ABCDEF",
          textColor: "#FFFFFF",
          fontFamily: "system",
          fontSize: 32,
          lineHeight: 2.2,
          paragraphSpacing: 2,
          contentWidth: "full",
          textAlign: "left",
          readingMode: "scroll",
          displayLanguage: "original",
          indentFirstLine: false,
          keepAwake: "off",
        },
      },
      { name: "extra field rejected (strict)", input: { ...valid, extra: 1 } },
      { name: "missing field", input: { ...valid, theme: undefined } },
      { name: "bad theme", input: { ...valid, theme: "midnight" } },
      { name: "short hex color", input: { ...valid, backgroundColor: "#fff" } },
      { name: "non-hex color", input: { ...valid, textColor: "#gggggg" } },
      { name: "fontSize below min", input: { ...valid, fontSize: 13 } },
      { name: "fontSize above max", input: { ...valid, fontSize: 33 } },
      { name: "fontSize float", input: { ...valid, fontSize: 18.5 } },
      { name: "lineHeight below min", input: { ...valid, lineHeight: 1.39 } },
      { name: "lineHeight above max", input: { ...valid, lineHeight: 2.21 } },
      { name: "lineHeight NaN", input: { ...valid, lineHeight: Number.NaN } },
      {
        name: "paragraphSpacing below min",
        input: { ...valid, paragraphSpacing: 0.49 },
      },
      {
        name: "paragraphSpacing above max",
        input: { ...valid, paragraphSpacing: 2.01 },
      },
      { name: "bad fontFamily", input: { ...valid, fontFamily: "mono" } },
      { name: "bad contentWidth", input: { ...valid, contentWidth: "xl" } },
      { name: "bad textAlign", input: { ...valid, textAlign: "center" } },
      { name: "bad readingMode", input: { ...valid, readingMode: "flip" } },
      {
        name: "bad displayLanguage",
        input: { ...valid, displayLanguage: "vi" },
      },
      {
        name: "indentFirstLine non-boolean",
        input: { ...valid, indentFirstLine: "false" },
      },
      { name: "bad keepAwake", input: { ...valid, keepAwake: "never" } },
      { name: "null", input: null },
      { name: "array", input: [] },
    ])

    // sanitizeReaderSettings preserves clamping/fallback behavior for out-of-range/extra fields.
    expect(
      sanitizeReaderSettings({
        ...valid,
        fontSize: 99,
        lineHeight: 0.5,
        paragraphSpacing: 5,
        backgroundColor: "not-hex",
        extra: "dropped",
      })
    ).toEqual({
      ...valid,
      fontSize: 32,
      lineHeight: 1.4,
      paragraphSpacing: 2,
      backgroundColor: valid.backgroundColor,
    })
  })

  it("matches guestHistoryItemSchema (strict outer, object inner novel & chapter)", () => {
    const guestHistoryItemSchema = historySyncItemSchema.extend({
      novel: novelSummarySchema,
      chapter: tocItemSchema.pick({ number: true, title: true }),
    })

    const valid = {
      novelId: VALID_UUID_V4,
      chapterId: VALID_UUID_V7,
      paragraphIndex: 0,
      percent: 0.5,
      clientTs: "2026-12-29T10:00:00.123+07:00",
      novel: {
        id: VALID_UUID_V4,
        slug: "p202-long-toc",
        title: "Nhật ký đài hải đăng",
        coverUrl: null,
      },
      chapter: {
        number: 1,
        title: "Ghi chép ngày 1",
      },
    }

    expectParity(guestHistoryItemSchema, parseGuestHistoryItem, [
      { name: "valid minimal", input: valid },
      {
        name: "valid coverUrl & int32 max boundaries",
        input: {
          ...valid,
          paragraphIndex: 2_147_483_647,
          percent: 1,
          novel: { ...valid.novel, coverUrl: "https://cdn.example/cover.webp" },
          chapter: { number: 2_147_483_647, title: "" },
        },
      },
      {
        name: "valid strips extra fields inside novel & chapter",
        input: {
          ...valid,
          novel: { ...valid.novel, extraNovel: "strip-me" },
          chapter: { ...valid.chapter, extraChapter: "strip-me" },
        },
      },
      {
        name: "extra field at root rejected (strict)",
        input: { ...valid, extraRoot: true },
      },
      { name: "negative paragraphIndex", input: { ...valid, paragraphIndex: -1 } },
      {
        name: "paragraphIndex exceeds int32",
        input: { ...valid, paragraphIndex: 2_147_483_648 },
      },
      {
        name: "paragraphIndex float",
        input: { ...valid, paragraphIndex: 1.2 },
      },
      { name: "percent below 0", input: { ...valid, percent: -0.01 } },
      { name: "percent above 1", input: { ...valid, percent: 1.01 } },
      { name: "percent NaN", input: { ...valid, percent: Number.NaN } },
      { name: "invalid clientTs", input: { ...valid, clientTs: "2026-12-29" } },
      { name: "invalid novelId", input: { ...valid, novelId: "not-a-uuid" } },
      { name: "invalid chapterId", input: { ...valid, chapterId: "not-a-uuid" } },
      {
        name: "invalid novel slug uppercase",
        input: { ...valid, novel: { ...valid.novel, slug: "Bad-Slug" } },
      },
      {
        name: "invalid novel slug empty",
        input: { ...valid, novel: { ...valid.novel, slug: "" } },
      },
      {
        name: "invalid novel slug > 120 chars",
        input: {
          ...valid,
          novel: { ...valid.novel, slug: "a".repeat(121) },
        },
      },
      {
        name: "invalid chapter number 0",
        input: { ...valid, chapter: { ...valid.chapter, number: 0 } },
      },
      {
        name: "chapter number exceeds int32",
        input: { ...valid, chapter: { ...valid.chapter, number: 2_147_483_648 } },
      },
      { name: "missing novel", input: { ...valid, novel: undefined } },
      { name: "missing chapter", input: { ...valid, chapter: undefined } },
      { name: "null input", input: null },
    ])
  })
})
