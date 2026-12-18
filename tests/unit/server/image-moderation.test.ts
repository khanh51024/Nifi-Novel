import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/v1/comments/[id]/route";
import { POST } from "@/app/api/v1/comments/route";
import { commentFixtures, gifFixture } from "@/lib/contracts/fixtures/community";
import { aiGateway } from "@/server/ai";
import { moderateCover, moderateImage } from "@/server/moderation/ai-moderate";
import { fetchGiphyStill, normalizeForModeration } from "@/server/moderation/image";

const { after, rpc, storageFrom, download, selectNovelMaturity } = vi.hoisted(() => ({
  after: vi.fn<(work: () => Promise<void>) => void>(),
  rpc: vi.fn(),
  storageFrom: vi.fn(),
  download: vi.fn(),
  selectNovelMaturity: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), after, connection: async () => {},
}));
vi.mock("@/server/auth/get-actor", () => ({
  getActor: vi.fn(), requireActor: async () => ({ userId: "40000000-0000-4000-8000-000000000123" }),
}));
vi.mock("@/server/db/service-client", () => ({
  getServiceClient: () => ({
    rpc, storage: { from: storageFrom },
    schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: selectNovelMaturity }) }) }) }),
  }),
}));

const { id, novelId } = commentFixtures[0];
const editedAt = "2026-12-18T00:01:02.345678+00:00";
const origin = "http://localhost:3000";
const cover = { novelId, coverPath: novelId + "/" + "a".repeat(64) + ".webp",
  title: "Khu vườn", description: "Hoa trong vườn", isMature: false };
const fetch = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const clean = { decision: "approve", category: "none", severity: 0, reason: "Hợp lệ",
  aiGenerated: null, offTopic: null, visibleText: null };

function raster(color: string) {
  return sharp({ create: { width: 10, height: 8, channels: 3, background: color } });
}

function verdict(output: unknown) {
  vi.spyOn(aiGateway, "object").mockResolvedValueOnce({
    output, model: "mock", finishReason: "stop", cachedTokens: 0, inputTokens: 0, outputTokens: 0,
  });
}

function commentRequest(method: "POST" | "PATCH", body: Record<string, unknown>) {
  return new NextRequest(origin + "/api/v1/comments" + (method === "PATCH" ? "/" + id : ""), {
    method, body: JSON.stringify(body),
    headers: { origin, "Content-Type": "application/json", "Idempotency-Key": id },
  });
}

function createRequest(gif: typeof gifFixture | null, body: string | null = null, stickerId: number | null = null) {
  return commentRequest("POST", { novelId, chapterId: null, parentId: null, isSpoiler: false, gif, body, stickerId });
}

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("AI_MOCK", "1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubGlobal("fetch", fetch);
  fetch.mockReset();
  rpc.mockReset();
  after.mockClear();
  download.mockReset();
  storageFrom.mockReset().mockReturnValue({ download });
  selectNovelMaturity.mockReset().mockResolvedValue({ data: { is_mature: false }, error: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("image input", () => {
  it("resizes to a 768 px long edge and removes metadata", async () => {
    const bytes = await sharp({
      create: { width: 1_200, height: 600, channels: 3, background: "blue" },
    }).withMetadata({ exif: { IFD0: { Copyright: "fixture" } } }).jpeg().toBuffer();
    const image = await normalizeForModeration(bytes);
    expect(image).toMatchObject({ type: "image", mediaType: "image/png" });
    const metadata = await sharp(image.data).metadata();
    expect(metadata).toMatchObject({ format: "png", width: 768, height: 384 });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
  });

  it.each(["gif", "webp"] as const)("normalizes only the first %s frame", async (format) => {
    const frames = Buffer.concat([
      Buffer.from([0, 0, 255, 0, 0, 255]), Buffer.from([255, 0, 0, 255, 0, 0]),
    ]);
    const bytes = await sharp(frames, { raw: { width: 2, height: 2, channels: 3, pageHeight: 1 } })
      .toFormat(format, { lossless: true }).toBuffer();
    expect((await sharp(bytes).metadata()).pages).toBe(2);
    const normalized = await normalizeForModeration(bytes);
    const { data, info } = await sharp(normalized.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(info.height).toBe(1);
    expect([...data]).toEqual([0, 0, 255, 0, 0, 255]);
  });

  it("rebuilds the still URL and uses a matching rendition only when the still is absent", async () => {
    const bytes = await raster("blue").gif().toBuffer();
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(new Response(new Uint8Array(bytes)));
    const url = "https://media1.giphy.com/media/v1.tracking/" + gifFixture.id + "/200.gif?cid=tracking";
    expect(await fetchGiphyStill({ ...gifFixture, url })).toEqual(bytes);
    expect(fetch.mock.calls.map(([url]) => url.href)).toEqual([
      "https://media1.giphy.com/media/" + gifFixture.id + "/giphy_s.gif",
      "https://media1.giphy.com/media/" + gifFixture.id + "/200.gif",
    ]);
    expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: "error", signal: expect.any(AbortSignal) });
    expect(fetch.mock.calls[1][1].signal).toBe(fetch.mock.calls[0][1].signal);
  });

  it.each([
    gifFixture.url.replace("media.giphy.com", "media.giphy.com.example.invalid"),
    gifFixture.url.replace("https:", "http:"),
    gifFixture.url.replace("media.giphy.com", "user@media.giphy.com:8443"),
    gifFixture.url.replace(gifFixture.id, "OtherGifId"),
    gifFixture.url.replace("/giphy.gif", "/untrusted.gif"),
  ])("rejects an invalid GIPHY URL before fetch", async (url) => {
    await expect(fetchGiphyStill({ ...gifFixture, url })).rejects.toThrow("Invalid GIPHY");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sets a five-second deadline and refuses a cross-host redirect", async () => {
    const deadline = vi.spyOn(AbortSignal, "timeout");
    fetch.mockResolvedValueOnce(Response.redirect("https://example.invalid/image", 302));
    await expect(fetchGiphyStill(gifFixture)).rejects.toThrow("GIPHY image unavailable");
    expect(deadline).toHaveBeenCalledExactlyOnceWith(5_000);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(["header", "stream"])("rejects more than 2 MiB by %s", async (mode) => {
    const max = 2 * 1024 * 1024;
    const response = mode === "header" ? new Response("x", { headers: { "Content-Length": String(max + 1) } })
      : new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(max));
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      }));
    fetch.mockResolvedValueOnce(response);
    await expect(fetchGiphyStill(gifFixture)).rejects.toThrow();
  });

  it("rejects a response with an invalid signature", async () => {
    fetch.mockResolvedValueOnce(new Response("<svg/>"));
    await expect(fetchGiphyStill(gifFixture)).rejects.toThrow("Invalid GIPHY image");
  });
});

describe("image verdicts", () => {
  it("downloads the draft cover and allows AI-generated artwork with an off-topic note", async () => {
    download.mockResolvedValueOnce({ data: new Blob([new Uint8Array(await raster("blue").webp().toBuffer())]), error: null });
    verdict({ ...clean, aiGenerated: true, offTopic: true, decision: "reject", severity: 0.8 });
    expect(await moderateCover(cover)).toEqual({
      decision: "approve", category: "none", severity: 0.2, reason: clean.reason, aiGenerated: true, offTopic: true,
    });
    expect(storageFrom).toHaveBeenCalledExactlyOnceWith("covers-draft");
    expect(download).toHaveBeenCalledExactlyOnceWith(cover.coverPath);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a draft path outside the novel and handles a missing cover as an error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await moderateCover({ ...cover, coverPath: "other/" + cover.coverPath })).toEqual({ decision: "error" });
    expect(download).not.toHaveBeenCalled();
    download.mockResolvedValueOnce({ data: null, error: new Error("missing") });
    expect(await moderateCover(cover)).toEqual({ decision: "error" });
    expect(download).toHaveBeenCalledOnce();
  });

  it.each([
    ["sexualized_minors", true, "reject", 1],
    ["suggestive", false, "reject", 0.3],
    ["suggestive", true, "approve", 0.3],
  ])("applies category %s for isMature=%s", async (category, isMature, decision, severity) => {
    verdict({ ...clean, category, severity: 0.3 });
    expect(await moderateImage(await raster("blue").png().toBuffer(), { isMature })).toMatchObject({ decision, severity });
  });

  it("checks words from the image against configured terms without recording the transcription", async () => {
    rpc.mockResolvedValueOnce({ data: {
      terms: [{ term: "tu-cam-thu-nghiem", matchType: "substring", severity: "block" }], hasRegex: false,
    }, error: null });
    verdict({ ...clean, visibleText: "Chữ trong ảnh: tu-cam-thu-nghiem" });
    const result = await moderateImage(await raster("blue").png().toBuffer(), { isMature: true });
    expect(result).toMatchObject({ decision: "reject", severity: 1 });
    expect(result).not.toHaveProperty("visibleText");
  });
});

describe("comment moderation through the route handlers", () => {
  it.each([
    ["blue", "approve"],
    ["#ff0000", "reject"],
    [null, "error"],
  ])("schedules a GIF-only POST and records %s as %s", async (color, decision) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rpc.mockResolvedValueOnce({ data: { ...commentFixtures[0], body: null, gif: gifFixture, editedAt: null, needsModeration: false } })
      .mockResolvedValueOnce({ data: true })
      .mockResolvedValueOnce({ data: "ok" });
    if (color) fetch.mockResolvedValueOnce(new Response(new Uint8Array(await raster(color).gif().toBuffer())));
    else fetch.mockRejectedValueOnce(new Error("unavailable"));

    expect((await POST(createRequest(gifFixture), {})).status).toBe(201);
    expect(after).toHaveBeenCalledOnce();
    await after.mock.calls[0][0]();
    expect(fetch).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenLastCalledWith("record_auto_moderation_target", {
      p_target_type: "comment", p_target: id, p_decision: decision,
      p_result: expect.objectContaining({ bodyHash: createHash("sha256").update("").digest("hex"), editedAt: null }),
    });
  });

  it("suppresses a repeated GIF-only moderation attempt using the existing database limit", async () => {
    rpc.mockResolvedValueOnce({ data: { ...commentFixtures[0], body: null, gif: gifFixture, editedAt: null, needsModeration: false } })
      .mockResolvedValueOnce({ data: false });
    expect((await POST(createRequest(gifFixture), {})).status).toBe(201);
    await after.mock.calls[0][0]();
    expect(rpc).toHaveBeenLastCalledWith("check_public_rate_limit", expect.objectContaining({ p_limit: 1 }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("moderates an edited text and its GIF together and records invalid output against the edited snapshot", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = "Bình luận đã sửa";
    rpc.mockResolvedValueOnce({ data: { ...commentFixtures[0], body, gif: gifFixture, editedAt } })
      .mockResolvedValueOnce({ data: "manual" });
    selectNovelMaturity.mockResolvedValueOnce({ data: { is_mature: true }, error: null });
    fetch.mockResolvedValueOnce(new Response(new Uint8Array(await raster("blue").gif().toBuffer())));
    verdict({ ...clean, aiGenerated: "unknown" });

    expect((await PATCH(commentRequest("PATCH", { body }), { params: Promise.resolve({ id }) })).status).toBe(200);
    expect(after).toHaveBeenCalledOnce();
    await after.mock.calls[0][0]();
    expect(aiGateway.object).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: expect.objectContaining({
      system: expect.stringContaining("isMature=true"),
      messages: [{ role: "user", content: [
        { type: "text", text: expect.stringContaining(body) },
        { type: "image", mediaType: "image/png", data: expect.any(Uint8Array) },
        { type: "text", text: expect.stringContaining("</moderation-data-") },
      ] }],
    }) }), expect.anything());
    expect(rpc).toHaveBeenLastCalledWith("record_auto_moderation_target", {
      p_target_type: "comment", p_target: id, p_decision: "error",
      p_result: { bodyHash: createHash("sha256").update(body).digest("hex"), editedAt },
    });
    expect(warn).toHaveBeenCalledWith("AI moderation requires manual review");
  });

  it("retains text moderation and leaves a sticker-only POST out of after", async () => {
    const body = "Bình luận chữ";
    rpc.mockResolvedValueOnce({ data: { ...commentFixtures[0], body, gif: null, needsModeration: true } })
      .mockResolvedValueOnce({ data: "ok" })
      .mockResolvedValueOnce({ data: { ...commentFixtures[0], body: null, gif: null, needsModeration: false } });
    expect((await POST(createRequest(null, body), {})).status).toBe(201);
    await after.mock.calls[0][0]();
    expect(rpc).toHaveBeenLastCalledWith("record_auto_moderation_target", expect.objectContaining({ p_decision: "approve" }));
    expect((await POST(createRequest(null, null, 1), {})).status).toBe(201);
    expect(after).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });
});
