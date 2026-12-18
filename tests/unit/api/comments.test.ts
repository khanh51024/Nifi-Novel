import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/v1/comments/route";
import { DELETE, PATCH } from "@/app/api/v1/comments/[id]/route";
import { GET as getReplies } from "@/app/api/v1/comments/[id]/replies/route";
import { DELETE as removeReaction, PUT as addReaction } from "@/app/api/v1/comments/[id]/reaction/route";
import { POST as postReport } from "@/app/api/v1/reports/route";
import { GET as getStickers } from "@/app/api/v1/stickers/route";
import { commentFixtures, communityFixtureId, gifFixture, replyFixtures } from "@/lib/contracts/fixtures/community";

const { rpc, getClaims, after, moderateText, stickerRows } = vi.hoisted(() => ({
  rpc: vi.fn(), getClaims: vi.fn(), after: vi.fn(), moderateText: vi.fn(), stickerRows: vi.fn(),
}));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {}, after,
}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/moderation/ai-moderate", () => ({ moderateText }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "reader" }] }) }) }),
  }),
}));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: () => ({
  from: () => ({ select: () => ({ eq: () => ({ order: () => ({ order: () => ({ order: stickerRows }) }) }) }) }),
  storage: { from: (bucket: string) => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.example/${bucket}/${path}` } }) }) },
}) }));

const [comment] = commentFixtures;
const [reply] = replyFixtures;
const { id, novelId } = comment;
const actor = communityFixtureId(101);
const key = communityFixtureId(200);
const route = { params: Promise.resolve({ id }) };
const origin = "https://nifi.example";
const create = {
  novelId, chapterId: null, parentId: null, body: " Pha\u0302̀n\u202e này hay ", gif: null, stickerId: null, isSpoiler: false,
};
const report = { targetType: "comment", targetId: id, reason: "spam", detail: null };

function request(path: string, method = "GET", body?: object, headers?: Record<string, string>) {
  return new NextRequest(`${origin}/api/v1${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body), headers: { origin, ...headers },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: actor } } });
});
afterEach(() => vi.unstubAllEnvs());

describe("comment API reads", () => {
  it("lists roots as a guest using the IP limiter and private caching", async () => {
    getClaims.mockResolvedValueOnce({ data: null });
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: [comment] });
    const res = await GET(request(`/comments?novelId=${novelId}&limit=10`, "GET", undefined, {
      "x-forwarded-for": "192.0.2.1", "x-vercel-forwarded-for": "192.0.2.1",
    }), {});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({ items: [{ id }], nextCursor: null });
    expect(rpc).toHaveBeenNthCalledWith(1, "check_public_rate_limit", expect.objectContaining({
      p_bucket: "community", p_key_hash: expect.stringMatching(/^[a-f\d]{64}$/),
    }));
    expect(rpc).toHaveBeenNthCalledWith(2, "list_comments", expect.objectContaining({ p_actor: null, p_novel: novelId, p_limit: 10 }));
  });

  it("rate limits a read before loading any comments", async () => {
    rpc.mockResolvedValueOnce({ data: false });
    const res = await GET(request(`/comments?novelId=${novelId}`), {});
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("lists replies privately and validates the parent id", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: [reply] }).mockResolvedValueOnce({ data: true });
    const res = await getReplies(request(`/comments/${id}/replies`), route);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({ items: [{ id: reply.id }], nextCursor: null });
    expect(rpc).toHaveBeenNthCalledWith(2, "list_comments", expect.objectContaining({ p_parent: id, p_actor: actor }));
    const invalid = await getReplies(request("/comments/x/replies"), { params: Promise.resolve({ id: "x" }) });
    expect(invalid.status).toBe(400);
  });

  it("returns public packs with media URLs and enforces rate limits", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false });
    stickerRows.mockResolvedValueOnce({ data: [{ id: 1, pack: "Bạn đọc", name: "Cảm ơn", storage_path: "ban-doc/4.webp" }] });
    const res = await getStickers(request("/stickers"), {});
    expect(res.headers.get("cache-control")).toContain("public");
    expect(await res.json()).toEqual({ packs: [{ pack: "Bạn đọc", stickers: [{
      id: 1, pack: "Bạn đọc", name: "Cảm ơn", url: "https://storage.example/stickers/ban-doc/4.webp",
    }] }] });
    expect((await getStickers(request("/stickers"), {})).status).toBe(429);
  });
});

describe("comment API writes", () => {
  it("validates Origin, a UUID idempotency key and the strict body before writing", async () => {
    expect((await POST(request("/comments", "POST", create, { origin: "https://other.example" }), {})).status).toBe(403);
    expect((await POST(request("/comments", "POST", create), {})).status).toBe(400);
    expect((await POST(request("/comments", "POST", create, { "Idempotency-Key": "not-a-uuid" }), {})).status).toBe(400);
    expect((await POST(request("/comments", "POST", { ...create, userId: actor }, { "Idempotency-Key": key }), {})).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("normalizes the body and defers AI until after a successful response", async () => {
    const body = "Phần này hay";
    rpc.mockResolvedValueOnce({ data: { ...comment, body, needsModeration: true } });
    const res = await POST(request("/comments", "POST", create, { "Idempotency-Key": key }), {});
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data).toMatchObject({ id, body });
    expect(data).not.toHaveProperty("needsModeration");
    expect(rpc).toHaveBeenCalledWith("create_comment", expect.objectContaining({ p_actor: actor, p_body: body, p_idempotency_key: key }));
    expect(moderateText).not.toHaveBeenCalled();
    await after.mock.calls[0][0]();
    expect(moderateText).toHaveBeenCalledWith({ targetType: "comment", targetId: id, text: body, editedAt: comment.editedAt });
  });

  it("schedules moderation for a GIF-only post", async () => {
    const body = null;
    const gif = gifFixture;
    const editedAt = null;
    rpc.mockResolvedValueOnce({ data: { ...comment, body, gif, editedAt, needsModeration: false } });
    const res = await POST(request("/comments", "POST", { ...create, body, gif }, { "Idempotency-Key": key }), {});
    expect(res.status).toBe(201);
    expect(after).toHaveBeenCalledOnce();
    expect(moderateText).not.toHaveBeenCalled();
    await after.mock.calls[0][0]();
    expect(moderateText).toHaveBeenCalledExactlyOnceWith({ targetType: "comment", targetId: id, text: null, editedAt, gif, novelId });
  });

  it("reports the gif field when the comment RPC rejects GIF during a flag change", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "PT400", details: "gif" } });
    const response = await POST(request("/comments", "POST", { ...create, gif: gifFixture }, {
      "Idempotency-Key": key,
    }), {});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED", fields: ["gif"] });
    expect(after).not.toHaveBeenCalled();
  });

  it("does not requeue a replay with text", async () => {
    const body = "Retry body";
    rpc.mockResolvedValueOnce({ data: { ...comment, body, gif: null, needsModeration: false } });
    const res = await POST(request("/comments", "POST", { ...create, body }, { "Idempotency-Key": key }), {});
    expect(res.status).toBe(201);
    expect(after).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "PT422", message: "Tài khoản mới chưa được gửi liên kết" }, 422, "CONTENT_BLOCKED"],
    [{ code: "PT422", message: "Bình luận chứa từ ngữ bị cấm" }, 422, "CONTENT_BLOCKED"],
    [{ code: "PT403", message: "Bạn đang bị hạn chế bình luận", details: "2026-12-20T09:00:00+00:00" }, 403, "FORBIDDEN"],
    [{ code: "PT403", message: "Tài khoản đang bị khóa" }, 403, "FORBIDDEN"],
    [{ code: "PT400", message: "Chương không thuộc truyện" }, 400, "VALIDATION_FAILED"],
    [{ code: "PT429", details: "15" }, 429, "RATE_LIMITED"],
  ])("maps RPC error %j to a problem response", async (error, status, code) => {
    rpc.mockResolvedValueOnce({ error });
    const res = await POST(request("/comments", "POST", create, { "Idempotency-Key": key }), {});
    const body = await res.json();
    expect(res.status).toBe(status);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(body).toMatchObject({ code, status, requestId: res.headers.get("x-request-id") });
    if (status === 422 && "message" in error) expect(body.detail).toBe(error.message);
    if (status === 403 && "details" in error) expect(body.mutedUntil).toBe(error.details);
    if (status === 429) expect(res.headers.get("retry-after")).toBe("15");
    expect(after).not.toHaveBeenCalled();
  });

  it("updates a comment, schedules moderation, and rejects excess fields", async () => {
    rpc.mockResolvedValueOnce({ data: { ...comment, body: "Bản sửa", editedAt: "2026-12-18T00:00:00Z" } });
    expect((await PATCH(request(`/comments/${id}`, "PATCH", { body: " Bản sửa " }), route)).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("edit_comment", { p_actor: actor, p_comment: id, p_body: "Bản sửa" });
    expect(after).toHaveBeenCalledOnce();
    expect((await PATCH(request(`/comments/${id}`, "PATCH", { body: "Bản sửa", gif: null }), route)).status).toBe(400);
  });

  it("schedules moderation when the edit RPC returns an updated GIF without text", async () => {
    const gif = { ...gifFixture, id: "UpdatedGifId", url: "https://media.giphy.com/media/UpdatedGifId/giphy.gif" };
    const editedAt = "2026-12-18T00:00:00Z";
    rpc.mockResolvedValueOnce({ data: { ...comment, body: null, gif, editedAt } });
    const res = await PATCH(request(`/comments/${id}`, "PATCH", { body: "Bản sửa" }), route);
    expect(res.status).toBe(200);
    expect(after).toHaveBeenCalledOnce();
    expect(moderateText).not.toHaveBeenCalled();
    await after.mock.calls[0][0]();
    expect(moderateText).toHaveBeenCalledExactlyOnceWith({ targetType: "comment", targetId: id, text: null, editedAt, gif, novelId });
  });

  it("deletes with an empty 204 response and verifies authentication", async () => {
    rpc.mockResolvedValueOnce({ data: null });
    const res = await DELETE(request(`/comments/${id}`, "DELETE"), route);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(rpc).toHaveBeenCalledWith("delete_comment", { p_actor: actor, p_comment: id });
    getClaims.mockResolvedValueOnce({ data: null });
    expect((await DELETE(request(`/comments/${id}`, "DELETE"), route)).status).toBe(401);
  });

  it("adds or removes a reaction and returns the complete count shape", async () => {
    rpc.mockResolvedValueOnce({ data: { reactionCounts: { like: 1 }, reactionTotal: 1, myReaction: "like" } })
      .mockResolvedValueOnce({ data: { reactionCounts: {}, reactionTotal: 0, myReaction: null } });
    const path = `/comments/${id}/reaction`;
    const res = await addReaction(request(path, "PUT", { reaction: "like" }), route);
    expect(await res.json()).toEqual({
      reactionCounts: { like: 1, love: 0, haha: 0, wow: 0, sad: 0, angry: 0 }, reactionTotal: 1, myReaction: "like",
    });
    expect(await (await removeReaction(request(path, "DELETE"), route)).json()).toMatchObject({ reactionTotal: 0, myReaction: null });
    expect(rpc).toHaveBeenLastCalledWith("set_reaction", { p_actor: actor, p_comment: id, p_reaction: null, p_return_snapshot: true });
    expect((await addReaction(request(path, "PUT", { reaction: "like", extra: true }), route)).status).toBe(400);
    expect((await removeReaction(request(path, "DELETE", undefined, { origin: "https://other.example" }), route)).status).toBe(403);
  });

  it("creates a report and maps duplicate reports to 409", async () => {
    rpc.mockResolvedValueOnce({ data: key }).mockResolvedValueOnce({ error: { code: "PT409" } });
    const res = await postReport(request("/reports", "POST", report, { "Idempotency-Key": key }), {});
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: key });
    expect(rpc).toHaveBeenCalledWith("create_report", expect.objectContaining({ p_actor: actor, p_target: id, p_idempotency_key: key }));
    expect((await postReport(request("/reports", "POST", report), {})).status).toBe(409);
    expect((await postReport(request("/reports", "POST", { ...report, weight: 3 }), {})).status).toBe(400);
  });
});
