import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import { getSitemap, getSitemapFiles, renderSitemap, renderSitemapIndex } from "@/server/services/sitemap";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/env", () => ({
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  }),
}));

const first = "10000000-0000-4000-8000-000000000001";
const second = "10000000-0000-4000-8000-000000000002";
const date = "2026-12-09T10:00:00+00:00";
const novel = { slug: "truyen-mau", source_lang: "en", updated_at: date };
const fetchMock = vi.fn<typeof fetch>();

function requests(table: string) {
  return fetchMock.mock.calls.map(([input, init]) => new Request(input, init))
    .filter((request) => new URL(request.url).pathname === `/rest/v1/${table}`);
}

function chapter(number: number, provider?: string) {
  return {
    number,
    updated_at: date,
    chapter_translations: provider
      ? [{ provider, status: "done", updated_at: "2026-12-10T10:00:00+00:00" }]
      : [],
  };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://stories.example");
  vi.stubEnv("SEO_INDEX_AI_TRANSLATIONS", "");
  vi.stubGlobal("fetch", fetchMock.mockReset());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sitemap", () => {
  it("lists public pages with an empty catalog", async () => {
    fetchMock.mockImplementation(async () => Response.json([]));
    expect(await getSitemapFiles()).toEqual(["pages.xml"]);
    const pages = await getSitemap("pages.xml");
    expect(pages).toContainEqual({ path: "/" });
    expect(pages).toContainEqual({ path: "/tim-kiem" });
    expect(pages?.every((page) => page.lastModified === undefined)).toBe(true);
    expect(await getSitemap(`${first}-0.xml`)).toBeNull();
    expect(await getSitemap("invalid.xml")).toBeNull();
  });

  it("paginates short PostgREST batches, using the public catalog filters and publishable key", async () => {
    const fixtures = [
      { id: first, moderation: "approved" },
      { id: second, moderation: "approved" },
      { id: second.replace(/2$/, "3"), moderation: "approved", mature: true },
      { id: second.replace(/2$/, "4"), moderation: "approved", removed: true },
      { id: second.replace(/2$/, "5"), moderation: "approved", hidden: true },
      { id: second.replace(/2$/, "6"), moderation: "pending" },
      { id: second.replace(/2$/, "7"), moderation: "approved", unpublished: true },
    ];
    fetchMock.mockImplementation(async (input) => {
      const { pathname, searchParams: filters } = new URL(String(input));
      if (pathname.endsWith("/genres")) {
        expect(filters.get("is_active")).toBe("eq.true");
        const after = Number(filters.get("id")?.slice(3));
        return Response.json([{ id: 1, slug: "fantasy" }, { id: 2, slug: "do-thi" }]
          .filter(({ id }) => id > after).slice(0, 1));
      }

      const after = filters.get("id")?.slice(3) ?? "";
      const visible = fixtures.filter((row) => row.id > after
        && (!row.mature || filters.get("is_mature") !== "eq.false")
        && (!row.removed || filters.get("deleted_at") !== "is.null")
        && (!row.hidden || filters.get("author_hidden") !== "eq.false")
        && (row.moderation === "approved" || filters.get("moderation_status") !== "eq.approved")
        && (!row.unpublished || filters.get("published_at") !== "not.is.null"));
      return Response.json(visible.slice(0, 1).map(({ id }) => ({ id, chapters: [] })));
    });
    expect(await getSitemapFiles()).toEqual(["pages.xml", `${first}-0.xml`, `${second}-0.xml`]);
    expect(await getSitemap("pages.xml")).toEqual(expect.arrayContaining([
      { path: "/the-loai/fantasy" }, { path: "/the-loai/do-thi" },
    ]));
    expect(requests("novels")).toHaveLength(3);
    expect(requests("genres")).toHaveLength(3);
    for (const request of [...requests("novels"), ...requests("genres")]) {
      expect(request.headers.get("apikey")).toBe("sb_publishable_test");
      expect(new URL(request.url).searchParams.has("offset")).toBe(false);
    }
  });

  it("reserves one URL for the novel and splits chapters at the 50,000th URL", async () => {
    fetchMock.mockImplementation(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname.endsWith("/novels")) {
        if (searchParams.get("id") === `gt.${first}`) return Response.json([]);
        if (searchParams.get("id") === `eq.${first}`) return Response.json([novel]);
        return Response.json([{ id: first, source_lang: "en", chapters: [{ number: 50_000 }] }]);
      }
      expect(searchParams.get("select")).toBe("number,updated_at,chapter_translations(provider,status,updated_at)");
      expect(searchParams.get("published_at")).toBe("not.is.null");
      expect(searchParams.get("moderation_status")).toBe("eq.approved");
      expect(searchParams.get("deleted_at")).toBe("is.null");
      const [after, end] = searchParams.getAll("number").map((filter) => Number(filter.split(".")[1]));
      const last = Math.min(end, after + 499, 50_000);
      return Response.json(Array.from({ length: Math.max(0, last - after) }, (_, i) => chapter(after + i + 1)));
    });
    expect(await getSitemapFiles()).toEqual(["pages.xml", `${first}-0.xml`, `${first}-1.xml`]);

    const entries = await getSitemap(`${first}-0.xml`);
    expect(entries).toHaveLength(50_000);
    expect(entries?.[0]).toEqual({ path: "/truyen/truyen-mau", lastModified: date });
    expect(entries?.[49_999]).toEqual({ path: "/truyen/truyen-mau/chuong-49999", lastModified: date });
    expect(await getSitemap(`${first}-1.xml`)).toEqual([
      { path: "/truyen/truyen-mau/chuong-50000", lastModified: date },
    ]);
  });

  it("excludes AI-only translations by default and keeps original and human-translated chapters", async () => {
    fetchMock.mockImplementation(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname.endsWith("/novels")) return Response.json([novel]);
      if (searchParams.getAll("number")[0] !== "gt.0") return Response.json([]);
      return Response.json([chapter(1), chapter(2, "gemini"), chapter(3, "human")]);
    });
    expect(await getSitemap(`${first}-0.xml`)).toEqual([
      { path: "/truyen/truyen-mau", lastModified: date },
      { path: "/truyen/truyen-mau/chuong-1", lastModified: date },
      { path: "/truyen/truyen-mau/chuong-3", lastModified: "2026-12-10T10:00:00+00:00" },
    ]);
    vi.stubEnv("SEO_INDEX_AI_TRANSLATIONS", "true");
    expect(await getSitemap(`${first}-0.xml`)).toContainEqual(
      { path: "/truyen/truyen-mau/chuong-2", lastModified: "2026-12-10T10:00:00+00:00" },
    );
  });

  it("escapes XML URLs and uses exact and descendant robots rules", () => {
    expect(renderSitemap([{ path: "/tim-kiem?a=1&b='yes'" }]))
      .toContain("<loc>https://stories.example/tim-kiem?a=1&amp;b=%27yes%27</loc>");
    expect(renderSitemapIndex(["test&x.xml"])).toContain(
      "<sitemap><loc>https://stories.example/sitemap.xml?file=test%26x.xml</loc></sitemap>",
    );
    expect(robots().sitemap).toBe("https://stories.example/sitemap.xml");
    expect(robots().rules).toMatchObject({ disallow: expect.arrayContaining(["/me$", "/me/", "/me?", "/tim-kiem?"]) });
    expect(robots().rules).not.toMatchObject({ disallow: expect.arrayContaining(["/me"]) });
  });
});
