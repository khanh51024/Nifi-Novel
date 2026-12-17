import { beforeEach, describe, expect, it, vi } from "vitest";
import { commentFixtures, communityFixtureId } from "@/lib/contracts/fixtures/community";
import { listComments } from "@/server/services/community";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: () => ({ storage: {
  from: (bucket: string) => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.example/${bucket}/${path}` } }) }),
} }) }));

const [first, second] = commentFixtures;
const query = { novelId: first.novelId, sort: "top" as const, limit: 1 };

beforeEach(() => rpc.mockReset());

describe("community service", () => {
  it("passes a scope-bound cursor with full timestamp precision and the top sort key", async () => {
    const createdAt = "2026-12-18T00:00:00.123456+00:00";
    rpc.mockResolvedValueOnce({ data: [{ ...first, createdAt }, second] }).mockResolvedValueOnce({ data: [second] });
    const page = await listComments(query, null);
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toEqual(expect.any(String));
    await expect(listComments({ ...query, cursor: page.nextCursor! }, null)).resolves.toMatchObject({ nextCursor: null });
    expect(rpc).toHaveBeenLastCalledWith("list_comments", expect.objectContaining({
      p_actor: null, p_after_created_at: createdAt, p_after_id: first.id, p_after_reaction_total: first.reactionTotal,
    }));
    await expect(listComments({ ...query, sort: "newest", cursor: page.nextCursor! }, null))
      .rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
    await expect(listComments({ ...query, chapterId: communityFixtureId(200), cursor: page.nextCursor! }, null))
      .rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("converts storage paths to public media URLs", async () => {
    rpc.mockResolvedValueOnce({ data: [{ ...first,
      author: { ...first.author!, avatarUrl: "reader/avatar.webp" },
      sticker: { id: 1, pack: "Ga cuối trời", name: "Chào bạn", url: "ga/1.webp" },
    }] });
    await expect(listComments(query, null)).resolves.toMatchObject({ items: [{
      author: { avatarUrl: "https://storage.example/avatars/reader/avatar.webp" },
      sticker: { url: "https://storage.example/stickers/ga/1.webp" },
    }] });
  });
});
