import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as create } from "@/app/api/v1/novels/route";
import { DELETE as remove, PATCH as update } from "@/app/api/v1/novels/[slug]/route";
import { POST as cover } from "@/app/api/v1/novels/[slug]/cover/route";
import { PUT as hide } from "@/app/api/v1/novels/[slug]/hidden/route";
import { POST as submit } from "@/app/api/v1/novels/[slug]/submit/route";
import { GET as list } from "@/app/api/v1/studio/novels/route";
import { GET as detail } from "@/app/api/v1/studio/novels/[id]/route";
import { GET as stats } from "@/app/api/v1/studio/novels/[id]/stats/route";
import { POST as withdraw } from "@/app/api/v1/studio/withdraw/route";
import { errorCodes } from "@/lib/contracts/errors";
import { COVER_MAX_BYTES, studioNovelDetailSchema } from "@/lib/contracts/studio";
import { studioNovelDetailFixtures, studioNovelFixtures, studioStatsFixture } from "@/lib/contracts/fixtures/studio";
import { CATALOG_CACHE_TAGS } from "@/server/services/catalog";

const { rpc, from, claims, roleRows, upload, sign, signBatch, revalidateTag, revalidatePath } = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), claims: vi.fn(), roleRows: vi.fn(), upload: vi.fn(), sign: vi.fn(),
  signBatch: vi.fn(), revalidateTag: vi.fn(), revalidatePath: vi.fn(),
}));

vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("next/cache", () => ({ revalidateTag, revalidatePath }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims: claims },
    from: () => ({ select: () => ({ eq: roleRows }) }),
  }),
}));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc, storage: { from } }) }));
vi.mock("@/server/db/public-client", () => ({
  createPublicClient: () => ({
    storage: { from: (bucket: string) => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: "/" + bucket + "/" + path } }) }) },
  }),
}));

const origin = "https://nifi.example";
const actorId = "2a024598-797d-4b41-b09c-3a26e3c0d076";
const [draft, pending, approved] = studioNovelFixtures;
const currentCover = approved.id + "/" + "a".repeat(64) + ".webp";
const nextCover = approved.id + "/" + "b".repeat(64) + ".webp";
const previewUrl = "/signed/cover.webp?token=fixture";
const createInput = {
  title: draft.title, titleOriginal: null, altTitles: [], authorName: null, sourceLang: "vi", originLang: null,
  description: null, genres: draft.genres, status: "ongoing", isMature: false, rightsConfirmed: true,
};

function request(method: string, path: string, body?: object, requestOrigin = origin) {
  return new NextRequest(origin + "/api/v1/" + path, {
    method, headers: { Origin: requestOrigin },
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
}

const route = (slug = draft.slug) => ({ params: Promise.resolve({ slug }) });
const studioNovelRoute = { params: Promise.resolve({ id: approved.id }) };

function reference(novel = draft) {
  rpc.mockResolvedValueOnce({ data: {
    id: novel.id, slug: novel.slug, isPublished: novel.state === "approved", pendingReview: novel.state === "pending",
  } });
}

function asReader() {
  roleRows.mockResolvedValueOnce({ data: [{ role: "reader" }] });
}

function coverForm(bytes: Uint8Array<ArrayBuffer>, name = "cover.png") {
  const form = new FormData();
  form.append("file", new Blob([bytes]), name);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  claims.mockResolvedValue({ data: { claims: { sub: actorId } } });
  roleRows.mockResolvedValue({ data: [{ role: "author" }] });
  from.mockReturnValue({ upload, createSignedUrl: sign, createSignedUrls: signBatch });
});
afterEach(() => vi.unstubAllEnvs());

describe("studio novel mutations", () => {
  it("creates a draft with the verified actor and reports the daily limit", async () => {
    rpc.mockResolvedValueOnce({ data: { id: draft.id, slug: draft.slug } });
    const response = await create(request("POST", "novels", createInput), undefined);
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ id: draft.id, slug: draft.slug });
    expect(rpc).toHaveBeenCalledWith("create_novel", {
      p_actor: actorId, p_data: expect.objectContaining({ title: draft.title, genre_slugs: draft.genres, rights_confirmed: true }),
    });
    rpc.mockResolvedValueOnce({ error: { code: "PT429", details: "123" } });
    const limited = await create(request("POST", "novels", createInput), undefined);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("123");
  });

  it("rejects anonymous, reader, cross-origin and extra-field create requests", async () => {
    claims.mockResolvedValueOnce({ data: null });
    expect((await create(request("POST", "novels", createInput), undefined)).status).toBe(401);
    asReader();
    expect((await create(request("POST", "novels", createInput), undefined)).status).toBe(403);
    expect((await create(request("POST", "novels", createInput, "https://cross-origin.example"), undefined)).status).toBe(403);
    expect((await create(request("POST", "novels", { ...createInput, p_actor: draft.id }), undefined)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("patches by UUID and by slug and expires catalog tags after public genre and status changes", async () => {
    reference();
    rpc.mockResolvedValueOnce({ data: { mode: "direct" } });
    const result = await update(request("PATCH", "novels/" + draft.id, { title: "  Draft update  " }), route(draft.id));
    expect(await result.json()).toEqual({ applied: "direct", revisionId: null });
    expect(rpc).toHaveBeenNthCalledWith(1, "resolve_studio_novel", { p_novel: draft.id, p_slug: null, p_actor: actorId });
    expect(rpc).toHaveBeenNthCalledWith(2, "update_novel", {
      p_novel: draft.id, p_actor: actorId, p_data: expect.objectContaining({ title: "Draft update" }),
    });
    expect(revalidateTag).not.toHaveBeenCalled();

    reference(approved);
    const revisionId = approved.pendingRevision?.id;
    rpc.mockResolvedValueOnce({ data: { mode: "revision", revisionId } });
    const publicPatch = await update(request("PATCH", "novels/" + approved.slug, {
      title: "Revised title", genres: ["tien-hiep"], status: "hiatus",
    }), route(approved.slug));
    expect(await publicPatch.json()).toEqual({ applied: "revision", revisionId });
    expect(rpc).toHaveBeenNthCalledWith(3, "resolve_studio_novel", {
      p_novel: null, p_slug: approved.slug, p_actor: actorId,
    });
    expect(revalidateTag).toHaveBeenCalledWith(CATALOG_CACHE_TAGS.novel(approved.id), { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith(CATALOG_CACHE_TAGS.genres, { expire: 0 });
  });

  it("reports pending changes and rejects cover_path in JSON", async () => {
    reference(pending);
    rpc.mockResolvedValueOnce({ error: { code: "PT409", details: "PENDING_REVIEW" } });
    const result = await update(request("PATCH", "novels/" + pending.slug, { title: "Title" }), route(pending.slug));
    expect(result.status).toBe(409);
    const problem = await result.json();
    expect(problem).toMatchObject({ code: "PENDING_REVIEW", type: "/errors/pending-review" });
    expect(errorCodes).toContain(problem.code);

    rpc.mockClear();
    expect((await update(request("PATCH", "novels/" + draft.slug, { cover_path: currentCover }), route())).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("submits a novel, reports missing fields and propagates owner and rate errors", async () => {
    reference();
    rpc.mockResolvedValueOnce({ data: draft.id });
    const path = "novels/" + draft.slug + "/submit";
    expect(await (await submit(request("POST", path), route())).json()).toEqual({ queueId: draft.id });
    reference();
    rpc.mockResolvedValueOnce({ error: { code: "PT400", details: '["description","cover"]' } });
    const bad = await submit(request("POST", path), route());
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: "VALIDATION_FAILED", fields: ["description", "cover"] });

    reference();
    rpc.mockResolvedValueOnce({ error: { code: "PT429" } });
    expect((await submit(request("POST", path), route())).status).toBe(429);
    rpc.mockResolvedValueOnce({ error: { code: "PT403" } });
    expect((await submit(request("POST", path), route())).status).toBe(403);
  });

  it("hides and deletes a published novel and rejects invalid and forbidden writes", async () => {
    const path = "novels/" + approved.slug;
    expect((await hide(request("PUT", path + "/hidden", { hidden: "true" }), route(approved.slug))).status).toBe(400);
    reference(approved);
    rpc.mockResolvedValueOnce({ data: null });
    const hidden = await hide(request("PUT", path + "/hidden", { hidden: true }), route(approved.slug));
    expect(await hidden.json()).toEqual({ hidden: true });
    expect(rpc).toHaveBeenLastCalledWith("set_novel_hidden", { p_actor: actorId, p_novel: approved.id, p_hidden: true });
    expect(revalidateTag).toHaveBeenCalledWith(CATALOG_CACHE_TAGS.toc(approved.id), { expire: 0 });

    reference(approved);
    rpc.mockResolvedValueOnce({ data: null });
    expect((await remove(request("DELETE", path), route(approved.slug))).status).toBe(204);
    expect(rpc).toHaveBeenLastCalledWith("delete_novel", { p_actor: actorId, p_novel: approved.id });
    expect(revalidateTag).toHaveBeenCalledWith(CATALOG_CACHE_TAGS.novelSlug(approved.slug), { expire: 0 });
    rpc.mockResolvedValueOnce({ error: { code: "PT403" } });
    expect((await remove(request("DELETE", path), route(approved.slug))).status).toBe(403);
  });

  it("returns the withdrawal type and denies a reader", async () => {
    const path = "studio/withdraw";
    const input = { targetType: "chapter", targetId: draft.id };
    rpc.mockResolvedValueOnce({ data: "revision" });
    expect(await (await withdraw(request("POST", path, input), undefined)).json()).toEqual({ withdrawn: "revision" });
    expect(rpc).toHaveBeenLastCalledWith("withdraw_studio_submission", {
      p_actor: actorId, p_target_type: "chapter", p_target: draft.id,
    });
    asReader();
    expect((await withdraw(request("POST", path, input), undefined)).status).toBe(403);
  });
});

describe("cover upload", () => {
  it("writes only the normalized WebP under its hash and returns a private preview", async () => {
    const bytes = await sharp({ create: { width: 20, height: 30, channels: 3, background: "#933078" } }).png().toBuffer();
    reference(approved);
    rpc.mockResolvedValueOnce({ data: { mode: "revision", revisionId: approved.pendingRevision?.id } });
    upload.mockResolvedValueOnce({ error: null });
    sign.mockResolvedValueOnce({ data: { signedUrl: previewUrl }, error: null });

    const response = await cover(request("POST", "novels/" + approved.id + "/cover",
      coverForm(new Uint8Array(bytes), "mislabeled.txt")), route(approved.id));
    expect(response.status).toBe(200);
    expect(from).toHaveBeenCalledWith("covers-draft");
    const [[path, savedBytes, options]] = upload.mock.calls;
    expect(path).toBe(approved.id + "/" + createHash("sha256").update(savedBytes).digest("hex") + ".webp");
    expect(options).toMatchObject({ contentType: "image/webp" });
    expect(await sharp(savedBytes).metadata()).toMatchObject({ format: "webp", width: 600, height: 900 });
    expect(sign).toHaveBeenCalledWith(path, 600);
    expect(rpc).toHaveBeenLastCalledWith("update_novel", {
      p_actor: actorId, p_novel: approved.id, p_data: { cover_path: path },
    });
    expect(await response.json()).toEqual({ coverPath: path, previewUrl, width: 600, height: 900 });
  });

  it("rejects renamed text, an oversized file, a forbidden actor and a pending novel before writing storage", async () => {
    const path = "novels/" + draft.slug + "/cover";
    reference();
    expect((await cover(request("POST", path, coverForm(new TextEncoder().encode("fake"))), route())).status).toBe(400);
    reference();
    const large = await cover(request("POST", path, coverForm(new Uint8Array(COVER_MAX_BYTES + 1))), route());
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({ status: 413, code: "VALIDATION_FAILED" });
    asReader();
    expect((await cover(request("POST", path, coverForm(new Uint8Array(1))), route())).status).toBe(403);
    reference(pending);
    expect((await cover(request("POST", path, coverForm(new Uint8Array(1))), route(pending.slug))).status).toBe(409);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("studio reads", () => {
  it("requires authentication before reading novel detail", async () => {
    claims.mockResolvedValueOnce({ data: null });
    const response = await detail(request("GET", "studio/novels/" + approved.id), studioNovelRoute);
    expect(response.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns 404 for a reader when the detail RPC hides the novel", async () => {
    asReader();
    rpc.mockResolvedValueOnce({ error: { code: "PT404" } });
    const response = await detail(request("GET", "studio/novels/" + approved.id), studioNovelRoute);
    expect(response.status).toBe(404);
    expect(rpc).toHaveBeenCalledWith("get_studio_novel", { p_actor: actorId, p_novel: approved.id });
    expect(signBatch).not.toHaveBeenCalled();
  });

  it("returns the studio detail contract with public and signed cover URLs", async () => {
    const novel = studioNovelDetailFixtures[2];
    rpc.mockResolvedValueOnce({ data: { ...novel, coverPath: currentCover, coverPreviewPath: nextCover } });
    signBatch.mockResolvedValueOnce({ data: [{ path: nextCover, signedUrl: previewUrl }] });
    const response = await detail(request("GET", "studio/novels/" + approved.id), studioNovelRoute);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = await response.json();
    expect(studioNovelDetailSchema.parse(body)).toEqual(body);
    expect(body).toEqual({ ...novel, coverUrl: "/covers/" + currentCover, coverPreviewUrl: previewUrl });
    expect(signBatch).toHaveBeenCalledWith([nextCover], 600);
  });

  it("signs only visible previews, returns distinct public covers and advances the keyset cursor", async () => {
    rpc.mockResolvedValueOnce({ data: [
      { ...approved, createdAt: approved.updatedAt, coverPath: currentCover, coverPreviewPath: nextCover },
      { ...draft, createdAt: draft.updatedAt, coverPath: null, coverPreviewPath: "lookahead-only" },
    ] });
    signBatch.mockResolvedValueOnce({ data: [{ path: nextCover, signedUrl: previewUrl }] });
    const path = "studio/novels?limit=1";
    const response = await list(request("GET", path), undefined);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const page = await response.json();
    expect(page).toEqual({ items: [{ ...approved, coverUrl: "/covers/" + currentCover, coverPreviewUrl: previewUrl }],
      nextCursor: expect.any(String) });
    expect(signBatch).toHaveBeenCalledWith([nextCover], 600);
    rpc.mockResolvedValueOnce({ data: [] });
    await list(request("GET", path + "&cursor=" + page.nextCursor), undefined);
    expect(rpc).toHaveBeenLastCalledWith("list_studio_novels", {
      p_actor: actorId, p_state: null, p_after_at: approved.updatedAt, p_after_id: approved.id, p_limit: 1,
    });
    expect((await list(request("GET", path + "&limit=2"), undefined)).status).toBe(400);
    expect((await list(request("GET", path + "&cursor=bad!"), undefined)).status).toBe(400);
    expect((await list(request("GET", "studio/novels?state=unknown"), undefined)).status).toBe(400);
  });

  it("reports owner stats and rejects invalid ranges and non-owned novels", async () => {
    const path = "studio/novels/" + approved.id + "/stats";
    rpc.mockResolvedValueOnce({ data: studioStatsFixture });
    const get = () => stats(request("GET", path + "?from=2026-11-01&to=2026-11-30"), studioNovelRoute);
    expect(await (await get()).json()).toEqual(studioStatsFixture);
    expect(rpc).toHaveBeenLastCalledWith("get_studio_novel_stats", {
      p_actor: actorId, p_novel: approved.id, p_from: "2026-11-01", p_to: "2026-11-30",
    });
    expect((await stats(request("GET", path + "?from=2026-11-30&to=2026-11-01"), studioNovelRoute)).status).toBe(400);
    rpc.mockResolvedValueOnce({ error: { code: "PT404" } });
    expect((await get()).status).toBe(404);
  });
});
