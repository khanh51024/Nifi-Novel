import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as getTerms, POST as postTerm } from "@/app/api/v1/admin/banned-terms/route";
import { DELETE as deleteTerm, PATCH as patchTerm } from "@/app/api/v1/admin/banned-terms/[id]/route";
import { GET as getConfig, PUT as putConfig } from "@/app/api/v1/admin/config/route";
import { GET as getGenres, POST as postGenre } from "@/app/api/v1/admin/genres/route";
import { DELETE as deleteGenre, PATCH as patchGenre } from "@/app/api/v1/admin/genres/[id]/route";
import { GET as getStats } from "@/app/api/v1/admin/stats/route";
import { GET as getStickers, POST as postSticker } from "@/app/api/v1/admin/stickers/route";
import { DELETE as deleteSticker, PATCH as patchSticker } from "@/app/api/v1/admin/stickers/[id]/route";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), getClaims: vi.fn(), readRoles: vi.fn(), upload: vi.fn(),
  revalidateTag: vi.fn(), cacheLife: vi.fn(),
}));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag, cacheLife: mocks.cacheLife }));
vi.mock("@/server/db/service-client", () => ({
  getServiceClient: () => ({ rpc: mocks.rpc, storage: { from: () => ({ upload: mocks.upload }) } }),
}));
vi.mock("@/server/db/public-client", () => ({
  createPublicClient: () => ({
    storage: { from: (bucket: string) => ({
      getPublicUrl: (path: string) => ({ data: { publicUrl: `http://localhost:54321/storage/v1/object/public/${bucket}/${path}` } }),
    }) },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims: mocks.getClaims }, from: () => ({ select: () => ({ eq: mocks.readRoles }) }),
  }),
}));

const origin = "https://nifi.example";
const actorId = "2cdc62a7-f640-44d0-9169-05f68995613b";
const route = { params: Promise.resolve({ id: "7" }) };
const staff = { p_actor: actorId, p_staff_session: true };
const updatedAt = "2026-12-18T17:00:00Z";
const config = { key: "feature.maintenance", value: true, isPublic: true };
const genre = { id: 7, slug: "lich-su", name: "Lịch sử", description: null, sortOrder: 1 };
const term = { id: 7, term: "^example$", level: "block", matchType: "regex", createdAt: updatedAt };
const sticker = { id: 7, pack: "Reader", name: "Hello", url: "Reader/example.webp", isActive: true };

function request(path: string, method = "GET", body?: object) {
  return new NextRequest(`${origin}/api/v1/admin/${path}`, {
    method, headers: { origin }, body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: actorId, aal: "aal2" } } });
  mocks.readRoles.mockResolvedValue({ data: [{ role: "admin" }] });
  mocks.rpc.mockResolvedValue({ data: null });
  mocks.upload.mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());

it.each([
  [getConfig, "config", "GET"], [putConfig, "config", "PUT"],
  [getGenres, "genres", "GET"], [postGenre, "genres", "POST"],
  [patchGenre, "genres/7", "PATCH"], [deleteGenre, "genres/7", "DELETE"],
  [getStickers, "stickers", "GET"], [postSticker, "stickers", "POST"],
  [patchSticker, "stickers/7", "PATCH"], [deleteSticker, "stickers/7", "DELETE"],
  [getTerms, "banned-terms", "GET"], [postTerm, "banned-terms", "POST"],
  [patchTerm, "banned-terms/7", "PATCH"], [deleteTerm, "banned-terms/7", "DELETE"],
  [getStats, "stats", "GET"],
] as const)("checks role and aal2 before calling the database for %#", async (handler, path, method) => {
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: actorId, aal: "aal1" } } });
  mocks.readRoles.mockResolvedValueOnce({ data: [{ role: "moderator" }] });
  const forbidden = await handler(request(path, method), route);
  expect(forbidden.status).toBe(403);
  expect(await forbidden.json()).toMatchObject({ code: "FORBIDDEN" });
  const mfa = await handler(request(path, method), route);
  expect(mfa.status).toBe(403);
  expect(await mfa.json()).toMatchObject({ code: "MFA_REQUIRED" });
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("validates config writes and projects only vetted config values", async () => {
  const stored = { ...config, updatedAt };
  mocks.rpc.mockResolvedValueOnce({ data: { entries: [
    stored, { ...stored, key: "ai.gemini.api_key", value: "example" },
    { ...stored, key: "ai.timeouts", value: { firstTokenMs: 1, chunkMs: 1, credential: "example" } },
  ] } }).mockResolvedValueOnce({ data: stored });
  const configResponse = await getConfig(request("config"), {});
  expect(configResponse.headers.get("cache-control")).toBe("private, no-store");
  expect(await configResponse.json()).toEqual({ entries: [stored] });
  for (const invalid of [{ ...config, key: "ai.gemini.api_key" }, { ...config, value: "true" }]) {
    expect((await putConfig(request("config", "PUT", invalid), {})).status).toBe(400);
  }
  expect(await (await putConfig(request("config", "PUT", config), {})).json()).toEqual(stored);
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc).toHaveBeenLastCalledWith("set_config", {
    ...staff, p_key: config.key, p_value: config.value, p_is_public: config.isPublic,
  });
  expect(mocks.revalidateTag).toHaveBeenCalledWith("config:public", { expire: 0 });
});

it("lets an administrator toggle private translation through the config endpoint", async () => {
  const flag = { key: "feature.private_translation", value: false, isPublic: false };
  const stored = { ...flag, updatedAt };
  mocks.rpc.mockResolvedValueOnce({ data: { entries: [stored] } }).mockResolvedValueOnce({ data: stored });
  expect(await (await getConfig(request("config"), {})).json()).toEqual({ entries: [stored] });
  expect((await putConfig(request("config", "PUT", { ...flag, value: "false" }), {})).status).toBe(400);
  expect(await (await putConfig(request("config", "PUT", flag), {})).json()).toEqual(stored);
  expect(mocks.rpc).toHaveBeenLastCalledWith("set_config", {
    ...staff, p_key: flag.key, p_value: false, p_is_public: false,
  });
});

it("manages genres and expires the public catalog tag only after a successful write", async () => {
  const { id, ...input } = genre;
  mocks.rpc.mockResolvedValueOnce({ data: [genre] }).mockResolvedValueOnce({ data: genre })
    .mockResolvedValueOnce({ data: { ...genre, description: "Mô tả" } })
    .mockResolvedValueOnce({ error: { code: "PT409" } });
  expect(await (await getGenres(request("genres"), {})).json()).toEqual([genre]);
  expect((await postGenre(request("genres", "POST", input), {})).status).toBe(201);
  expect(await (await patchGenre(request("genres/7", "PATCH", { description: "Mô tả" }), route)).json())
    .toMatchObject({ id, description: "Mô tả" });
  expect((await deleteGenre(request("genres/7", "DELETE"), route)).status).toBe(409);
  expect(mocks.revalidateTag).toHaveBeenCalledTimes(2);
  expect((await deleteGenre(request("genres/7", "DELETE"), route)).status).toBe(204);
  expect(mocks.revalidateTag).toHaveBeenLastCalledWith("genres", { expire: 0 });
});

function imageForm(bytes: Uint8Array<ArrayBuffer>) {
  const form = new FormData();
  form.append("pack", "Reader");
  form.append("name", "Hello");
  form.append("file", new Blob([bytes], { type: "image/png" }), "hello.png");
  return form;
}

it("converts PNG to bounded WebP, strips metadata, and returns the uploaded public path", async () => {
  const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "blue" } })
    .withMetadata().png().toBuffer();

  mocks.rpc.mockImplementation(async (name: string, args: { p_path: string }) =>
    ({ data: name === "create_admin_sticker" ? { ...sticker, url: args.p_path } : null }));

  const response = await postSticker(request("stickers", "POST", imageForm(Uint8Array.from(png))), {});
  expect(response.status).toBe(201);
  const [[path, bytes, options]] = mocks.upload.mock.calls;
  const hash = createHash("sha256").update(bytes).digest("hex");
  expect(path).toBe(`Reader/${hash}.webp`);
  expect(options).toMatchObject({ contentType: "image/webp" });
  const metadata = await sharp(bytes).metadata();
  expect(metadata).toMatchObject({ format: "webp", width: 512, height: 384 });
  expect(metadata.exif).toBeUndefined();
  expect(metadata.icc).toBeUndefined();
  expect(await response.json()).toMatchObject({ url: `http://localhost:54321/storage/v1/object/public/stickers/${path}` });
  expect(mocks.rpc.mock.calls).toEqual([
    ["authorize_admin_sticker_upload", staff],
    ["create_admin_sticker", { ...staff, p_pack: "Reader", p_name: "Hello", p_path: path }],
  ]);
  expect(mocks.revalidateTag).toHaveBeenCalledWith("stickers", { expire: 0 });
});

it("rejects fake PNGs and oversized uploads before writing Storage", async () => {
  const fake = imageForm(new TextEncoder().encode("this is not a PNG"));
  expect((await postSticker(request("stickers", "POST", fake), {})).status).toBe(400);
  const large = imageForm(new Uint8Array(320 * 1024));
  expect((await postSticker(request("stickers", "POST", large), {})).status).toBe(400);
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("authorize_admin_sticker_upload", staff);
});

it("keeps sticker metadata and cache untouched when Storage rejects the upload", async () => {
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: "blue" } }).png().toBuffer();
  mocks.upload.mockResolvedValueOnce({ error: { message: "upload failed" } });
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const response = await postSticker(request("stickers", "POST", imageForm(Uint8Array.from(png))), {});
    expect(response.status).toBe(500);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("authorize_admin_sticker_upload", staff);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  } finally {
    consoleError.mockRestore();
  }
});

it("lists, hides and deletes stickers using the public bucket URL", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: [sticker] }).mockResolvedValueOnce({ data: { ...sticker, isActive: false } });
  expect(await (await getStickers(request("stickers"), {})).json()).toMatchObject([
    { url: "http://localhost:54321/storage/v1/object/public/stickers/Reader/example.webp" },
  ]);
  const patched = await patchSticker(request("stickers/7", "PATCH", { isActive: false }), route);
  expect(await patched.json()).toMatchObject({ id: 7, isActive: false });
  expect((await deleteSticker(request("stickers/7", "DELETE"), route)).status).toBe(204);
  expect(mocks.revalidateTag).toHaveBeenCalledTimes(2);
});

it("manages banned terms and maps the regex validation SQLSTATE to a problem response", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: [term] }).mockResolvedValueOnce({ data: term })
    .mockResolvedValueOnce({ error: { code: "2201B" } }).mockResolvedValueOnce({ data: { ...term, level: "review" } });
  expect(await (await getTerms(request("banned-terms"), {})).json()).toEqual([term]);
  const { level, matchType, term: pattern } = term;
  expect((await postTerm(request("banned-terms", "POST", { term: pattern, level, matchType }), {})).status).toBe(201);
  const invalid = await patchTerm(request("banned-terms/7", "PATCH", { term: "[", level }), route);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  const updated = await patchTerm(request("banned-terms/7", "PATCH", { term: pattern, level: "review" }), route);
  expect(await updated.json()).toMatchObject({ matchType: "regex", level: "review" });
  expect((await deleteTerm(request("banned-terms/7", "DELETE"), route)).status).toBe(204);
});

it("validates the inclusive date range and audits the admin stats request before reading cached data", async () => {
  for (const query of ["from=2026-01-01&to=2026-04-01", "from=2026-01-02&to=2026-01-01", "from=2026-01-01"]) {
    expect((await getStats(request(`stats?${query}`), {})).status).toBe(400);
  }
  const stats = {
    range: { from: "2026-01-01", to: "2026-01-01" },
    days: [{ date: "2026-01-01", novels: 2, chapters: 9, translations: 4, aiCalls: 6, aiChars: 200 }],
    queue: { pending: 2, manual: 1 }, db: { sizeBytes: 1500, limitBytes: 500_000_000 },
  };
  mocks.rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: stats });
  const response = await getStats(request("stats?from=2026-01-01&to=2026-01-01"), {});
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual(stats);
  expect(mocks.rpc.mock.calls).toEqual([
    ["authorize_admin_stats", staff], ["get_admin_stats", { ...staff, p_from: "2026-01-01", p_to: "2026-01-01" }],
  ]);
  expect(mocks.cacheLife).toHaveBeenCalledWith({ stale: 0, revalidate: 60, expire: 120 });
});

it("honors the database authorization decision before serving any stats response", async () => {
  mocks.rpc.mockResolvedValueOnce({ error: { code: "PT403" } });
  const response = await getStats(request("stats?from=2026-01-01&to=2026-01-01"), {});
  expect(response.status).toBe(403);
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("authorize_admin_stats", staff);
  expect(mocks.cacheLife).not.toHaveBeenCalled();
});
