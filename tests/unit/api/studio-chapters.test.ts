import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as remove, GET as detail, PATCH as update } from "@/app/api/v1/chapters/[id]/route";
import { POST as create } from "@/app/api/v1/novels/[slug]/chapters/route";
import { POST as preview } from "@/app/api/v1/novels/[slug]/chapters/import/route";
import { PUT as order } from "@/app/api/v1/novels/[slug]/chapters/order/route";
import { POST as submit } from "@/app/api/v1/novels/[slug]/chapters/submit/route";
import { GET as list } from "@/app/api/v1/studio/novels/[id]/chapters/route";
import { chapterFingerprint } from "@/server/moderation/simhash";

const { claims, roles, rpc, revalidateTag } = vi.hoisted(() => ({
  claims: vi.fn(), roles: vi.fn(), rpc: vi.fn(), revalidateTag: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims: claims },
    from: () => ({ select: () => ({ eq: roles }) }),
  }),
}));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const origin = "https://nifi.example";
const actor = "2a024598-797d-4b41-b09c-3a26e3c0d076";
const novel = "8c1dd718-a132-4f5a-9299-3770a0426793";
const chapter = "0564d323-d1f0-4093-9ce2-cc3ecf0ecef1";
const second = "016a14b7-b46d-40c0-bb46-4bc93855bb75";
const slug = "ten-truyen";
const novelRoute = { params: Promise.resolve({ slug }) };
const chapterRoute = { params: Promise.resolve({ id: chapter }) };
const listRoute = { params: Promise.resolve({ id: novel }) };
const path = `novels/${slug}/chapters`;
const chapterPath = `chapters/${chapter}`;
const draft = { title: null, label: null, volume: null, content: "Vie\u0323\u0302t\r\n\u0000Nam" };
const item = {
  id: chapter, number: 1, title: "Chương 1", label: null, volume: null, publishedAt: null, state: "draft",
  charCount: 8, pendingRevision: null, lastDecision: null, duplicateWarning: { kind: "near", distance: 2 },
  updatedAt: "2027-01-01T00:00:00Z",
};

function request(method: string, route: string, body?: object, headers?: Record<string, string>) {
  return new NextRequest(origin + "/api/v1/" + route, {
    method, headers: { Origin: origin, ...headers },
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
}

function reference(isPublished = false) {
  rpc.mockResolvedValueOnce({ data: { id: novel, slug, isPublished, pendingReview: false } });
}

function textFile(data: Uint8Array<ArrayBuffer> | string, filename = "chapters.txt") {
  const form = new FormData();
  form.set("file", new Blob([data]), filename);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  claims.mockResolvedValue({ data: { claims: { sub: actor } } });
  roles.mockResolvedValue({ data: [{ role: "author" }] });
});
afterEach(() => vi.unstubAllEnvs());

describe("studio chapter routes", () => {
  it("creates a batch under the verified actor and fingerprints normalized content", async () => {
    reference();
    rpc.mockResolvedValueOnce({ data: [chapter] });
    const response = await create(request("POST", path, { chapters: [draft] }), novelRoute);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ids: [chapter] });
    expect(rpc).toHaveBeenLastCalledWith("create_chapters", {
      p_actor: actor, p_novel: novel, p_chapters: [{
        ...draft, content: "Việt\nNam", ...chapterFingerprint("Việt\nNam"),
      }],
    });
  });

  it("rejects missing credentials, foreign origins, extra fields and oversized JSON or chapter content", async () => {
    claims.mockResolvedValueOnce({ data: null });
    expect((await create(request("POST", path, { chapters: [draft] }), novelRoute)).status).toBe(401);
    expect((await create(request("POST", path, {}, { Origin: "https://foreign.example" }), novelRoute)).status).toBe(403);
    expect((await create(request("POST", path, { chapters: [{ ...draft, userId: actor }] }), novelRoute)).status).toBe(400);
    expect((await create(request("POST", path, {}, { "Content-Length": "5242881" }), novelRoute)).status).toBe(400);
    expect((await create(request("POST", path, {
      chapters: [{ ...draft, content: "a".repeat(100_001) }],
    }), novelRoute)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("imports a BOM-prefixed UTF-8 file for preview with no chapter write", async () => {
    reference();
    rpc.mockResolvedValueOnce({ data: null });
    const response = await preview(request("POST", path + "/import",
      textFile("\ufeffChương 1: Mở đầu\r\nĐoạn một.\r\nChapter 2\r\nĐoạn hai.\n第 3 章\nĐoạn ba.")), novelRoute);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.chapters).toMatchObject([
      { number: 1, title: "Mở đầu", content: "Đoạn một." },
      { number: 2, title: null, content: "Đoạn hai." },
      { number: 3, title: null, content: "Đoạn ba." },
    ]);
    expect(body.truncated).toBe(false);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["resolve_studio_novel", "limit_studio_chapter_import"]);
  });

  it("rejects non-UTF-8 files and propagates the import rate limit", async () => {
    reference();
    rpc.mockResolvedValueOnce({ data: null });
    expect((await preview(request("POST", path + "/import", textFile(Uint8Array.of(0xc0))), novelRoute)).status).toBe(400);
    reference();
    rpc.mockResolvedValueOnce({ error: { code: "PT429", details: "123" } });
    const response = await preview(request("POST", path + "/import", textFile("text")), novelRoute);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("123");
  });

  it("binds submission to the resolved novel and propagates forbidden ownership", async () => {
    reference();
    rpc.mockResolvedValueOnce({ data: 2 });
    const body = { chapterIds: [chapter, second] };
    expect(await (await submit(request("POST", path + "/submit", body), novelRoute)).json()).toEqual({ submitted: 2 });
    expect(rpc).toHaveBeenLastCalledWith("submit_chapters", { p_actor: actor, p_novel: novel, p_chapter_ids: body.chapterIds });
    rpc.mockResolvedValueOnce({ error: { code: "PT403" } });
    expect((await submit(request("POST", path + "/submit", body), novelRoute)).status).toBe(403);
  });

  it("applies complete order and rejects duplicate IDs", async () => {
    reference(true);
    rpc.mockResolvedValueOnce({ data: null });
    expect((await order(request("PUT", path + "/order", { order: [second, chapter] }), novelRoute)).status).toBe(204);
    expect(rpc).toHaveBeenLastCalledWith("reorder_chapters", { p_actor: actor, p_novel: novel, p_order: [second, chapter] });
    expect(revalidateTag).toHaveBeenCalledWith(`toc:${novel}`, { expire: 0 });
    expect((await order(request("PUT", path + "/order", { order: [chapter, chapter] }), novelRoute)).status).toBe(400);
  });

  it("reads private detail with verified staff AAL and hides it from outsiders", async () => {
    claims.mockResolvedValueOnce({ data: { claims: { sub: actor, aal: "aal2" } } });
    roles.mockResolvedValueOnce({ data: [{ role: "moderator" }] });
    rpc.mockResolvedValueOnce({ data: { ...item, content: "draft", pendingRevisionContent: null } });
    const response = await detail(request("GET", chapterPath), chapterRoute);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ title: item.title, duplicateWarning: item.duplicateWarning, content: "draft" });
    expect(rpc).toHaveBeenLastCalledWith("get_studio_chapter", { p_actor: actor, p_chapter: chapter, p_staff_session: true });
    roles.mockResolvedValueOnce({ data: [{ role: "reader" }] });
    rpc.mockResolvedValueOnce({ error: { code: "PT404" } });
    expect((await detail(request("GET", chapterPath), chapterRoute)).status).toBe(404);
  });

  it("patches nullable metadata and fingerprints new content, then maps pending review to RFC 9457", async () => {
    const patch = { label: null, volume: null, content: "Nội dung mới." };
    rpc.mockResolvedValueOnce({ data: { novelId: novel, isPublished: true, applied: "revision", revisionId: second } });
    const response = await update(request("PATCH", chapterPath, patch), chapterRoute);
    expect(await response.json()).toEqual({ applied: "revision", revisionId: second });
    expect(rpc).toHaveBeenLastCalledWith("update_chapter", {
      p_actor: actor, p_chapter: chapter, p_data: { ...patch, ...chapterFingerprint(patch.content) },
    });
    rpc.mockResolvedValueOnce({ error: { code: "PT409", details: "PENDING_REVIEW" } });
    const conflict = await update(request("PATCH", chapterPath, patch), chapterRoute);
    expect(conflict.status).toBe(409);
    expect(conflict.headers.get("Content-Type")).toContain("application/problem+json");
    expect(await conflict.json()).toMatchObject({ code: "PENDING_REVIEW" });
  });

  it("soft-deletes through the write RPC and rejects reader deletes", async () => {
    rpc.mockResolvedValueOnce({ data: { novelId: novel, isPublished: true } });
    expect((await remove(request("DELETE", chapterPath), chapterRoute)).status).toBe(204);
    expect(rpc).toHaveBeenLastCalledWith("delete_studio_chapter", { p_actor: actor, p_chapter: chapter });
    roles.mockResolvedValueOnce({ data: [{ role: "reader" }] });
    expect((await remove(request("DELETE", chapterPath), chapterRoute)).status).toBe(403);
  });

  it("lists studio chapters by status with a continuation cursor and rejects invalid cursors", async () => {
    rpc.mockResolvedValueOnce({ data: [item, { ...item, id: second, number: 3 }] });
    const response = await list(request("GET", `studio/novels/${novel}/chapters?status=draft&cursor=1&limit=1`), listRoute);
    expect(await response.json()).toEqual({ items: [item], nextCursor: "1" });
    expect(rpc).toHaveBeenLastCalledWith("list_studio_chapters", {
      p_actor: actor, p_novel: novel, p_status: "draft", p_after: 1, p_limit: 1,
    });
    expect((await list(request("GET", `studio/novels/${novel}/chapters?cursor=bad`), listRoute)).status).toBe(400);
  });
});
