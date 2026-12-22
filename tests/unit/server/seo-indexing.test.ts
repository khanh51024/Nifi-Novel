import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/(public)/truyen/[slug]/[chapter]/page";
import { chapterFixtures } from "@/lib/contracts/fixtures/catalog";
import { getChapter } from "@/server/services/catalog";

const { chapterRpc, serviceRpc } = vi.hoisted(() => ({ chapterRpc: vi.fn(), serviceRpc: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: () => ({ rpc: chapterRpc }) }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc: serviceRpc }) }));

const { novel, chapter } = chapterFixtures[0];

function replyWith(sourceLang: string, translation: { provider: string; status: string } | null) {
  chapterRpc.mockResolvedValueOnce({
    data: {
      novel: { ...novel, sourceLang, isMature: false, coverPath: null },
      chapter: { ...chapter, content: chapter.paragraphs.join("\n\n") },
      translation: translation && {
        ...translation, id: "30000000-0000-4000-8000-000000000001", title: null, paragraphs: {}, totalParagraphs: 2,
      },
      prev: null, next: null,
    },
    error: null,
  });
  serviceRpc.mockResolvedValueOnce({ data: { isStale: false, isSourceOutdated: false }, error: null });
}

beforeEach(() => {
  vi.stubEnv("SEO_INDEX_AI_TRANSLATIONS", "");
  chapterRpc.mockReset();
  serviceRpc.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

it.each([
  ["en", { provider: "gemini", status: "done" }, false],
  ["zh", { provider: "openrouter", status: "done" }, false],
  ["en", { provider: "human", status: "done" }, true],
  ["en", { provider: "gemini", status: "processing" }, true],
  ["en", null, true],
  ["vi", null, true],
])("%s chapter with translation %o: isIndexable=%s", async (sourceLang, translation, expected) => {
  replyWith(sourceLang, translation);
  expect((await getChapter(novel.slug, chapter.number))?.isIndexable).toBe(expected);
});

it("indexes AI translations only when the operator opts in", async () => {
  vi.stubEnv("SEO_INDEX_AI_TRANSLATIONS", "true");
  replyWith("en", { provider: "gemini", status: "done" });
  expect((await getChapter(novel.slug, chapter.number))?.isIndexable).toBe(true);
});

it.each([
  [{ provider: "gemini", status: "done" }, { index: false, follow: true }],
  [{ provider: "human", status: "done" }, undefined],
])("puts the same decision in the chapter page metadata: %o", async (translation, robots) => {
  replyWith("en", translation);
  const metadata = await generateMetadata({
    params: Promise.resolve({ slug: novel.slug, chapter: `chuong-${chapter.number}` }),
    searchParams: Promise.resolve({}),
  });
  expect(metadata.robots).toEqual(robots);
  expect(metadata.alternates?.canonical).toBe(`/truyen/${novel.slug}/chuong-${chapter.number}`);
});
