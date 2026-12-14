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
      translation: { ...translation, isSourceOutdated },
      prev: prevNumber,
      next: nextNumber,
    },
    error: null,
  });
  serviceRpc.mockResolvedValueOnce({ data: true, error: null });

  expect((await getChapter(novel.slug, chapter.number))?.translation).toMatchObject({
    isSourceOutdated,
    isStale: true,
  });
});
