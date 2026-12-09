import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as genres } from "@/app/api/v1/genres/route";
import { GET as search } from "@/app/api/v1/novels/route";
import { GET as novel } from "@/app/api/v1/novels/[slug]/route";
import { GET as toc } from "@/app/api/v1/novels/[slug]/chapters/route";
import { GET as chapter } from "@/app/api/v1/novels/[slug]/chapters/[number]/route";
import { GET as similar } from "@/app/api/v1/novels/[slug]/similar/route";
import { GET as rankings } from "@/app/api/v1/rankings/route";
import { novelDetailFixtures, chapterFixtures } from "@/lib/contracts/fixtures/catalog";
import { getActor, type Actor } from "@/server/auth/get-actor";
import * as catalog from "@/server/services/catalog";

const { rpc, settingsFrom, settingsMaybeSingle } = vi.hoisted(() => ({
  rpc: vi.fn(), settingsFrom: vi.fn(), settingsMaybeSingle: vi.fn(),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/auth/get-actor", () => ({ getActor: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ from: settingsFrom }),
}));
vi.mock("@/server/services/catalog", () => ({
  searchNovels: vi.fn(), getNovel: vi.fn(), getToc: vi.fn(), getChapter: vi.fn(),
  getSimilar: vi.fn(), listGenres: vi.fn(), getRankings: vi.fn(),
}));

const cacheHeader = "public, s-maxage=60, stale-while-revalidate=300";
const fixture = novelDetailFixtures[0];
const novelPath = `/novels/${fixture.slug}`;
const actor: Actor = { userId: fixture.id, roles: ["reader"], aal: "aal1", bannedUntil: null };

function request(path: string, headers?: HeadersInit) {
  return new NextRequest(`https://nifi.example/api/v1${path}`, { headers });
}

const slugParams = { params: Promise.resolve({ slug: fixture.slug }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VERCEL", "1");
  rpc.mockResolvedValue({ data: true, error: null });
  vi.mocked(getActor).mockResolvedValue(null);
  settingsFrom.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: settingsMaybeSingle }) }) });
});
afterEach(() => vi.unstubAllEnvs());

describe("public catalog API", () => {
  it("validates search filters, calls the search bucket with a hashed IP and returns cacheable results", async () => {
    vi.mocked(catalog.searchNovels).mockResolvedValueOnce({ items: [], nextCursor: null });
    const response = await search(request("/novels?q=truyen&viOnly=1&sort=relevance&limit=2", {
      "x-vercel-forwarded-for": "2001:0DB8:0000:0000:0000:0000:0000:0001",
      "x-forwarded-for": "192.0.2.77",
    }), {});
    expect(rpc).toHaveBeenCalledWith("check_public_rate_limit", {
      p_bucket: "search", p_key_hash: createHash("sha256").update("2001:db8::1").digest("hex"),
      p_window: 60, p_limit: 60,
    });
    expect(catalog.searchNovels).toHaveBeenCalledWith(
      { q: "truyen", viOnly: true, sort: "relevance", limit: 2 }, { includeMature: false },
    );
    expect(response.headers.get("cache-control")).toBe(cacheHeader);
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(settingsFrom).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ items: [], nextCursor: null });
  });

  it("rejects keywords longer than 200 characters", async () => {
    const response = await search(request(`/novels?q=${"a".repeat(201)}`), {});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(catalog.searchNovels).not.toHaveBeenCalled();
  });

  it("returns a non-cacheable 429 with Retry-After when searches are limited", async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null });
    const response = await search(request("/novels"), {});
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ code: "RATE_LIMITED", status: 429 });
    expect(catalog.searchNovels).not.toHaveBeenCalled();
  });

  it("serves novel details and sends aliases to the canonical API URL with a 301", async () => {
    vi.mocked(catalog.getNovel).mockResolvedValueOnce({ kind: "ok", novel: fixture })
      .mockResolvedValueOnce({ kind: "redirect", slug: fixture.slug });
    const details = await novel(request(novelPath), slugParams);
    expect(details.status).toBe(200);
    expect(await details.json()).toEqual(fixture);
    const redirect = await novel(request("/novels/ten-cu"), { params: Promise.resolve({ slug: "ten-cu" }) });
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get("location")).toBe(`/api/v1${novelPath}`);
  });

  it.each([{ kind: "gone", status: 410 }, { kind: "not_found", status: 404 }] as const)(
    "returns an RFC 9457 problem for $kind", async ({ kind, status }) => {
      vi.mocked(catalog.getNovel).mockResolvedValueOnce({ kind });
      const response = await novel(request(novelPath), slugParams);
      expect(response.status).toBe(status);
      expect(response.headers.get("content-type")).toBe("application/problem+json");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toMatchObject({ status, requestId: response.headers.get("x-request-id") });
    },
  );

  it("loads at most 200 chapter numbers per TOC request", async () => {
    vi.mocked(catalog.getToc).mockResolvedValueOnce({ from: 100, to: 299, total: 301, items: [] });
    const good = await toc(request(`${novelPath}/chapters?from=100`), slugParams);
    const bad = await toc(request(`${novelPath}/chapters?from=100&to=300`), slugParams);
    expect(good.status).toBe(200);
    expect(bad.status).toBe(400);
    expect(catalog.getToc).toHaveBeenCalledExactlyOnceWith(fixture.slug, 100, 299, { includeMature: false });
  });

  it("serves chapters and rejects a non-decimal chapter number", async () => {
    const payload = chapterFixtures[0];
    const path = `/novels/${payload.novel.slug}/chapters`;
    const params = (number: string) => ({ params: Promise.resolve({ slug: payload.novel.slug, number }) });
    vi.mocked(catalog.getChapter).mockResolvedValueOnce(payload);
    const response = await chapter(request(`${path}/1`), params("1"));
    expect(await response.json()).toEqual(payload);
    const invalid = await chapter(request(`${path}/1e2`), params("1e2"));
    expect(invalid.status).toBe(400);
    expect(catalog.getChapter).toHaveBeenCalledExactlyOnceWith(payload.novel.slug, 1, { includeMature: false });
  });

  it("limits similar novels to 12 and validates ranking types", async () => {
    vi.mocked(catalog.getSimilar).mockResolvedValueOnce([]);
    vi.mocked(catalog.getRankings).mockResolvedValueOnce([]);
    expect((await similar(request(`${novelPath}/similar`), slugParams)).status).toBe(200);
    expect((await similar(request(`${novelPath}/similar?limit=13`), slugParams)).status).toBe(400);
    expect(catalog.getSimilar).toHaveBeenCalledExactlyOnceWith(fixture.slug, 12, { includeMature: false });
    expect((await rankings(request("/rankings?type=views7d&limit=15"), {})).status).toBe(200);
    expect((await rankings(request("/rankings?type=invalid"), {})).status).toBe(400);
    expect(catalog.getRankings).toHaveBeenCalledExactlyOnceWith("views7d", 15, { includeMature: false });
  });

  it.each([true, false])("uses show_mature=%s for authenticated catalog lists and keeps them private", async (showMature) => {
    vi.mocked(getActor).mockResolvedValue(actor);
    settingsMaybeSingle.mockResolvedValue({ data: { show_mature: showMature }, error: null });
    vi.mocked(catalog.searchNovels).mockResolvedValueOnce({ items: [], nextCursor: null });
    vi.mocked(catalog.getSimilar).mockResolvedValueOnce([]);
    vi.mocked(catalog.getRankings).mockResolvedValueOnce([]);
    const headers = { Cookie: "session=test" };
    const responses = await Promise.all([
      search(request("/novels?genres=tien-hiep", headers), {}),
      similar(request(`${novelPath}/similar`, headers), slugParams),
      rankings(request("/rankings?type=featured", headers), {}),
    ]);
    const opts = { includeMature: showMature };
    expect(catalog.searchNovels).toHaveBeenCalledWith(expect.objectContaining({ genres: ["tien-hiep"] }), opts);
    expect(catalog.getSimilar).toHaveBeenCalledWith(fixture.slug, 12, opts);
    expect(catalog.getRankings).toHaveBeenCalledWith("featured", 20, opts);
    expect(settingsFrom).toHaveBeenCalledWith("user_settings");
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("vary")).toBe("Cookie");
    }
  });

  it("rejects a caller-supplied maturity override", async () => {
    const response = await search(request("/novels?includeMature=true"), {});
    expect(response.status).toBe(400);
    expect(catalog.searchNovels).not.toHaveBeenCalled();
  });

  it("serves genres from the shared 30/minute bucket for other public reads", async () => {
    vi.mocked(catalog.listGenres).mockResolvedValueOnce([]);
    expect((await genres(request("/genres"), {})).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("check_public_rate_limit", expect.objectContaining({
      p_bucket: "catalog", p_limit: 30, p_window: 60,
    }));
    rpc.mockResolvedValueOnce({ data: false, error: null });
    expect((await genres(request("/genres"), {})).status).toBe(429);
    expect(catalog.listGenres).toHaveBeenCalledOnce();
  });
});
