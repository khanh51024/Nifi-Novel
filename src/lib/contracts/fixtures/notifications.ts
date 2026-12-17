import { z } from "zod";
import { notificationListQuerySchema } from "@/lib/schemas/notifications";
import { announcementSchema, notificationPageSchema, notificationSchema } from "../notifications";
import {
  commentFixtures, communityChapterFixture, communityFixtureId, communityFixtureTime,
  communityNovelFixture, communityUserFixtures, paginateFixture, replyFixtures,
} from "./community";

const { id, slug, title } = communityNovelFixture;
const novel = { id, slug, title };
const chapter = communityChapterFixture;
const actor = communityUserFixtures[1];
const base = { novel: null, chapter: null, actor: null, commentId: null, readAt: null };

export const notificationFixtures = [
  { type: "new_chapter", novel, chapter, data: { count: 3, lastNumber: chapter.number } },
  { type: "comment_reply", novel, actor, commentId: replyFixtures[0].id, data: {} },
  { type: "comment_reaction", novel, actor, commentId: commentFixtures[1].id, data: { count: 4 } },
  { type: "novel_comment", novel, actor, readAt: communityFixtureTime(18), data: { count: 2 } },
  { type: "moderation_result", novel, data: {
    approved: false, reason: "Cần bổ sung nguồn.", queueId: communityFixtureId(701),
    targetType: "novel", targetId: novel.id, canAppeal: true,
  } },
  { type: "moderation_result", novel, data: { event: "staff_edit" } },
  { type: "report_result", data: { targetType: "comment", actionTaken: true } },
  { type: "author_request_result", readAt: communityFixtureTime(18), data: { approved: true, reason: null } },
  { type: "comment_hidden", novel, commentId: commentFixtures[21].id, data: { status: "rejected" } },
  { type: "warning", data: { event: "warning", message: "Vui lòng tránh tiết lộ nội dung." } },
  { type: "warning", data: { event: "muted", until: communityFixtureTime(55), reason: "Bình luận lặp." } },
  { type: "warning", data: { event: "banned", until: null, reason: "Vi phạm nhiều lần." } },
].map((entry, index) => notificationSchema.parse({
  ...base,
  ...entry,
  id: index + 1,
  createdAt: communityFixtureTime(index),
})).reverse();

export const announcementFixtures = [
  { level: "info", title: "Lịch đăng tuần này", body: null, endsAt: null },
  { level: "warning", title: "Bảo trì thư viện", body: "Thư viện có thể tải chậm trong thời gian bảo trì.", endsAt: communityFixtureTime(60) },
].map((entry, index) => announcementSchema.parse({
  ...entry, id: communityFixtureId(301 + index), startsAt: communityFixtureTime(0),
}));

export function mockNotifications(input: z.input<typeof notificationListQuerySchema> = {}) {
  const query = notificationListQuerySchema.parse(input);
  const items = notificationFixtures.filter(({ type, readAt }) =>
    (query.type === undefined || type === query.type) && (!query.unreadOnly || readAt === null));
  return notificationPageSchema.parse(paginateFixture(items, query));
}
