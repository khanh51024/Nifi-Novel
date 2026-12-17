import { z } from "zod";
import { modReportQuerySchema, queueQuerySchema } from "@/lib/schemas/moderation";
import { reportReasonSchema } from "../community";
import {
  modReportPageSchema, modReportSchema, modTargetPreviewSchema, modUserProfileSchema, queueItemSchema, queuePageSchema,
} from "../moderation";
import {
  commentFixtures, communityChapterFixture, communityFixtureId, communityFixtureTime,
  communityNovelFixture, communityUserFixtures, paginateFixture,
} from "./community";
import { myRatingFixture, ratingFixtures } from "./rating";

const [viewer, reporter, moderator] = communityUserFixtures;
const { id, slug, title } = communityNovelFixture;
const novel = { id, slug, title };
const chapter = communityChapterFixture;
const preview = {
  title: null,
  excerpt: null,
  gif: null,
  sticker: null,
  author: viewer,
  novel,
  chapter: null,
  moderationStatus: null,
  isDeleted: false,
};

const targets = [
  { ...preview, targetType: "novel", targetId: novel.id, title, moderationStatus: "rejected" },
  { ...preview, targetType: "chapter", targetId: chapter.id, title: chapter.title, chapter, moderationStatus: "approved" },
  { ...preview, targetType: "comment", targetId: commentFixtures[2].id, gif: commentFixtures[2].gif, moderationStatus: "approved" },
  { ...preview, targetType: "comment", targetId: commentFixtures[21].id, excerpt: commentFixtures[21].body, moderationStatus: "rejected" },
  { ...preview, targetType: "rating", targetId: myRatingFixture.id, excerpt: myRatingFixture.review, moderationStatus: "pending" },
  { ...preview, targetType: "profile", targetId: viewer.id, title: viewer.displayName, novel: null },
  { ...preview, targetType: "glossary_term", targetId: communityFixtureId(601), title: "Tín hiệu sương" },
  { ...preview, targetType: "comment", targetId: commentFixtures[3].id, sticker: commentFixtures[3].sticker, moderationStatus: "approved" },
  { ...preview, targetType: "comment", targetId: commentFixtures[5].id, author: null, isDeleted: true },
  { ...preview, targetType: "rating", targetId: ratingFixtures[0].id, excerpt: ratingFixtures[0].review, moderationStatus: "approved" },
].map((entry) => modTargetPreviewSchema.parse(entry));

export const modReportFixtures = [targets[2], targets[1], targets[9], targets[5], targets[6], targets[7]]
  .map((target, index) => {
    const status = index === 1 ? "resolved" : index === 4 ? "dismissed" : "open";
    return modReportSchema.parse({
      id: communityFixtureId(801 + index),
      targetType: target.targetType,
      targetId: target.targetId,
      reason: reportReasonSchema.options[index],
      detail: index === 0 ? "Đề nghị kiểm tra nguồn của ảnh đính kèm." : null,
      weight: index % 3 + 1,
      status,
      reporter,
      handledBy: status === "open" ? null : moderator,
      resolutionNote: status === "open" ? null : "Đã đối chiếu với hướng dẫn cộng đồng.",
      createdAt: communityFixtureTime(30 + index),
      handledAt: status === "open" ? null : communityFixtureTime(45 + index),
      target,
    });
  }).reverse();

export const queueFixtures = [
  { target: targets[0], source: "submit", status: "rejected", decisionReason: "Cần bổ sung nguồn." },
  { target: targets[1], source: "revision", status: "pending" },
  { target: targets[2], source: "report", status: "pending", priority: 6 },
  { target: targets[3], source: "ai_flag", status: "rejected", decisionReason: commentFixtures[21].hiddenReason },
  { target: targets[4], source: "ai_flag", status: "pending", autoDecision: "review",
    autoResult: { category: "spam", severity: 0.55, reason: "Nhận xét lặp, cần xem lại ngữ cảnh." } },
  { target: targets[5], source: "report", status: "pending" },
  { target: targets[6], source: "report", status: "pending" },
  { target: targets[7], source: "report", status: "pending" },
  { target: targets[8], source: "report", status: "pending" },
  { target: targets[9], source: "report", status: "pending" },
  { target: targets[0], source: "appeal", status: "pending", priority: 7,
    appealOf: communityFixtureId(701), appealMessage: "Tôi đã bổ sung bằng chứng về nguồn truyện." },
].map(({ target, ...entry }, index) => {
  const reports = modReportFixtures.filter((report) => report.status === "open" && report.targetId === target.targetId
    && report.targetType === target.targetType);
  return queueItemSchema.parse({
    id: communityFixtureId(701 + index),
    targetType: target.targetType,
    targetId: target.targetId,
    priority: 0,
    autoDecision: null,
    autoResult: null,
    contentHash: target.targetType === "glossary_term" || target.isDeleted ? null : String(index + 1).padStart(64, "0"),
    reportCount: reports.length,
    reportWeight: reports.reduce((sum, report) => sum + report.weight, 0),
    appealOf: null,
    appealMessage: null,
    decisionReason: null,
    createdAt: communityFixtureTime(35 + index),
    decidedAt: entry.status === "pending" ? null : communityFixtureTime(40 + index),
    ...entry,
    target,
  });
});

export const modUserProfileFixture = modUserProfileSchema.parse({
  user: {
    ...viewer, createdAt: communityFixtureTime(0), trustLevel: 1, roles: ["reader"],
    bannedUntil: null, mutedUntil: communityFixtureTime(60),
  },
  counts: { reportsAgainst: 2, rejectedContent: 1, warnings: 1 },
  history: [
    { at: communityFixtureTime(57), kind: "mute", summary: "Hạn chế bình luận trong thời gian ngắn.", actor: moderator },
    { at: communityFixtureTime(50), kind: "warning", summary: "Đã nhắc về việc gửi nhận xét trùng lặp.", actor: moderator },
    { at: communityFixtureTime(43), kind: "decision", summary: "Một bình luận bị từ chối.", actor: null },
    { at: communityFixtureTime(33), kind: "report", summary: "Báo cáo hồ sơ.", actor: reporter },
  ],
});

export function mockQueue(input: z.input<typeof queueQuerySchema> = {}) {
  const query = queueQuerySchema.parse(input);
  const items = queueFixtures
    .filter(({ targetType, source, status }) => status === query.status
      && (query.type === undefined || targetType === query.type)
      && (query.source === undefined || source === query.source))
    .toSorted((a, b) => b.priority - a.priority || a.createdAt.localeCompare(b.createdAt));
  return queuePageSchema.parse(paginateFixture(items, query));
}

export function mockReports(input: z.input<typeof modReportQuerySchema> = {}) {
  const query = modReportQuerySchema.parse(input);
  const items = modReportFixtures.filter(({ status, targetType }) =>
    (query.status === undefined || status === query.status)
    && (query.targetType === undefined || targetType === query.targetType));
  return modReportPageSchema.parse(paginateFixture(items, query));
}
