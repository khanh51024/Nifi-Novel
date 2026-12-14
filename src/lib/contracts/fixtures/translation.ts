import { encodeNdjson } from "../../utils/ndjson";
import type { ChapterPayload } from "../catalog";
import type { TranslationEvent, TranslationFeedback, TranslationState } from "../translation";
import { chapterFixtures } from "./catalog";

const cachedChapter = chapterFixtures[0];
const partialChapter = chapterFixtures[2];

export const cachedTranslationFixture: TranslationState = {
  ...cachedChapter.translation!,
  leaseActive: false,
  retryAfter: null,
};

export const partialTranslationFixture: TranslationState = {
  ...partialChapter.translation!,
  leaseActive: false,
  retryAfter: null,
};

export const busyTranslationFixture: TranslationState = {
  ...partialTranslationFixture,
  leaseActive: true,
  retryAfter: 3,
};

export const cachedTranslationEventFixture: TranslationEvent = {
  type: "meta",
  status: "cached",
  translationId: cachedTranslationFixture.id,
  totalParagraphs: cachedTranslationFixture.totalParagraphs,
  nextIndex: cachedTranslationFixture.totalParagraphs,
  stale: cachedTranslationFixture.isStale,
  paragraphs: cachedTranslationFixture.paragraphs,
  title: cachedTranslationFixture.title ?? undefined,
};

export const busyTranslationEventFixture: TranslationEvent = {
  type: "meta",
  status: "busy",
  translationId: busyTranslationFixture.id,
  totalParagraphs: busyTranslationFixture.totalParagraphs,
  nextIndex: 1,
  stale: busyTranslationFixture.isStale,
  paragraphs: busyTranslationFixture.paragraphs,
  retryAfter: busyTranslationFixture.retryAfter ?? undefined,
};

const feedbackSamples = [
  { paragraphIndex: 0, message: "Tên địa danh cần thống nhất với chương trước.", status: "open" },
  { paragraphIndex: 0, message: "Cụm này bị dịch thiếu chủ ngữ.", status: "resolved" },
  { paragraphIndex: 1, message: "Nên giữ cách xưng hô trong bản gốc.", status: "open" },
  { paragraphIndex: 1, message: "Dấu câu trong lời thoại chưa đúng.", status: "dismissed" },
  { paragraphIndex: 2, message: "Từ này chỉ cuốn sổ trực ga.", status: "resolved" },
] satisfies Pick<TranslationFeedback, "paragraphIndex" | "message" | "status">[];

export const translationFeedbackFixtures: TranslationFeedback[] = feedbackSamples.map((sample, index) => {
  const { id, number, title } = cachedChapter.chapter;
  return {
    ...sample,
    id: `31000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    translationId: cachedTranslationFixture.id,
    chapter: { id, number, title },
    reporter: index === 3 ? null : { username: "bandoc", displayName: "Bạn đọc mẫu" },
    createdAt: "2026-12-08T09:00:00Z",
    handledAt: sample.status === "open" ? null : "2026-12-08T10:00:00Z",
  };
});

type MockOptions = {
  delayMs?: number;
  /** Zero-based paragraph index where the fallback retries and the stream fails. */
  failAt?: number;
};

function* mockEvents(chapter: ChapterPayload, failAt?: number): Generator<TranslationEvent> {
  const { id: translationId, title, paragraphs } = chapter.chapter;
  yield {
    type: "meta", translationId, status: "started",
    totalParagraphs: paragraphs.length, nextIndex: 0, stale: false,
  };
  yield { type: "title", text: `[VI] ${title}` };
  for (const [index, paragraph] of paragraphs.entries()) {
    yield { type: "paragraph", index, text: `[VI] ${paragraph}` };
    if (index === failAt) {
      yield { type: "replace", index, text: `[VI] (dịch lại) ${paragraph}` };
      yield { type: "error", code: "AI_UNAVAILABLE", retryable: true };
      return;
    }
  }
  yield { type: "done", translationId };
}

export function createMockTranslationStream(
  chapter: ChapterPayload,
  { delayMs = 0, failAt }: MockOptions = {},
): ReadableStream<Uint8Array> {
  const events = mockEvents(chapter, failAt);
  let cancelled = false;
  return new ReadableStream({
    async pull(controller) {
      const event = events.next();
      if (event.done) {
        controller.close();
        return;
      }
      if (delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      if (!cancelled) controller.enqueue(encodeNdjson(event.value));
    },
    cancel() {
      cancelled = true;
      events.return(undefined);
    },
  });
}
