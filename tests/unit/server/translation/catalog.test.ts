import { expect, it, vi } from "vitest";
import { chapterFixtures } from "@/lib/contracts/fixtures/catalog";
import { getChapter } from "@/server/services/catalog";

const { chapterRpc, serviceRpc } = vi.hoisted(() => ({
  chapterRpc: vi.fn(),
  serviceRpc: vi.fn(),
}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: () => ({ rpc: chapterRpc }) }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc: serviceRpc }) }));

it.each([false, true])("distinguishes isSourceOutdated=%s on stale chapter translations", async (isSourceOutdated) => {
  const { novel, chapter, translation, prevNumber, nextNumber } = chapterFixtures[0];
  chapterRpc.mockResolvedValueOnce({
    data: {
      novel: { ...novel, coverPath: null },
      chapter: { ...chapter, content: chapter.paragraphs.join("\n\n") },
      translation: translation && {
        id: translation.id,
        title: translation.title,
        paragraphs: translation.paragraphs,
        totalParagraphs: translation.totalParagraphs,
        status: translation.status,
        provider: "human",
      },
      prev: prevNumber,
      next: nextNumber,
    },
    error: null,
  });
  serviceRpc.mockReset().mockResolvedValueOnce({ data: { isStale: true, isSourceOutdated }, error: null });

  expect((await getChapter(novel.slug, chapter.number))?.translation).toMatchObject({
    isSourceOutdated,
    isStale: true,
  });
  expect(serviceRpc).toHaveBeenCalledExactlyOnceWith("translation_freshness", { p_translation: translation?.id });
});

it("keeps the public payload untranslated when there is no shared translation", async () => {
  const { novel, chapter } = chapterFixtures[0];
  chapterRpc.mockReset().mockResolvedValueOnce({ data: {
    novel: { ...novel, coverPath: null },
    chapter: { ...chapter, content: chapter.paragraphs.join("\n\n") },
    translation: null,
    prev: null,
    next: null,
  }, error: null });
  serviceRpc.mockReset();

  expect(await getChapter(novel.slug, chapter.number)).toMatchObject({ translation: null });
  expect(chapterRpc).toHaveBeenCalledExactlyOnceWith("get_chapter_with_nav", { p_slug: novel.slug, p_number: chapter.number });
  expect(serviceRpc).not.toHaveBeenCalled();
});
