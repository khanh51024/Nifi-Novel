import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PUT } from "@/app/api/v1/novels/[slug]/rating/route";
import { GET } from "@/app/api/v1/novels/[slug]/ratings/route";
import { myRatingFixture, ratingFixtures } from "@/lib/contracts/fixtures/rating";

const { rpc, getClaims, after, moderateText, revalidateTag } = vi.hoisted(() => ({
  rpc: vi.fn(), getClaims: vi.fn(), after: vi.fn(), moderateText: vi.fn(), revalidateTag: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {}, after,
}));
vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/moderation/ai-moderate", () => ({ moderateText }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "reader" }] }) }) }),
  }),
}));
vi.mock("@/server/db/public-client", () => ({
  createPublicClient: () => ({
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.example/${bucket}/${path}` } }),
      }),
    },
  }),
}));

const origin = "https://nifi.example";
const slug = "den-cua-ben-can";
const mine = { ...myRatingFixture, user: { ...myRatingFixture.user!, avatarUrl: "reviewer/photo.png" } };
const { id, novelId } = mine;
const actorId = mine.user.id;
const route = (segment = slug) => ({ params: Promise.resolve({ slug: segment }) });
const input = { score: 4, review: "  Một nhận xét.  " };

function request(method: string, path: string, body?: object, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1/novels/${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { origin: requestOrigin },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: actorId } } });
});
afterEach(() => vi.unstubAllEnvs());

describe("rating writes", () => {
  it.each(["approved", "pending"])("returns a %s rating and revalidates again after AI", async (moderationStatus) => {
    const rating = { ...mine, review: "Một nhận xét.", moderationStatus };
    rpc.mockResolvedValueOnce({ data: { slug, rating } });
    const response = await PUT(request("PUT", `${novelId}/rating`, input), route(novelId));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...rating, user: { ...mine.user, avatarUrl: "https://storage.example/avatars/reviewer/photo.png" },
    });
    expect(rpc).toHaveBeenCalledWith("save_novel_rating", {
      p_actor: actorId, p_novel: novelId, p_slug: null, p_score: 4, p_review: "Một nhận xét.",
    });
    expect(revalidateTag.mock.calls).toEqual([
      [`novel:${novelId}`, { expire: 0 }], [`novel-slug:${slug}`, { expire: 0 }],
    ]);
    expect(moderateText).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledOnce();
    await after.mock.calls[0][0]();
    expect(moderateText).toHaveBeenCalledWith({
      targetType: "rating", targetId: id, text: rating.review, updatedAt: rating.updatedAt,
    });
    expect(revalidateTag).toHaveBeenCalledTimes(4);
  });

  it("accepts a slug and skips AI for a star-only rating", async () => {
    rpc.mockResolvedValueOnce({ data: { slug, rating: { ...mine, review: null } } });
    expect((await PUT(request("PUT", `${slug}/rating`, { score: 4, review: null }), route())).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("save_novel_rating", expect.objectContaining({
      p_novel: null, p_slug: slug, p_review: null,
    }));
    expect(after).not.toHaveBeenCalled();
  });

  it("rejects cross-origin, anonymous and invalid requests before writing", async () => {
    const path = `${slug}/rating`;
    expect((await PUT(request("PUT", path, input, "https://other.example"), route())).status).toBe(403);
    getClaims.mockResolvedValueOnce({ data: null });
    expect((await PUT(request("PUT", path, input), route())).status).toBe(401);
    expect((await PUT(request("PUT", path, { ...input, score: 6 }), route())).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["PT403", 403, "FORBIDDEN"],
    ["PT404", 404, "FORBIDDEN"],
    ["PT422", 422, "CONTENT_BLOCKED"],
    ["PT429", 429, "RATE_LIMITED"],
  ])("maps write failure %s", async (sqlstate, status, code) => {
    rpc.mockResolvedValueOnce({ error: { code: sqlstate } });
    const response = await PUT(request("PUT", `${slug}/rating`, input), route());
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
    if (status === 429) expect(response.headers.get("Retry-After")).toBeTruthy();
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("includes mutedUntil on a review restriction", async () => {
    const mutedUntil = "2026-12-18T10:00:00+00:00";
    rpc.mockResolvedValueOnce({
      error: { code: "PT403", message: "Bạn đang bị hạn chế viết bình luận, nhận xét", details: mutedUntil },
    });
    const response = await PUT(request("PUT", `${slug}/rating`, input), route());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN", mutedUntil });
  });

  it("deletes a rating by slug and invalidates the canonical tags", async () => {
    rpc.mockResolvedValueOnce({ data: { novelId, slug } });
    const response = await DELETE(request("DELETE", `${slug}/rating`), route());
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(rpc).toHaveBeenCalledWith("remove_novel_rating", { p_actor: actorId, p_novel: null, p_slug: slug });
    expect(revalidateTag).toHaveBeenCalledWith(`novel-slug:${slug}`, { expire: 0 });
  });

  it("requires authentication to delete", async () => {
    getClaims.mockResolvedValueOnce({ data: null });
    expect((await DELETE(request("DELETE", `${slug}/rating`), route())).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("rating reads", () => {
  it("returns a private guest page and uses the last visible row as the next cursor", async () => {
    getClaims.mockResolvedValue({ data: null });
    const [first, second] = ratingFixtures.map((rating) => ({ ...rating, user: null }));
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: { items: [first, second], mine: null } });
    const response = await GET(request("GET", `${slug}/ratings?limit=1`), route());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const page = await response.json();
    expect(page).toMatchObject({ items: [first], mine: null, nextCursor: expect.any(String) });
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: { items: [second], mine: null } });
    const next = await GET(request("GET", `${slug}/ratings?limit=1&cursor=${page.nextCursor}`), route());
    expect(await next.json()).toEqual({ items: [second], mine: null, nextCursor: null });
    expect(rpc).toHaveBeenLastCalledWith("list_novel_ratings", {
      p_actor: null, p_slug: slug, p_limit: 1, p_after_id: first.id, p_after_created_at: first.createdAt,
    });
  });

  it("keeps a hidden review in mine with the verified actor", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: {
      items: [], mine: { ...mine, moderationStatus: "rejected" },
    } });
    const response = await GET(request("GET", `${slug}/ratings`), route());
    expect(await response.json()).toMatchObject({ items: [], mine: { id, moderationStatus: "rejected" } });
    expect(rpc).toHaveBeenLastCalledWith("list_novel_ratings", expect.objectContaining({ p_actor: actorId, p_slug: slug }));
  });

  it("rejects a malformed cursor before fetching ratings", async () => {
    rpc.mockResolvedValueOnce({ data: true });
    expect((await GET(request("GET", `${slug}/ratings?cursor=abcd`), route())).status).toBe(400);
    expect(rpc).toHaveBeenCalledOnce();
  });
});
