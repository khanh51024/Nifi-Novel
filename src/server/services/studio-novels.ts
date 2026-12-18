import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { novelSlugSchema, rankingTypeSchema } from "@/lib/contracts/catalog";
import {
  novelCreatedSchema, studioNovelDetailSchema, studioNovelSchema, studioStatsSchema, withdrawResultSchema,
  type NovelUpdateResult,
} from "@/lib/contracts/studio";
import { uuidSchema } from "@/lib/schemas/common";
import type {
  NovelDraftInput, NovelUpdateInput, StudioNovelListQuery, StudioStatsQuery, WithdrawInput,
} from "@/lib/schemas/studio";
import type { Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { ApiProblem, problemResponse } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { CoverTooLarge, signCoverPreviews, storeDraftCover } from "./covers";
import { decodeGlossaryCursor, pageByCreation, parseDatabaseResult } from "./glossary";

const novelReferenceSchema = novelCreatedSchema.extend({ isPublished: z.boolean(), pendingReview: z.boolean() });
const coverPathsSchema = z.object({
  coverPath: z.string().nullable(),
  coverPreviewPath: z.string().nullable(),
});
const studioNovelRowSchema = studioNovelSchema.omit({ coverUrl: true, coverPreviewUrl: true }).extend({
  ...coverPathsSchema.shape,
  createdAt: studioNovelSchema.shape.updatedAt,
});
const studioNovelDetailRowSchema = studioNovelDetailSchema.omit({ coverUrl: true, coverPreviewUrl: true })
  .extend(coverPathsSchema.shape);
const updateRowSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("direct") }),
  z.object({ mode: z.literal("revision"), revisionId: uuidSchema }),
]);
const submitFieldsSchema = z.array(z.enum(["description", "cover", "genres"])).min(1);
const hiddenInputSchema = z.strictObject({ hidden: z.boolean() });

export class StudioProblem extends Error {
  constructor(
    readonly kind: "oversized-cover" | "pending-review" | "incomplete-submission",
    readonly fields?: z.infer<typeof submitFieldsSchema>,
  ) {
    super(kind);
  }

  toResponse(requestId: string): Response {
    const pending = this.kind === "pending-review";
    const oversized = this.kind === "oversized-cover";
    const response = problemResponse(new ApiProblem(pending ? "CONFLICT" : "VALIDATION_FAILED"), requestId);
    const status = oversized ? 413 : response.status;
    const title = pending ? "Truyện có nội dung đang chờ duyệt."
      : oversized ? "Ảnh bìa vượt giới hạn 2 MB." : "Cần bổ sung thông tin trước khi gửi duyệt.";
    return Response.json({
      type: pending ? "/errors/pending-review" : oversized ? "/errors/cover-too-large" : "/errors/validation-failed",
      title, status, code: pending ? "PENDING_REVIEW" : "VALIDATION_FAILED", detail: title,
      requestId, ...(this.fields && { fields: this.fields }),
    }, { status, headers: response.headers });
  }
}

export function withStudioApi<Route = unknown>(
  handler: (request: NextRequest, actor: Actor, route: Route) => Promise<Response>,
) {
  return withApi<Route>(async (request, { actor, route, requestId }) => {
    if (!actor) throw new ApiProblem("UNAUTHENTICATED");
    try {
      return await handler(request, actor, route);
    } catch (error) {
      if (error instanceof StudioProblem) return error.toResponse(requestId);
      if (error instanceof CoverTooLarge) return new StudioProblem("oversized-cover").toResponse(requestId);
      throw error;
    }
  }, { auth: { roles: ["author", "admin"] } });
}

function novelData(input: NovelUpdateInput & { rightsConfirmed?: true }) {
  return {
    title: input.title, title_original: input.titleOriginal, alt_titles: input.altTitles,
    author_name: input.authorName, source_lang: input.sourceLang, origin_lang: input.originLang,
    description: input.description, genre_slugs: input.genres, is_mature: input.isMature,
    status: input.status, rights_confirmed: input.rightsConfirmed,
  };
}

export async function resolveStudioNovel(segment: string, actor: Actor) {
  const id = uuidSchema.safeParse(segment);
  const data = await rpc("resolve_studio_novel", id.success
    ? { p_novel: id.data, p_slug: null }
    : { p_novel: null, p_slug: novelSlugSchema.parse(segment) }, actor);
  return parseDatabaseResult(novelReferenceSchema, data);
}

export async function createStudioNovel(input: NovelDraftInput, actor: Actor) {
  const data = await rpc("create_novel", { p_data: novelData(input) }, actor);
  return parseDatabaseResult(novelCreatedSchema, data);
}

async function saveStudioNovelUpdate(id: string, data: Record<string, unknown>, actor: Actor): Promise<NovelUpdateResult> {
  const result = await rpc("update_novel", { p_novel: id, p_data: data }, actor).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "PT409"
        && "details" in error && error.details === "PENDING_REVIEW") {
      throw new StudioProblem("pending-review");
    }
    throw error;
  });
  const row = parseDatabaseResult(updateRowSchema, result);
  return row.mode === "revision"
    ? { applied: row.mode, revisionId: row.revisionId }
    : { applied: row.mode, revisionId: null };
}

function revalidateCatalog(novel: z.infer<typeof novelReferenceSchema>, changesMembership: boolean) {
  revalidateTag(CATALOG_CACHE_TAGS.novel(novel.id), { expire: 0 });
  revalidateTag(CATALOG_CACHE_TAGS.novelSlug(novel.slug), { expire: 0 });
  if (!changesMembership) return;

  revalidateTag(CATALOG_CACHE_TAGS.toc(novel.id), { expire: 0 });
  revalidateTag(CATALOG_CACHE_TAGS.genres, { expire: 0 });
  for (const type of rankingTypeSchema.options) {
    revalidateTag(CATALOG_CACHE_TAGS.rankings(type), { expire: 0 });
  }
  // These listings may have cached a page before the novel matched its filters.
  revalidatePath("/");
  revalidatePath("/tim-kiem");
  revalidatePath("/the-loai/[slug]", "page");
  revalidatePath("/xep-hang");
  revalidatePath("/api/v1/novels");
}

export async function updateStudioNovel(segment: string, input: NovelUpdateInput, actor: Actor) {
  const novel = await resolveStudioNovel(segment, actor);
  const result = await saveStudioNovelUpdate(novel.id, novelData(input), actor);
  const changesMembership = input.genres !== undefined || input.status !== undefined
    || (result.applied === "direct" && (input.isMature !== undefined || input.sourceLang !== undefined));
  if (novel.isPublished && (changesMembership || result.applied === "direct")) {
    revalidateCatalog(novel, changesMembership);
  }
  return result;
}

export async function submitStudioNovel(segment: string, actor: Actor) {
  const { id } = await resolveStudioNovel(segment, actor);
  const data = await rpc("submit_novel", { p_novel: id }, actor).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "PT400"
        && "details" in error && typeof error.details === "string") {
      let details: unknown;
      try {
        details = JSON.parse(error.details);
      } catch {
        throw error;
      }
      const fields = submitFieldsSchema.safeParse(details);
      if (fields.success) throw new StudioProblem("incomplete-submission", fields.data);
    }
    throw error;
  });
  return { queueId: parseDatabaseResult(uuidSchema, data) };
}

export async function setStudioNovelHidden(segment: string, input: unknown, actor: Actor) {
  const { hidden } = hiddenInputSchema.parse(input);
  const novel = await resolveStudioNovel(segment, actor);
  await rpc("set_novel_hidden", { p_novel: novel.id, p_hidden: hidden }, actor);
  if (novel.isPublished) revalidateCatalog(novel, true);
  return { hidden };
}

export async function deleteStudioNovel(segment: string, actor: Actor) {
  const novel = await resolveStudioNovel(segment, actor);
  await rpc("delete_novel", { p_novel: novel.id }, actor);
  revalidateCatalog(novel, novel.isPublished);
}

export async function uploadStudioCover(segment: string, request: Request, actor: Actor) {
  const { id, pendingReview } = await resolveStudioNovel(segment, actor);
  if (pendingReview) throw new StudioProblem("pending-review");
  const result = await storeDraftCover(id, request);
  await saveStudioNovelUpdate(id, { cover_path: result.coverPath }, actor);
  return result;
}

export async function withdrawStudioSubmission(input: WithdrawInput, actor: Actor) {
  const data = await rpc("withdraw_studio_submission", { p_target_type: input.targetType, p_target: input.targetId }, actor);
  return parseDatabaseResult(withdrawResultSchema, { withdrawn: data });
}

async function withCoverUrls<T extends z.infer<typeof coverPathsSchema>>(novels: T[]) {
  const previews = await signCoverPreviews(novels.flatMap(({ coverPreviewPath }) => coverPreviewPath ? [coverPreviewPath] : []));
  return novels.map(({ coverPath, coverPreviewPath, ...novel }) => ({
    ...novel,
    coverUrl: coverPath === null ? null : createPublicClient().storage.from("covers").getPublicUrl(coverPath).data.publicUrl,
    coverPreviewUrl: coverPreviewPath === null ? null : previews.get(coverPreviewPath) ?? null,
  }));
}

export async function listStudioNovels(query: StudioNovelListQuery, actor: Actor) {
  const after = decodeGlossaryCursor(query.cursor);
  const data = await rpc("list_studio_novels", {
    p_state: query.state ?? null,
    p_after_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null,
    p_limit: query.limit,
  }, actor);
  const { items, nextCursor } = pageByCreation(parseDatabaseResult(z.array(studioNovelRowSchema), data), query.limit);
  return {
    items: (await withCoverUrls(items)).map((novel) => studioNovelSchema.parse(novel)),
    nextCursor,
  };
}

export async function getStudioNovel(id: string, actor: Actor) {
  const data = await rpc("get_studio_novel", { p_novel: id }, actor);
  const novel = parseDatabaseResult(studioNovelDetailRowSchema, data);
  const [detail] = await withCoverUrls([novel]);
  return studioNovelDetailSchema.parse(detail);
}

export async function getStudioStats(id: string, query: StudioStatsQuery, actor: Actor) {
  const data = await rpc("get_studio_novel_stats", { p_novel: id, p_from: query.from, p_to: query.to }, actor);
  return parseDatabaseResult(studioStatsSchema, data);
}
