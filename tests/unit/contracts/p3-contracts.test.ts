import { describe, expect, it } from "vitest";
import { chapterFixtures } from "@/lib/contracts/fixtures/catalog";
import { glossaryTermFixtures } from "@/lib/contracts/fixtures/glossary";
import { settingsFixture } from "@/lib/contracts/fixtures/library";
import {
  busyTranslationEventFixture, busyTranslationFixture, cachedTranslationEventFixture,
  cachedTranslationFixture, createMockTranslationStream, partialTranslationFixture, translationFeedbackFixtures,
} from "@/lib/contracts/fixtures/translation";
import {
  DEFAULT_VOICE_SETTINGS, glossaryTermSchema, termDecisionInputSchema, termProposeInputSchema,
  translationEventSchema, translationFeedbackSchema, translationStateSchema, userSettingsSchema, voiceSettingsSchema,
} from "@/lib/contracts";
import { termListQuerySchema } from "@/lib/schemas/glossary";
import { feedbackListQuerySchema, translateRequestSchema } from "@/lib/schemas/translation";
import { parseNdjsonStream } from "@/lib/utils/ndjson";

describe("P3 contracts", () => {
  it("validates the fixtures and retains sparse paragraph indices", () => {
    for (const fixture of [cachedTranslationFixture, partialTranslationFixture, busyTranslationFixture]) {
      expect(translationStateSchema.parse(fixture)).toEqual(fixture);
    }
    expect(Object.keys(cachedTranslationFixture.paragraphs)).toHaveLength(cachedTranslationFixture.totalParagraphs);
    expect(partialTranslationFixture.paragraphs[1]).toBeUndefined();
    expect(translationStateSchema.safeParse({ ...partialTranslationFixture, paragraphs: { 100: "a" } }).success).toBe(false);
    for (const fixture of [cachedTranslationEventFixture, busyTranslationEventFixture]) {
      expect(translationEventSchema.parse(fixture)).toEqual(fixture);
    }
    expect(glossaryTermSchema.array().min(12).parse(glossaryTermFixtures)).toEqual(glossaryTermFixtures);
    expect(new Set(glossaryTermFixtures.map(({ termType }) => termType)).size).toBe(7);
    expect(new Set(glossaryTermFixtures.map(({ status }) => status)).size).toBe(4);
    expect(translationFeedbackSchema.array().min(5).parse(translationFeedbackFixtures)).toEqual(translationFeedbackFixtures);
  });

  it("validates strict input, filters and NFC text", () => {
    expect(translateRequestSchema.safeParse({ translationId: null, force: false, extra: true }).success).toBe(false);
    expect(termProposeInputSchema.parse({ sourceTerm: "e\u0301", targetTerm: "a\u0301" })).toMatchObject({
      sourceTerm: "é", targetTerm: "á", priority: 50,
    });
    expect(termDecisionInputSchema.safeParse({ decision: "proposed" }).success).toBe(false);
    expect(termListQuerySchema.parse({ status: "approved", limit: "100" })).toEqual({ status: "approved", limit: 100 });
    expect(feedbackListQuerySchema.safeParse({ status: "open", limit: "101" }).success).toBe(false);
  });

  it("normalizes empty voice settings and applies ranges", () => {
    expect(voiceSettingsSchema.parse({})).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(voiceSettingsSchema.parse({ vi: { rate: 1.25 } })).toMatchObject({
      vi: { rate: 1.25, voiceURI: null, pitch: 1, volume: 1 }, en: DEFAULT_VOICE_SETTINGS.en,
    });
    expect(voiceSettingsSchema.safeParse({ zh: { volume: 2 } }).success).toBe(false);
    expect(userSettingsSchema.parse(settingsFixture).voice).toEqual({});
    expect(userSettingsSchema.partial().parse({ voice: { rate: 1.2 } }).voice).toEqual({ rate: 1.2 });
    expect(userSettingsSchema.partial().parse({ voice: { vi: { rate: 1.25 } } }).voice).toEqual(
      voiceSettingsSchema.parse({ vi: { rate: 1.25 } }),
    );
    expect(userSettingsSchema.partial().safeParse({ voice: { zh: { volume: 2 } } }).success).toBe(false);
  });

  it("streams mock translations and replaces the paragraph before a simulated error", async () => {
    const chapter = chapterFixtures[0];
    const successful = await Array.fromAsync(parseNdjsonStream(createMockTranslationStream(chapter), translationEventSchema));
    expect(successful.map(({ type }) => type)).toEqual(["meta", "title", "paragraph", "paragraph", "paragraph", "done"]);
    expect(successful[2]).toEqual({ type: "paragraph", index: 0, text: `[VI] ${chapter.chapter.paragraphs[0]}` });
    const failed = await Array.fromAsync(parseNdjsonStream(
      createMockTranslationStream(chapter, { failAt: 1 }), translationEventSchema,
    ));
    expect(failed.map(({ type }) => type)).toEqual(["meta", "title", "paragraph", "paragraph", "replace", "error"]);
    expect(failed.at(-2)).toMatchObject({ type: "replace", index: 1 });
    expect(failed.at(-1)).toEqual({ type: "error", code: "AI_UNAVAILABLE", retryable: true });
  });
});
