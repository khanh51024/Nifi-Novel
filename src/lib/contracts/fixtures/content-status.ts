import { contentReasonCodeSchema, contentStatusSchema } from "../content-status";
import { type ContentType } from "../../schemas/content-status";
import { communityFixtureId } from "./community";
import { studioChapterFixtures, studioNovelFixtures } from "./studio";

export const contentStatusFixtures = contentReasonCodeSchema.options.map((code, index) => {
  const type = code.startsWith("CHAPTER_") ? "chapter" : code.startsWith("COMMENT_") ? "comment"
    : code.startsWith("RATING_") ? "rating" : "novel";
  const rejected = code.endsWith("_REJECTED");
  return contentStatusSchema.parse({
    type, id: communityFixtureId(3100 + index),
    visible: code.endsWith("_REVISION_PENDING") || code === "MATURE_ONLY",
    reasons: [{
      code,
      reason: rejected ? "Cần kiểm tra nguồn và chỉnh sửa nội dung." : null,
      queueId: rejected ? communityFixtureId(3200 + index) : null,
      canAppeal: rejected,
    }],
  });
});

const studioContentStatusFixtures = studioNovelFixtures.map((novel) => contentStatusSchema.parse({
  type: "novel",
  id: novel.id,
  visible: novel.state === "approved" && !novel.isHidden,
  reasons: [
    ...(novel.state === "approved" ? [] : [{
      code: `NOVEL_${novel.state.toUpperCase()}`,
      reason: novel.lastDecision?.reason,
      queueId: novel.lastDecision?.queueId,
      canAppeal: novel.lastDecision?.canAppeal,
    }]),
    ...(novel.pendingRevision ? [{ code: "NOVEL_REVISION_PENDING" }] : []),
    ...(novel.isHidden ? [{ code: "NOVEL_HIDDEN_BY_AUTHOR" }] : []),
  ],
}));

const chapterContentStatusFixtures = studioChapterFixtures.map(({ detail }) => contentStatusSchema.parse({
  type: "chapter",
  id: detail.id,
  visible: detail.state === "approved",
  reasons: [
    ...(detail.state === "approved" ? [] : [{
      code: `CHAPTER_${detail.state.toUpperCase()}`,
      reason: detail.lastDecision?.reason,
      queueId: detail.lastDecision?.queueId,
      canAppeal: detail.lastDecision?.canAppeal,
    }]),
    ...(detail.pendingRevision ? [{ code: "CHAPTER_REVISION_PENDING" }] : []),
  ],
}));

const contentStatuses = [...contentStatusFixtures, ...studioContentStatusFixtures, ...chapterContentStatusFixtures];

export function mockContentStatus(type: ContentType, id: string) {
  return contentStatusSchema.parse(contentStatuses.find((entry) => entry.type === type && entry.id === id) ?? {
    type, id, visible: false, reasons: [{ code: "NOT_AVAILABLE" }],
  });
}
