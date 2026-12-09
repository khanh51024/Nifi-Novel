import {
  DEFAULT_READER_SETTINGS,
  type Bookmark,
  type FavoriteItem,
  type HistoryItem,
  type HistorySyncInput,
  type UserSettings,
} from "../library";
import { novelSummarySchema } from "../catalog";
import { chapterFixtures, novelCardFixtures } from "./catalog";

const readAt = "2026-12-08T08:16:00Z";
const novel = novelCardFixtures[0];
const novelSummary = novelSummarySchema.parse(novel);
const { id: chapterId, number, title, paragraphs } = chapterFixtures[0].chapter;
const chapter = { number, title };
const progress = {
  novelId: novel.id,
  chapterId,
  paragraphIndex: 0,
  percent: 0.25,
  clientTs: "2026-12-08T08:15:30Z",
};

export const historySyncFixture: HistorySyncInput = { items: [progress] };

const previousChapter = chapterFixtures.find((item) => item.novel.slug === "nhung-ngay-mua-ben-song")!;
export const historyFixtures: HistoryItem[] = [
  { ...progress, novel: novelSummary, chapter, updatedAt: readAt },
  {
    novelId: previousChapter.novel.id,
    chapterId: previousChapter.chapter.id,
    novel: novelSummarySchema.parse(previousChapter.novel),
    chapter: { number: previousChapter.chapter.number, title: previousChapter.chapter.title },
    paragraphIndex: 1,
    percent: 0.75,
    clientTs: "2026-12-07T08:15:30Z",
    updatedAt: "2026-12-07T08:16:00Z",
  },
];

export const favoriteFixtures: FavoriteItem[] = [
  { novelId: novel.id, novel, notifyNewChapter: true, hasUnreadChapters: true, createdAt: readAt },
  {
    novelId: novelCardFixtures[1].id,
    novel: novelCardFixtures[1],
    notifyNewChapter: false,
    hasUnreadChapters: false,
    createdAt: readAt,
  },
  {
    novelId: "20000000-0000-4000-8000-000000000009",
    novel: null,
    notifyNewChapter: false,
    hasUnreadChapters: false,
    createdAt: readAt,
  },
];

export const bookmarkFixtures: Bookmark[] = [{
  id: "20000000-0000-4003-8000-000000000001",
  novelId: novel.id,
  chapterId,
  novel: novelSummary,
  chapter,
  paragraphIndex: 0,
  excerpt: paragraphs[0],
  note: "Tín hiệu đầu tiên",
  createdAt: readAt,
}];

export const settingsFixture: UserSettings = {
  reader: { ...DEFAULT_READER_SETTINGS },
  voice: {},
  notify: {},
  showMature: false,
};
