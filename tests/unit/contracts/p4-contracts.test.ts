import { describe, expect, it } from "vitest";
import {
  announcementSchema, banInputSchema, commentCreateInputSchema, commentEditInputSchema,
  commentIdempotencyKeySchema, commentListQuerySchema, markReadInputSchema, modReportSchema, modUserProfileSchema,
  notificationListQuerySchema, notificationPrefsSchema, notificationSchema, queueDecisionInputSchema,
  queueItemSchema, ratingInputSchema, ratingSchema, reactionCountsSchema, replySchema, rootCommentSchema,
  sanitizeCommentText, settingsUpdateSchema, stickerListSchema,
} from "@/lib/contracts";
import {
  commentFixtures, communityChapterFixture, communityNovelFixture, gifFixture,
  mockCommentPage, mockReplies, replyFixtures, stickerListFixture,
} from "@/lib/contracts/fixtures/community";
import { mockQueue, mockReports, modReportFixtures, modUserProfileFixture, queueFixtures } from "@/lib/contracts/fixtures/moderation";
import { announcementFixtures, mockNotifications, notificationFixtures } from "@/lib/contracts/fixtures/notifications";
import { mockRatings, myRatingFixture, ratingFixtures } from "@/lib/contracts/fixtures/rating";
import { userSettingsSchema as storedUserSettingsSchema } from "@/lib/schemas/library";

const novelId = communityNovelFixture.id;
const commentInput = {
  novelId, chapterId: null, parentId: null, body: "Tấm vé có ghi ngày.", gif: null,
  stickerId: null, isSpoiler: false,
};

describe("P4 request contracts", () => {
  it("sanitizes text before validating the character limit", () => {
    expect(sanitizeCommentText("  e\u0301\u202E\u0007\nxin\u200f chào\u2069\u0085  ")).toBe("é\nxin chào");
    expect(sanitizeCommentText("e\u0007\u0301")).toBe("é");
    expect(commentEditInputSchema.parse({ body: "e\u0301".repeat(2000) }).body).toBe("é".repeat(2000));
    expect(commentEditInputSchema.safeParse({ body: "😀".repeat(2001) }).success).toBe(false);
    expect(commentEditInputSchema.safeParse({ body: " \u202e " }).success).toBe(false);
    expect(ratingInputSchema.parse({ score: 4, review: "e\u0301".repeat(1000) }).review).toBe("é".repeat(1000));
    expect(ratingInputSchema.safeParse({ score: 6, review: null }).success).toBe(false);
  });

  it("requires text or one attachment and rejects unsupported GIF URLs and extra fields", () => {
    expect(commentCreateInputSchema.safeParse({ ...commentInput, gif: gifFixture, stickerId: 1 }).success).toBe(false);
    expect(commentCreateInputSchema.safeParse({ ...commentInput, body: " \u0007 " }).success).toBe(false);
    expect(commentCreateInputSchema.safeParse({ ...commentInput, actorId: novelId }).success).toBe(false);

    for (const url of ["http://media.giphy.com/a.gif", "https://giphy.com/a.gif", "https://media.giphy.com.evil.test/a.gif"]) {
      expect(commentCreateInputSchema.safeParse({ ...commentInput, gif: { ...gifFixture, url } }).success).toBe(false);
    }

    const gif = { ...gifFixture, url: gifFixture.url.replace("media.", "media12.") };
    expect(commentCreateInputSchema.parse({ ...commentInput, body: " \u0007 ", gif }).body).toBeNull();
    expect(commentCreateInputSchema.safeParse({ ...commentInput, gif: { ...gif, extra: true } }).success).toBe(false);
    expect(commentIdempotencyKeySchema.safeParse(novelId).success).toBe(true);
    expect(commentIdempotencyKeySchema.safeParse("key-12345678").success).toBe(false);
  });

  it("accepts opaque cursors and validates string query parameters", () => {
    expect(commentListQuerySchema.parse({ novelId, limit: "50", cursor: "next:page/2" }))
      .toEqual({ novelId, sort: "newest", limit: 50, cursor: "next:page/2" });
    expect(commentListQuerySchema.safeParse({ novelId, limit: "51" }).success).toBe(false);
    expect(commentListQuerySchema.safeParse({ novelId, sort: "oldest" }).success).toBe(false);
    expect(notificationListQuerySchema.parse({ unreadOnly: "false" }).unreadOnly).toBe(false);
  });

  it("requires exactly one mark-read operation", () => {
    expect(markReadInputSchema.parse({ all: true })).toEqual({ all: true });
    expect(markReadInputSchema.parse({ ids: [1, 2] })).toEqual({ ids: [1, 2] });
    for (const input of [{ all: true, ids: [1] }, { all: false }, { ids: [] }, { ids: [0] }, { ids: Array(101).fill(1) }]) {
      expect(markReadInputSchema.safeParse(input).success).toBe(false);
    }
  });

  it("requires a non-blank rejection reason and a current hash", () => {
    const contentHash = "ab".repeat(32);
    expect(queueDecisionInputSchema.safeParse({ approve: true, reason: null, contentHash }).success).toBe(true);
    expect(queueDecisionInputSchema.safeParse({ approve: false, reason: "  ", contentHash }).success).toBe(false);
    expect(queueDecisionInputSchema.safeParse({ approve: false, reason: "Spam", contentHash: null }).success).toBe(false);
    expect(banInputSchema.safeParse({ until: null, reason: "Spam" }).success).toBe(true);
  });
});

describe("P4 response contracts", () => {
  it("normalizes legacy notification preferences and writes the keys used by Postgres", () => {
    const defaults = { newChapter: true, commentReply: true, commentReaction: true, novelComment: true };
    expect(notificationPrefsSchema.parse({})).toEqual(defaults);
    expect(notificationPrefsSchema.parse({ comment_reaction: false })).toEqual({ ...defaults, commentReaction: false });
    expect(settingsUpdateSchema.parse({ notify: { newChapter: false } }).notify).toEqual({ ...defaults, newChapter: false });
    expect(settingsUpdateSchema.parse({ notify: { novel_comment: false } }).notify).toEqual({ ...defaults, novelComment: false });
    expect(storedUserSettingsSchema.partial().parse({ notify: { newChapter: false } })).toEqual({
      notify: { new_chapter: false, comment_reply: true, comment_reaction: true, novel_comment: true },
    });
    expect(storedUserSettingsSchema.partial().parse({ notify: { comment_reply: false } }))
      .toEqual({ notify: { comment_reply: false } });
    expect(storedUserSettingsSchema.partial().parse({})).toEqual({});
  });

  it("fills missing reaction counts and omits comment text from notification payloads", () => {
    expect(reactionCountsSchema.parse({ love: 3 })).toEqual({ like: 0, love: 3, haha: 0, wow: 0, sad: 0, angry: 0 });
    expect(reactionCountsSchema.safeParse({ like: -1 }).success).toBe(false);
    expect(reactionCountsSchema.safeParse({ laugh: 2 }).success).toBe(false);
    const reply = notificationFixtures.find(({ type }) => type === "comment_reply");
    expect(notificationSchema.parse({ ...reply, body: "private", data: { body: "private" } })).toEqual(reply);
    const hidden = notificationFixtures.find(({ type }) => type === "comment_hidden");
    expect(notificationSchema.parse({ ...hidden, data: { ...hidden?.data, reason: "Spam" } }).data)
      .toEqual({ status: "rejected", reason: "Spam" });
  });

  it("parses the fixture collections and covers their expected variants", () => {
    expect(commentFixtures.length + replyFixtures.length).toBeGreaterThanOrEqual(25);
    for (const item of commentFixtures) expect(rootCommentSchema.parse(item)).toEqual(item);
    for (const item of replyFixtures) expect(replySchema.parse(item)).toEqual(item);
    expect(commentFixtures.some((item) => item.isMine && item.moderationStatus === "pending")).toBe(true);
    expect(commentFixtures.some((item) => item.isMine && item.hiddenReason && item.canAppeal)).toBe(true);
    expect(commentFixtures.some((item) => item.isDeleted && item.body === null && item.firstReplies.length > 0)).toBe(true);
    expect(stickerListSchema.parse(stickerListFixture).packs.map(({ stickers }) => stickers.length)).toEqual([4, 4]);
    for (const item of notificationFixtures) expect(notificationSchema.parse(item)).toEqual(item);
    expect(new Set(notificationFixtures.map(({ type }) => type)).size).toBe(9);
    expect(announcementFixtures.map((item) => announcementSchema.parse(item).level)).toEqual(["info", "warning"]);
    for (const item of queueFixtures) expect(queueItemSchema.parse(item)).toEqual(item);
    expect(new Set(queueFixtures.map(({ targetType }) => targetType)).size).toBe(6);
    expect(new Set(queueFixtures.map(({ source }) => source)).size).toBe(5);
    expect(queueItemSchema.parse({ ...queueFixtures[0], autoResult: { category: "spam", extra: true } }).autoResult)
      .toEqual({ category: "spam", severity: null, reason: null });
    expect(modReportFixtures.length).toBeGreaterThanOrEqual(6);
    for (const item of modReportFixtures) expect(modReportSchema.parse(item)).toEqual(item);
    expect(modUserProfileSchema.parse(modUserProfileFixture)).toEqual(modUserProfileFixture);
    expect(ratingFixtures.length).toBeGreaterThanOrEqual(8);
    for (const item of [...ratingFixtures, myRatingFixture]) expect(ratingSchema.parse(item)).toEqual(item);
  });
});

describe("P4 mock pagination", () => {
  it("traverses each result set without duplicates and ends with a null cursor", () => {
    const root = commentFixtures.find(({ replyCount }) => replyCount === 3)!;
    const cases = [
      { read: (cursor?: string) => mockCommentPage({ novelId, limit: 2, cursor }), total: 23 },
      { read: (cursor?: string) => mockReplies(root.id, { limit: 2, cursor }), total: 3 },
      { read: (cursor?: string) => mockNotifications({ limit: 2, cursor }), total: notificationFixtures.length },
      { read: (cursor?: string) => mockQueue({ limit: 2, cursor }), total: 9 },
      { read: (cursor?: string) => mockReports({ limit: 2, cursor }), total: modReportFixtures.length },
      { read: (cursor?: string) => mockRatings({ limit: 2, cursor }), total: ratingFixtures.length },
    ];
    for (const { read, total } of cases) {
      const ids = new Set<string | number>();
      let cursor: string | undefined;
      for (let index = 0; index < Math.ceil(total / 2); index++) {
        const page = read(cursor);
        expect(page.items).toHaveLength(Math.min(2, total - index * 2));
        for (const item of page.items) ids.add(item.id);
        expect(page.nextCursor === null).toBe((index + 1) * 2 >= total);
        cursor = page.nextCursor ?? undefined;
      }
      expect(ids.size).toBe(total);
      expect(read("bad-cursor")).toMatchObject({ items: [], nextCursor: null });
    }
  });

  it("filters and sorts results and includes the pending own rating on each page", () => {
    const top = mockCommentPage({ novelId, sort: "top", limit: 50 }).items;
    expect(top.map(({ reactionTotal }) => reactionTotal)).toEqual(top.map(({ reactionTotal }) => reactionTotal).sort((a, b) => b - a));
    expect(mockCommentPage({ novelId, chapterId: communityChapterFixture.id }).items).toHaveLength(2);
    const root = commentFixtures.find(({ replyCount }) => replyCount === 3)!;
    expect(mockReplies(root.id).items.slice(0, 2)).toEqual(root.firstReplies);
    expect(mockNotifications({ type: "novel_comment", unreadOnly: true }).items).toEqual([]);
    expect(mockQueue({ source: "appeal" }).items.map(({ source }) => source)).toEqual(["appeal"]);
    expect(mockReports({ status: "dismissed", targetType: "glossary_term" }).items).toHaveLength(1);
    expect(mockRatings({ limit: 1 }).mine).toEqual(myRatingFixture);
  });
});
