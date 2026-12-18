import "server-only";

import { revalidateTag } from "next/cache";
import { z } from "zod";
import { chapterNumberSchema } from "@/lib/contracts/catalog";
import {
  CHAPTER_IMPORT_MAX_BYTES, chapterCreateResultSchema, chapterImportResultSchema, chapterSubmitResultSchema,
  chapterUpdateResultSchema, studioChapterDetailSchema, studioChapterPageSchema, studioChapterSchema,
} from "@/lib/contracts/studio";
import { uuidSchema } from "@/lib/schemas/common";
import type {
  ChapterCreateInput, ChapterOrderInput, ChapterSubmitInput, ChapterUpdateInput, StudioChapterListQuery,
} from "@/lib/schemas/studio";
import { splitChapters } from "@/lib/studio/split-chapters";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { ApiProblem, problemResponse } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { chapterFingerprint } from "@/server/moderation/simhash";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { parseDatabaseResult } from "./glossary";
import { resolveStudioNovel } from "./studio-novels";

const maxJsonBytes = 5 * 1024 * 1024;
const multipartOverhead = 16 * 1024;
const cursorSchema = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(chapterNumberSchema);
const mutationTargetSchema = z.object({ novelId: uuidSchema, isPublished: z.boolean() });

export function withStudioChapterApi<Route>(
  handler: (request: Request, actor: Actor, route: Route) => Promise<Response>,
  { write = false }: { write?: boolean } = {},
) {
  return withApi<Route>(async (request, { actor, route, requestId }) => {
    if (!actor) throw new ApiProblem("UNAUTHENTICATED");
    try {
      return await handler(request, actor, route);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "PT409"
          && "details" in error && error.details === "PENDING_REVIEW") {
        const response = problemResponse(new ApiProblem("CONFLICT"), requestId);
        const title = "Chương đang có nội dung chờ duyệt. Hãy rút lại trước khi sửa.";
        return Response.json({
          type: "/errors/pending-review", title, status: 409, code: "PENDING_REVIEW", detail: title, requestId,
        }, { status: 409, headers: response.headers });
      }
      throw error;
    }
  }, { auth: write ? { roles: ["author", "admin"] } : true });
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<Blob> {
  if (Number(request.headers.get("content-length")) > maxBytes || !request.body) {
    throw new ApiProblem("VALIDATION_FAILED");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return new Blob(chunks);
      size += value.byteLength;
      if (size > maxBytes) throw new ApiProblem("VALIDATION_FAILED");
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new ApiProblem("VALIDATION_FAILED");
  } finally {
    reader.releaseLock();
  }
}

export async function readStudioChapterJson(request: Request): Promise<unknown> {
  const body = await readBoundedBody(request, maxJsonBytes);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await body.arrayBuffer()));
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

export async function createStudioChapters(segment: string, input: ChapterCreateInput, actor: Actor) {
  const novel = await resolveStudioNovel(segment, actor);
  const ids = await rpc("create_chapters", {
    p_novel: novel.id,
    p_chapters: input.chapters.map((chapter) => ({ ...chapter, ...chapterFingerprint(chapter.content) })),
  }, actor);
  return parseDatabaseResult(chapterCreateResultSchema, { ids });
}

export async function importStudioChapters(segment: string, request: Request, actor: Actor) {
  const novel = await resolveStudioNovel(segment, actor);
  const contentType = request.headers.get("content-type");
  if (contentType?.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
    throw new ApiProblem("VALIDATION_FAILED");
  }
  await rpc("limit_studio_chapter_import", { p_novel: novel.id }, actor);
  const body = await readBoundedBody(request, CHAPTER_IMPORT_MAX_BYTES + multipartOverhead);
  let content: string;
  try {
    const form = await new Response(body, { headers: { "Content-Type": contentType } }).formData();
    const file = form.get("file");
    if ([...form.keys()].length !== 1 || !file || typeof file === "string"
        || !file.name.toLowerCase().endsWith(".txt") || file.size > CHAPTER_IMPORT_MAX_BYTES) {
      throw new ApiProblem("VALIDATION_FAILED");
    }
    content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
  return chapterImportResultSchema.parse(splitChapters(content));
}

export async function submitStudioChapters(segment: string, input: ChapterSubmitInput, actor: Actor) {
  const novel = await resolveStudioNovel(segment, actor);
  const submitted = await rpc("submit_chapters", { p_novel: novel.id, p_chapter_ids: input.chapterIds }, actor);
  return parseDatabaseResult(chapterSubmitResultSchema, { submitted });
}

function revalidateNovelChapters(novelId: string) {
  for (const tag of [CATALOG_CACHE_TAGS.novel(novelId), CATALOG_CACHE_TAGS.toc(novelId)]) {
    revalidateTag(tag, { expire: 0 });
  }
}

export async function reorderStudioChapters(segment: string, input: ChapterOrderInput, actor: Actor) {
  const novel = await resolveStudioNovel(segment, actor);
  await rpc("reorder_chapters", { p_novel: novel.id, p_order: input.order }, actor);
  if (novel.isPublished) revalidateNovelChapters(novel.id);
}

export async function getStudioChapter(id: string, actor: Actor) {
  const data = await rpc("get_studio_chapter", { p_chapter: id, p_staff_session: actor.aal === "aal2" }, actor);
  return parseDatabaseResult(studioChapterDetailSchema, data);
}

export async function updateStudioChapter(id: string, input: ChapterUpdateInput, actor: Actor) {
  const data = await rpc("update_chapter", {
    p_chapter: id,
    p_data: { ...input, ...(input.content === undefined ? {} : chapterFingerprint(input.content)) },
  }, actor);
  const target = parseDatabaseResult(mutationTargetSchema, data);
  const result = parseDatabaseResult(chapterUpdateResultSchema, data);
  if (target.isPublished) revalidateNovelChapters(target.novelId);
  return result;
}

export async function deleteStudioChapter(id: string, actor: Actor) {
  const data = await rpc("delete_studio_chapter", { p_chapter: id }, actor);
  const target = parseDatabaseResult(mutationTargetSchema, data);
  if (target.isPublished) revalidateNovelChapters(target.novelId);
}

export async function listStudioChapters(id: string, query: StudioChapterListQuery, actor: Actor) {
  const data = await rpc("list_studio_chapters", {
    p_novel: id,
    p_status: query.status ?? null,
    p_after: query.cursor === undefined ? null : cursorSchema.parse(query.cursor),
    p_limit: query.limit,
  }, actor);
  const rows = parseDatabaseResult(z.array(studioChapterSchema), data);
  const items = rows.slice(0, query.limit);
  const last = items.at(-1);
  return studioChapterPageSchema.parse({ items, nextCursor: last && rows.length > items.length ? String(last.number) : null });
}
