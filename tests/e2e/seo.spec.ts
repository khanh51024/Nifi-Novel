import { expect, test } from "@playwright/test";
import { CATALOG_E2E_DATA } from "./fixtures/catalog-data";

test("robots points crawlers to a sitemap index of public canonical URLs", async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const robots = await request.get("/robots.txt", { maxRedirects: 0 });
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toMatch(/^text\/plain\b/);
  const directives = (await robots.text()).split(/\r?\n/);
  expect(directives).toContain(`Sitemap: ${origin}/sitemap.xml`);
  expect(directives).toContain("Disallow: /me$");
  expect(directives).toContain("Disallow: /tim-kiem?");
  expect(directives).not.toContain("Disallow: /me");

  const sitemap = await request.get("/sitemap.xml", { maxRedirects: 0 });
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"]).toMatch(/^application\/xml\b/);
  const index = await sitemap.text();
  expect(index).toContain("<sitemapindex ");
  const files = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(files.length).toBeGreaterThan(1);

  const urls: string[] = [];
  for (const file of files) {
    const sitemapUrl = new URL(file);
    expect(sitemapUrl.origin).toBe(origin);
    expect(sitemapUrl.pathname).toBe("/sitemap.xml");
    const response = await request.get(file, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/^application\/xml\b/);
    const xml = await response.text();
    expect(xml).toContain("<urlset ");
    const entries = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    expect(entries.length).toBeLessThanOrEqual(50_000);
    urls.push(...entries);
  }

  const { vietnameseNovel, genrePage, novelLifecycle } = CATALOG_E2E_DATA;
  expect(urls).toContain(`${origin}/truyen/${vietnameseNovel.slug}`);
  expect(urls).toContain(`${origin}/truyen/${vietnameseNovel.slug}/chuong-1`);
  expect(urls).toContain(`${origin}/the-loai/${genrePage.slug}`);
  for (const slug of [novelLifecycle.goneSlug, novelLifecycle.matureSlug, novelLifecycle.oldRedirectSlug]) {
    expect(urls.some((url) => new URL(url).pathname.split("/")[2] === slug)).toBe(false);
  }

  // Trang chương nằm trong sitemap thì không được mang noindex.
  const chapter = await request.get(`/truyen/${vietnameseNovel.slug}/chuong-1`);
  expect(chapter.status()).toBe(200);
  expect(await chapter.text()).not.toMatch(/<meta name="robots" content="[^"]*noindex/);
});
