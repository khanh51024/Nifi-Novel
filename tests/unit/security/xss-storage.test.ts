import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as createComment } from "@/app/api/v1/comments/route";
import { POST as proposeTerm } from "@/app/api/v1/glossaries/[id]/terms/route";
import { GET as getAccount } from "@/app/api/v1/me/route";
import { POST as createChapters } from "@/app/api/v1/novels/[slug]/chapters/route";
import { POST as createNovel } from "@/app/api/v1/novels/route";
import { POST as submitTakedown } from "@/app/api/v1/takedown-requests/route";
import { POST as createFeedback } from "@/app/api/v1/translations/[id]/feedback/route";
import { NovelJsonLd } from "@/features/novel/novel-json-ld";
import { novelDetailFixtures } from "@/lib/contracts/fixtures/catalog";
import { commentFixtures } from "@/lib/contracts/fixtures/community";
import { takedownUrlSchema } from "@/lib/schemas/takedown";
import { markupSamples, normalizedText, plainText, textWithControls } from "../../fixtures/security/untrusted-text";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("@/server/services/feature-flags", () => ({ getPublicFeatureFlags: async () => ({ maintenance: false }) }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({
  auth: { getClaims: async () => ({ data: { claims: { sub: actor } } }) }, from,
}) }));

const origin = "https://novel.example.test";
const id = "40000000-0000-4000-8000-000000000001";
const actor = "40000000-0000-4000-8000-000000000002";
const slug = "truyen-mau";
const route = { params: Promise.resolve({ id, slug }) };

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", origin);
  rpc.mockReset();
  from.mockReset().mockImplementation((table: string) => ({ select: () => ({ eq: () => {
    if (table === "user_roles") return Promise.resolve({ data: [{ role: "author" }] });
    return { single: async () => ({ data: table === "profiles"
      ? { id: actor, username: "reader", display_name: plainText, bio: textWithControls,
        avatar_path: null, public_favorites: false, created_at: "2026-12-08T00:00:00Z" }
      : { reader: {}, voice: {}, notify: {}, show_mature: false, updated_at: "2026-12-08T00:00:00Z" } }) };
  } }) }));
});
afterEach(() => vi.unstubAllEnvs());

function post(path: string, body: object) {
  return new NextRequest(`${origin}/api/v1${path}`, {
    method: "POST", body: JSON.stringify(body),
    headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": id },
  });
}

it("passes novel title and description as literal strings to storage", async () => {
  rpc.mockResolvedValueOnce({ data: { id, slug } });
  const response = await createNovel(post("/novels", {
    title: plainText, description: textWithControls, sourceLang: "en", originLang: null,
    titleOriginal: null, altTitles: [], authorName: null, genres: ["fantasy"],
    isMature: false, status: "ongoing", rightsConfirmed: true,
  }), {});
  expect(response.status).toBe(201);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("create_novel", expect.objectContaining({
    p_actor: actor, p_data: expect.objectContaining({ title: plainText, description: normalizedText }),
  }));
});

it("preserves markup in chapter content while removing supported control characters", async () => {
  rpc.mockResolvedValueOnce({ data: { id, slug, isPublished: false, pendingReview: false } })
    .mockResolvedValueOnce({ data: [id] });
  const response = await createChapters(post(`/novels/${slug}/chapters`, {
    chapters: [{ title: null, label: null, volume: null, content: textWithControls }],
  }), route);
  expect(response.status).toBe(201);
  expect(rpc).toHaveBeenLastCalledWith("create_chapters", expect.objectContaining({
    p_novel: id, p_chapters: [expect.objectContaining({ content: normalizedText })],
  }));
});

it("preserves markup as text across a comment write and its JSON response", async () => {
  const comment = commentFixtures[0];
  rpc.mockResolvedValueOnce({ data: { ...comment, author: null, body: normalizedText, needsModeration: false } });
  const response = await createComment(post("/comments", {
    novelId: comment.novelId, chapterId: null, parentId: null, body: textWithControls,
    gif: null, stickerId: null, isSpoiler: false,
  }), {});
  expect(response.status).toBe(201);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(await response.json()).toMatchObject({ body: normalizedText });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("create_comment", expect.objectContaining({ p_body: normalizedText }));
});

it("passes term text and feedback as literal strings to their RPCs", async () => {
  rpc.mockResolvedValueOnce({ data: { id, glossaryId: id, status: "proposed" } }).mockResolvedValueOnce({ data: id });
  const [sourceTerm, targetTerm] = markupSamples;
  expect((await proposeTerm(post(`/glossaries/${id}/terms`, { sourceTerm, targetTerm, note: plainText }), route)).status).toBe(201);
  expect((await createFeedback(post(`/translations/${id}/feedback`, { paragraphIndex: 0, message: textWithControls }), route)).status).toBe(201);
  expect(rpc).toHaveBeenNthCalledWith(1, "propose_term", expect.objectContaining({
    p_source: sourceTerm, p_target: targetTerm, p_note: plainText,
  }));
  expect(rpc).toHaveBeenNthCalledWith(2, "create_translation_feedback", expect.objectContaining({ p_message: textWithControls }));
});

it("returns stored profile display text and bio as JSON data", async () => {
  const response = await getAccount(new NextRequest(`${origin}/api/v1/me`), {});
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(await response.json()).toMatchObject({ profile: { displayName: plainText, bio: textWithControls } });
});

it.each(["javascript:void(0)", "data:text/plain,fixture"])("rejects a takedown URL with protocol %s before storage", async (url) => {
  expect(takedownUrlSchema.safeParse(url).success).toBe(false);
  const response = await submitTakedown(post("/takedown-requests", {
    url, name: "Người gửi", email: "fixture@example.test", description: "Nội dung gửi yêu cầu bản quyền.",
    novelId: null, truthConfirmed: true, turnstileToken: "",
  }), {});
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  expect(rpc).not.toHaveBeenCalled();
});

it.each(["http://novel.example.test/truyen/demo", "https://novel.example.test/truyen/demo"])(
  "accepts the HTTP(S) URL %s in the input schema", (url) => {
    expect(takedownUrlSchema.parse(url)).toBe(url);
  },
);

it("escapes every less-than sign in the rendered JSON-LD and preserves the parsed text", () => {
  const description = `</script>${textWithControls}`;
  const html = renderToStaticMarkup(NovelJsonLd({
    canonicalUrl: `${origin}/truyen/${slug}`, novel: { ...novelDetailFixtures[0], title: plainText, description },
  }));
  const [, json] = /^<script type="application\/ld\+json">([^<]*)<\/script>$/.exec(html)!;
  expect(json).toContain("\\u003c/script>");
  expect(JSON.parse(json)).toMatchObject({ name: plainText, description });
});

it("keeps raw HTML assignments limited to the two init scripts and escaped JSON-LD", () => {
  const files = import.meta.glob<string>([
    "../../../src/**/*.{ts,tsx,js,jsx,mts,mjs}", "../../../scripts/**/*.{ts,tsx,js,jsx,mts,mjs}",
    "../../../public/**/*.{js,mjs}", "../../../*.{ts,js,mts,mjs}",
  ], { query: "?raw", import: "default", eager: true });
  const uses = Object.entries(files).flatMap(([file, source]) =>
    [...source.matchAll(/\bdangerouslySetInnerHTML\s*["']?\s*(?:=|:)/g)].map(() => file.slice("../../../".length)),
  );
  expect(uses.sort()).toEqual([
    "src/app/layout.tsx", "src/features/novel/novel-json-ld.tsx", "src/features/reader/reader-inline-script.tsx",
  ]);
});
