import { z } from "zod";
import { chapterStateSchema, studioChapterListQuerySchema, studioNovelListQuerySchema } from "../../schemas/studio";
import { splitChapters } from "../../studio/split-chapters";
import {
  chapterImportResultSchema, studioChapterDetailSchema, studioChapterPageSchema, studioNovelPageSchema,
  studioNovelDetailSchema, studioNovelSchema, studioStatsSchema,
} from "../studio";
import { communityFixtureId, communityFixtureTime, paginateFixture } from "./community";

const novelExamples = [
  { slug: "cau-ca-thang-chap", title: "Câu cá tháng Chạp", state: "draft" },
  { slug: "ben-bo-phia-tay", title: "Bên bờ phía Tây", state: "pending" },
  { slug: "ga-dem", title: "Ga đêm", state: "approved" },
  { slug: "quan-nho-trong-ngo", title: "Quán nhỏ trong ngõ", state: "rejected" },
  { slug: "hat-mua-xanh", title: "Hạt mưa xanh", state: "flagged" },
  { slug: "mua-gio-chuong", title: "Mùa gió chướng", state: "approved", isHidden: true },
] as const;

const chapterTitles = ["Qua bến", "Thư tay", "Người đưa thư", "Một buổi sớm", "Tin từ phương xa", "Trở về"];
const updatedAt = communityFixtureTime(120);
const previewUrl = (id: string) => `/fixtures/covers-draft/${id}.webp?token=fixture`;

export const studioChapterFixtures = novelExamples.flatMap((novel, novelIndex) =>
  chapterTitles.map((title, index) => {
    const state = novel.state === "approved"
      ? chapterStateSchema.options[index % chapterStateSchema.options.length] : novel.state;
    const id = communityFixtureId(2500 + novelIndex * chapterTitles.length + index);
    const content = "Bên kia bến, ngọn đèn trong nhà ga vẫn sáng.";
    return { novelId: communityFixtureId(2400 + novelIndex), detail: studioChapterDetailSchema.parse({
      id, number: index + 1, title: index === 3 ? null : title,
      label: index === 5 ? "Ngoại truyện" : null,
      volume: novelIndex === 0 ? null : 1,
      state, content, charCount: [...content].length,
      pendingRevision: state === "approved" ? { id: communityFixtureId(2800 + novelIndex), createdAt: updatedAt } : null,
      pendingRevisionContent: state === "approved" ? "Ngọn đèn đung đưa trong gió tối." : null,
      lastDecision: state === "rejected" ? {
        queueId: communityFixtureId(2900 + novelIndex * chapterTitles.length + index),
        approved: false, reason: "Cần xác minh nguồn nội dung.", decidedAt: updatedAt, canAppeal: true,
      } : null,
      duplicateWarning: index < 2 && novelIndex === 1 ? { kind: index === 0 ? "exact" : "near", distance: index } : null,
      updatedAt,
      publishedAt: state === "approved" ? communityFixtureTime(60) : null,
    }) };
  }),
);

export const studioNovelFixtures = novelExamples.map((novel, index) => {
  const id = communityFixtureId(2400 + index);
  const chapters = studioChapterFixtures.filter(({ novelId }) => novelId === id).map(({ detail }) => detail);
  const count = (state: string) => chapters.filter((chapter) => chapter.state === state).length;
  return studioNovelSchema.parse({
    ...novel, id,
    coverUrl: novel.state === "approved" ? `/fixtures/covers/${id}.webp` : null,
    coverPreviewUrl: index === 2 || novel.state !== "approved" ? previewUrl(id) : null,
    status: index === 2 ? "completed" : index === 5 ? "hiatus" : "ongoing",
    isMature: index === 4,
    isHidden: "isHidden" in novel && novel.isHidden,
    genres: ["huyen-huyen"],
    chapterCounts: { draft: count("draft"), pending: count("pending"), published: count("approved"), rejected: count("rejected") },
    pendingRevision: index === 2 ? { id: communityFixtureId(2700 + index), createdAt: updatedAt } : null,
    lastDecision: novel.state === "rejected" ? {
      queueId: communityFixtureId(2750 + index), approved: false,
      reason: "Mô tả truyện chứa nội dung quảng cáo.", decidedAt: updatedAt, canAppeal: true,
    } : null,
    viewsTotal: novel.state === "approved" ? 178 * index : 0,
    updatedAt,
  });
});

export const studioNovelDetailFixtures = studioNovelFixtures.map((novel, index) => studioNovelDetailSchema.parse({
  ...novel,
  titleOriginal: index % 2 === 0 ? "原标题" : null,
  altTitles: index === 2 ? ["Night Station"] : [],
  authorName: index % 2 === 0 ? "Tác giả gốc" : null,
  sourceLang: index % 2 === 0 ? "zh" : "vi",
  originLang: index % 2 === 0 ? null : "en",
  description: index === 0 ? null : "Một câu chuyện nhỏ về những người chờ tàu đêm.",
  rightsConfirmedAt: updatedAt,
}));

export function mockStudioNovelDetail(id: string) {
  return studioNovelDetailFixtures.find((novel) => novel.id === id) ?? null;
}

export const studioChapterImportFixture = chapterImportResultSchema.parse(splitChapters([
  "Ghi chú bản thảo",
  "Chương 1: Qua bến", "Bên kia bến, ngọn đèn trong nhà ga vẫn sáng.",
  "Chapter 2 - Thư tay", "Lá thư nằm dưới một viên đá.",
  "第 三 章：Người đưa thư", "Người đưa thư vừa đi qua.",
].join("\n")));

const days = Array.from({ length: 30 }, (_, index) => ({
  date: `2026-11-${String(index + 1).padStart(2, "0")}`,
  views: index * 3,
}));
export const studioStatsFixture = studioStatsSchema.parse({ days, total: days.reduce((total, day) => total + day.views, 0) });

export function mockStudioNovels(input: z.input<typeof studioNovelListQuerySchema> = {}) {
  const query = studioNovelListQuerySchema.parse(input);
  const novels = studioNovelFixtures.filter(({ state }) => query.state === undefined || state === query.state);
  return studioNovelPageSchema.parse(paginateFixture(novels, query));
}

export function mockStudioChapters(novelId: string, input: z.input<typeof studioChapterListQuerySchema> = {}) {
  const query = studioChapterListQuerySchema.parse(input);
  const chapters = studioChapterFixtures
    .filter((entry) => entry.novelId === novelId && (query.status === undefined || query.status === entry.detail.state))
    .map(({ detail }) => detail);
  return studioChapterPageSchema.parse(paginateFixture(chapters, query));
}
