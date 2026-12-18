import { describe, expect, it } from "vitest";
import {
  announcementInputSchema, authorRequestDecisionInputSchema, chapterCreateInputSchema,
  chapterOrderInputSchema, chapterStateSchema, chapterUpdateInputSchema, configUpdateInputSchema, contentReasonActions,
  contentReasonCodeSchema, contentStatusParamsSchema, coverUploadResultSchema, modTargetPreviewSchema,
  novelDraftInputSchema, novelStateSchema, novelUpdateInputSchema, stickerUploadSchema, studioStatsQuerySchema,
  takedownDecisionSchemaFor, takedownInputSchema,
} from "@/lib/contracts";
import {
  adminConfigFixture, adminStatsFixture, bannedTermFixtures,
  mockAdminStats, mockAdminUsers, mockAuthorRequests,
} from "@/lib/contracts/fixtures/admin";
import { contentStatusFixtures, mockContentStatus } from "@/lib/contracts/fixtures/content-status";
import { queueFixtures } from "@/lib/contracts/fixtures/moderation";
import {
  mockStudioChapters, mockStudioNovelDetail, mockStudioNovels, studioNovelDetailFixtures, studioChapterFixtures, studioChapterImportFixture, studioNovelFixtures,
} from "@/lib/contracts/fixtures/studio";
import { authorRequestFixtures, mockTakedowns } from "@/lib/contracts/fixtures/takedown";
import { communityFixtureId } from "@/lib/contracts/fixtures/community";

const id = communityFixtureId(233);
const novelDraft = {
  title: "  Truye\u0323̂n\u202e  ", titleOriginal: null, altTitles: [], authorName: null, sourceLang: "en",
  originLang: null, description: null, genres: ["huyen-huyen"], isMature: false, status: "ongoing", rightsConfirmed: true,
};

describe("P5 input validation", () => {
  it("sanitizes content and enforces strict, non-empty mutations", () => {
    expect(novelDraftInputSchema.parse(novelDraft).title).toBe("Truyện");
    expect(novelDraftInputSchema.safeParse({ ...novelDraft, originLang: "zh" }).success).toBe(false);
    expect(novelDraftInputSchema.safeParse({ ...novelDraft, rightsConfirmed: false }).success).toBe(false);
    expect(novelUpdateInputSchema.safeParse({ title: "Tên mới", rightsConfirmed: true }).success).toBe(false);
    expect(novelUpdateInputSchema.safeParse({ title: undefined }).success).toBe(false);
    expect(chapterUpdateInputSchema.safeParse({ number: 2, title: null }).success).toBe(false);
    expect(chapterUpdateInputSchema.parse({ title: null })).toEqual({ title: null });
    expect(chapterCreateInputSchema.safeParse({ chapters: [{ title: null, label: null, volume: null, content: "\u202e" }] }).success)
      .toBe(false);
    expect(chapterOrderInputSchema.safeParse({ order: [id, id] }).success).toBe(false);
  });

  it("checks cover paths, status path parameters and inclusive date ranges", () => {
    expect(coverUploadResultSchema.safeParse({
      coverPath: `${id}/0123456789abcdef.webp`, previewUrl: "/fixtures/signed.webp", width: 600, height: 900,
    }).success).toBe(true);
    expect(contentStatusParamsSchema.safeParse({ type: "rating", id }).success).toBe(true);
    expect(contentStatusParamsSchema.safeParse({ type: "profile", id }).success).toBe(false);
    expect(studioStatsQuerySchema.safeParse({ from: "2026-01-01", to: "2026-03-31" }).success).toBe(true);
    expect(studioStatsQuerySchema.safeParse({ from: "2026-01-01", to: "2026-04-01" }).success).toBe(false);
    expect(studioStatsQuerySchema.safeParse({ from: "2026-05-01", to: "2026-04-01" }).success).toBe(false);
  });

  it("requires a novel for removal and a reason for rejecting an author request", () => {
    const decision = { remove: true, note: "Đã xác minh.", novelId: null };
    expect(takedownDecisionSchemaFor(null).safeParse(decision).success).toBe(false);
    expect(takedownDecisionSchemaFor(id).safeParse(decision).success).toBe(true);
    expect(takedownDecisionSchemaFor(null).safeParse({ ...decision, novelId: id }).success).toBe(true);
    expect(takedownDecisionSchemaFor(null).safeParse({ ...decision, remove: false }).success).toBe(true);
    expect(authorRequestDecisionInputSchema.safeParse({ approve: false, reason: null }).success).toBe(false);
    expect(authorRequestDecisionInputSchema.safeParse({ approve: true, reason: null }).success).toBe(true);
    const request = { name: "Nguyễn An", email: "an@example.invalid", url: "https://example.invalid/truyen",
      novelId: null, description: "Vui lòng kiểm tra quyền sử dụng nội dung này.",
      truthConfirmed: true, turnstileToken: "fixture" };
    expect(takedownInputSchema.safeParse(request).success).toBe(true);
    expect(takedownInputSchema.safeParse({ ...request, url: "ftp://example.invalid/truyen" }).success).toBe(false);
  });

  it("validates configuration values, announcement times and sticker metadata", () => {
    const update = { key: "ai.providers.translate", value: ["gemini", "openrouter"], isPublic: false };
    expect(configUpdateInputSchema.safeParse(update).success).toBe(true);
    expect(configUpdateInputSchema.safeParse({ ...update, value: ["gemini", "gemini"] }).success).toBe(false);
    expect(configUpdateInputSchema.safeParse({ ...update, key: "ai.unknown" }).success).toBe(false);
    expect(configUpdateInputSchema.safeParse({ ...update, key: "feature.giphy", value: "true" }).success).toBe(false);
    expect(configUpdateInputSchema.safeParse({ ...update, key: "ai.moderation_reserve_pct", value: 101 }).success)
      .toBe(false);
    expect(announcementInputSchema.safeParse({
      title: "Thông báo", body: null, level: "info", startsAt: "2026-11-01T08:00:00+07:00", endsAt: "2026-11-01T02:00:00Z",
    }).success).toBe(true);
    expect(stickerUploadSchema.safeParse({ pack: "Mẫu", name: "Vui",
      file: new File(["x"], "sticker.png", { type: "image/png" }) }).success).toBe(true);
    expect(stickerUploadSchema.safeParse({ pack: "Mẫu", name: "Vui",
      file: new File(["x"], "sticker.gif", { type: "image/gif" }) }).success).toBe(false);
  });
});

describe("P5 parsed fixtures", () => {
  it("covers studio states, imports and cursor pagination", () => {
    expect(studioNovelFixtures.length).toBeGreaterThanOrEqual(6);
    expect(studioNovelDetailFixtures).toHaveLength(studioNovelFixtures.length);
    expect(mockStudioNovelDetail(studioNovelFixtures[0].id)?.id).toBe(studioNovelFixtures[0].id);
    expect(new Set(studioNovelFixtures.map(({ state }) => state))).toEqual(new Set(novelStateSchema.options));
    expect(studioChapterFixtures.length).toBeGreaterThanOrEqual(30);
    expect(new Set(studioChapterFixtures.map(({ detail }) => detail.state))).toEqual(new Set(chapterStateSchema.options));
    expect(studioNovelFixtures.some(({ lastDecision }) => lastDecision?.canAppeal)).toBe(true);
    expect(studioNovelFixtures.some(({ pendingRevision }) => pendingRevision !== null)).toBe(true);
    expect(studioChapterFixtures.some(({ detail }) => detail.duplicateWarning?.kind === "near")).toBe(true);
    expect(studioChapterImportFixture.chapters).toHaveLength(3);
    const first = mockStudioNovels({ limit: "1" });
    const second = mockStudioNovels({ cursor: first.nextCursor!, limit: 1 });
    expect(second.items[0].id).not.toBe(first.items[0].id);
    expect(mockStudioChapters(first.items[0].id, { status: "draft" }).items).toHaveLength(6);
    expect(mockStudioChapters(first.items[0].id, { cursor: "unknown" }).items).toEqual([]);
  });

  it("maps every reason and keeps unavailable responses generic", () => {
    expect(contentStatusFixtures.flatMap(({ reasons }) => reasons.map(({ code }) => code))).toEqual(contentReasonCodeSchema.options);
    const unavailable = mockContentStatus("rating", id);
    expect(unavailable).toEqual({ type: "rating", id, visible: false,
      reasons: [{ code: "NOT_AVAILABLE", reason: null, queueId: null, canAppeal: false }] });
    const rejected = contentStatusFixtures.flatMap(({ reasons }) => reasons).find(({ code }) => code === "NOVEL_REJECTED")!;
    expect(contentReasonActions(rejected)).toContain("appeal");
    expect(contentReasonActions({ ...rejected, canAppeal: false })).toEqual(["edit"]);
  });

  it("keeps old moderation previews valid and parses revision details", () => {
    const { coverPreviewUrl, revision, chapters, ...legacy } = queueFixtures[0].target;
    expect([coverPreviewUrl, revision, chapters]).toEqual([null, null, null]);
    expect(modTargetPreviewSchema.parse(legacy)).toMatchObject({ coverPreviewUrl: null, revision: null, chapters: null });
    const snapshot = { title: null, description: null, coverPreviewUrl: null, content: "Bản thảo" };
    expect(modTargetPreviewSchema.parse({ ...legacy, revision: { before: snapshot, after: snapshot },
      chapters: [{ id, number: 1, title: null }] }).chapters).toHaveLength(1);
  });

  it("provides paginated takedown, author and admin data", () => {
    expect(mockTakedowns().items).toHaveLength(5);
    expect(authorRequestFixtures).toHaveLength(5);
    expect(mockAuthorRequests().items.every(({ status }) => status === "pending")).toBe(true);
    expect(mockAuthorRequests({ status: "rejected" }).items[0].reason).toBeTruthy();
    const page = mockAdminUsers({ limit: 10 });
    expect(page.items.length + mockAdminUsers({ cursor: page.nextCursor!, limit: 10 }).items.length).toBe(15);
    expect(mockAdminUsers({ role: "admin", q: "@EXAMPLE.INVALID" }).items).toHaveLength(2);
    expect(adminConfigFixture.entries.length).toBeGreaterThan(0);
    expect(bannedTermFixtures).toHaveLength(8);
    expect(adminStatsFixture.days).toHaveLength(30);
    expect(mockAdminStats({ from: "2026-11-05", to: "2026-11-06" }).days).toEqual(adminStatsFixture.days.slice(4, 6));
  });
});
