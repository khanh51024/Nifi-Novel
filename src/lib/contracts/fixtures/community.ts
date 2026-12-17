import { z } from "zod";
import { commentListQuerySchema, replyListQuerySchema } from "@/lib/schemas/community";
import {
  commentPageSchema, gifAttachmentSchema, publicUserSchema, replyPageSchema, replySchema,
  rootCommentSchema, stickerListSchema,
} from "../community";
import { novelCardFixtures, tocFixtures } from "./catalog";

export const communityNovelFixture = novelCardFixtures[0];
export const communityChapterFixture = tocFixtures.get(communityNovelFixture.slug)![0];

export function communityFixtureId(number: number): string {
  return `40000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
}

export function communityFixtureTime(minute: number): string {
  return new Date(Date.UTC(2026, 11, 12, 9, minute)).toISOString();
}

export const communityUserFixtures = z.array(publicUserSchema).parse([
  { id: communityFixtureId(101), username: "nguoidoctre", displayName: "Người đọc trẻ", avatarUrl: null },
  { id: communityFixtureId(102), username: "tramcuoi", displayName: "Trạm Cuối", avatarUrl: null },
  { id: communityFixtureId(103), username: "maysom", displayName: "Mây Sớm", avatarUrl: null },
]);

export const gifFixture = gifAttachmentSchema.parse({
  provider: "giphy",
  id: "3o7abKhOpu0NwenH3O",
  url: "https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif",
  width: 200,
  height: 150,
});

export const stickerListFixture = stickerListSchema.parse({
  packs: [
    { slug: "ga-cuoi-troi", pack: "Ga cuối trời", names: ["Chào bạn", "Lên tàu", "Ánh sao", "Ngủ ngon"] },
    { slug: "ban-doc", pack: "Bạn đọc", names: ["Hay quá", "Đợi chương", "Bất ngờ", "Cảm ơn"] },
  ].map(({ slug, pack, names }, packIndex) => ({
    pack,
    stickers: names.map((name, index) => ({
      id: packIndex * names.length + index + 1,
      pack,
      name,
      url: `/storage/v1/object/public/stickers/${slug}/${index + 1}.webp`,
    })),
  })),
});

const [viewer, reader, author] = communityUserFixtures;
const bodies = [
  "Không khí ở nhà ga làm mình nhớ chuyến tàu đầu tiên.",
  "Đọc liền ba chương, vẫn còn muốn đọc tiếp.",
  "Cảm ơn bạn đã dịch cả những chi tiết trên tấm vé.",
  "Mình nghĩ tấm bản đồ còn xuất hiện ở chương sau.",
  "Đoạn đối thoại cuối chương nghe rất tự nhiên.",
  "Hẹn gặp lại mọi người ở chuyến tàu tiếp theo!",
];

const baseComment = {
  novelId: communityNovelFixture.id,
  chapterId: null,
  author: reader,
  gif: null,
  sticker: null,
  isSpoiler: false,
  moderationStatus: "approved",
  hiddenReason: null,
  canAppeal: false,
  appealQueueId: null,
  replyCount: 0,
  reactionCounts: {},
  reactionTotal: 0,
  myReaction: null,
  isMine: false,
  canDelete: false,
  editableUntil: null,
  isDeleted: false,
  editedAt: null,
} as const;

const replyGroups = [
  { parent: 2, bodies: ["Mình cũng để ý chi tiết đó.", "Tấm vé còn có một ngày chưa được nhắc tới.", "Quay lại đọc chương đầu mới thấy!"] },
  { parent: 6, bodies: ["Mình vẫn thấy phần thảo luận bên dưới.", "Cảm ơn bạn đã giải thích."] },
];

export const replyFixtures = replyGroups.flatMap(({ parent, bodies: replyBodies }, group) =>
  replyBodies.map((body, index) => replySchema.parse({
    ...baseComment,
    id: communityFixtureId(50 + group * 5 + index),
    parentId: communityFixtureId(parent),
    author: index % 2 ? author : reader,
    createdAt: communityFixtureTime(28 + index),
    body,
  })),
);

export const commentFixtures = Array.from({ length: 25 }, (_, index) => {
  const id = communityFixtureId(index + 1);
  const replies = replyFixtures.filter((reply) => reply.parentId === id);
  const isMine = index >= 20 && index <= 22;
  const isDeleted = index === 5;
  const moderationStatus = index === 20 ? "pending" : index === 21 ? "rejected" : index === 22 ? "flagged" : "approved";
  const isHidden = moderationStatus === "rejected" || moderationStatus === "flagged";
  const likes = isDeleted ? 0 : index % 8;
  return rootCommentSchema.parse({
    ...baseComment,
    id,
    parentId: null,
    chapterId: index >= 23 ? communityChapterFixture.id : null,
    author: isDeleted ? null : isMine ? viewer : index % 3 === 0 ? author : reader,
    body: isDeleted || index === 2 || index === 3 ? null : bodies[index % bodies.length],
    gif: index === 2 ? gifFixture : null,
    sticker: index === 3 ? stickerListFixture.packs[0].stickers[0] : null,
    isSpoiler: index === 4,
    moderationStatus,
    hiddenReason: isHidden ? "Bình luận cần được xem xét theo hướng dẫn cộng đồng." : null,
    canAppeal: moderationStatus === "rejected",
    appealQueueId: moderationStatus === "rejected" ? communityFixtureId(704) : null,
    replyCount: replies.length,
    firstReplies: replies.slice(0, 2),
    reactionCounts: { like: likes },
    reactionTotal: likes,
    myReaction: index === 1 ? "like" : null,
    isMine,
    canDelete: isMine,
    editableUntil: isMine ? communityFixtureTime(index + 15) : null,
    isDeleted,
    createdAt: communityFixtureTime(index),
    editedAt: index === 0 ? communityFixtureTime(5) : null,
  });
});

export function paginateFixture<T extends { id: string | number }>(
  items: readonly T[], { cursor, limit }: { cursor?: string; limit: number },
) {
  const cursorFor = (item: T) => `fixture-${item.id}`;
  const previous = cursor === undefined ? -1 : items.findIndex((item) => cursorFor(item) === cursor);
  if (cursor !== undefined && previous === -1) return { items: [], nextCursor: null };
  const page = items.slice(previous + 1, previous + 1 + limit);
  const last = page.at(-1);
  return {
    items: page,
    nextCursor: last && previous + 1 + page.length < items.length ? cursorFor(last) : null,
  };
}

export function mockCommentPage(input: z.input<typeof commentListQuerySchema>) {
  const query = commentListQuerySchema.parse(input);
  const items = commentFixtures
    .filter((comment) => comment.novelId === query.novelId && comment.chapterId === (query.chapterId ?? null))
    .toSorted((a, b) => (query.sort === "top" ? b.reactionTotal - a.reactionTotal : 0)
      || b.createdAt.localeCompare(a.createdAt));
  return commentPageSchema.parse(paginateFixture(items, query));
}

export function mockReplies(id: string, input: z.input<typeof replyListQuerySchema> = {}) {
  const query = replyListQuerySchema.parse(input);
  const items = replyFixtures.filter((reply) => reply.parentId === id);
  return replyPageSchema.parse(paginateFixture(items, query));
}
