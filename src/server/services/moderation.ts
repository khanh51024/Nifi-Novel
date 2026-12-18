import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { novelSlugSchema, rankingTypeSchema } from "@/lib/contracts/catalog";
import type { publicUserSchema } from "@/lib/contracts/community";
import {
  appealCreatedSchema, modReportSchema, modTargetPreviewSchema, modUserProfileSchema, queueItemSchema,
  type ModTargetPreview,
} from "@/lib/contracts/moderation";
import { uuidSchema } from "@/lib/schemas/common";
import type {
  AppealInput, BanInput, CommentVisibilityInput, ModReportQuery, MuteInput, QueueDecisionInput,
  QueueQuery, ReportDecisionInput, WarnInput,
} from "@/lib/schemas/moderation";
import { requireActor, type Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem, problemResponse } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { copyApprovedCover, signCoverPreviews } from "./covers";
import { parseDatabaseResult } from "./glossary";

function staffRpc(actor: Actor, name: string, args: Record<string, unknown>) {
  return rpc(name, { ...args, p_staff_session: actor.aal === "aal2" }, actor);
}

export function withModerationApi<Route = unknown>(
  handler: (request: NextRequest, actor: Actor, route: Route) => Promise<Response>,
) {
  return withApi<Route>(async (request, { route, requestId }) => {
    // Check the role first so a reader gets FORBIDDEN rather than an MFA prompt.
    const actor = await requireActor({ roles: ["moderator", "admin"] });
    if (actor.aal !== "aal2") {
      // The shared formatter exposes this as FORBIDDEN elsewhere. The mod API
      // distinguishes it so its caller can prompt for MFA.
      const problem = problemResponse(new ApiProblem("MFA_REQUIRED"), requestId);
      return Response.json({ ...await problem.json(), code: "MFA_REQUIRED" }, {
        status: problem.status, headers: problem.headers,
      });
    }
    const response = await handler(request, actor, route);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });
}

const cursorSchema = z.strictObject({
  scope: z.string(),
  id: uuidSchema,
  createdAt: z.iso.datetime({ offset: true }),
});
const queueCursorSchema = cursorSchema.extend({ priority: queueItemSchema.shape.priority });

function decodeCursor<T extends z.infer<typeof cursorSchema>>(
  schema: z.ZodType<T>, cursor: string | undefined, scope: string,
) {
  if (cursor === undefined) return null;
  try {
    if (cursor.length > 350) throw new Error();
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw new Error();
    const value = schema.parse(JSON.parse(bytes.toString("utf8")));
    if (value.scope !== scope) throw new Error();
    return value;
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

function page<T extends { id: string; createdAt: string; priority?: number }>(rows: T[], limit: number, scope: string) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor = last && rows.length > limit ? Buffer.from(JSON.stringify({
    scope, id: last.id, createdAt: last.createdAt, priority: last.priority,
  })).toString("base64url") : null;
  return { items, nextCursor };
}

function withAvatarUrl<T extends z.infer<typeof publicUserSchema>>(user: T): T;
function withAvatarUrl(user: z.infer<typeof publicUserSchema> | null): z.infer<typeof publicUserSchema> | null;
function withAvatarUrl(user: z.infer<typeof publicUserSchema> | null) {
  if (!user?.avatarUrl) return user;
  const { publicUrl } = createPublicClient().storage.from("avatars").getPublicUrl(user.avatarUrl).data;
  return { ...user, avatarUrl: publicUrl };
}

function withPreviewUrls(target: ModTargetPreview): ModTargetPreview {
  const { sticker } = target;
  return {
    ...target,
    author: withAvatarUrl(target.author),
    sticker: sticker ? {
      ...sticker, url: createPublicClient().storage.from("stickers").getPublicUrl(sticker.url).data.publicUrl,
    } : null,
  };
}

const coverPathField = { coverPath: z.string().nullish() };
const revisionSnapshotRowSchema = z.object({
  title: z.string().nullable(), description: z.string().nullable(), content: z.string().nullable(),
  ...coverPathField,
});
const revisionWithPathsSchema = z.object({
  before: revisionSnapshotRowSchema,
  after: revisionSnapshotRowSchema,
});
const queueRowSchema = queueItemSchema.extend({
  target: modTargetPreviewSchema.extend({ ...coverPathField, revision: revisionWithPathsSchema.nullish() }),
});

async function queueCoverPreviews(paths: string[]) {
  const sign = (keys: string[], bucket: string) => signCoverPreviews(keys, bucket).catch(() => {
    console.warn("Moderation cover previews unavailable", { bucket });
    return new Map<string, string>();
  });
  const draft = await sign(paths, "covers-draft");
  const published = await sign(paths.filter((path) => !draft.has(path)), "covers");
  return new Map([...draft, ...published]);
}

export async function listModQueue(actor: Actor, query: QueueQuery) {
  const { type, source, status, cursor, limit } = query;
  const scope = `queue/${type ?? ""}/${source ?? ""}/${status}`;
  const after = decodeCursor(queueCursorSchema, cursor, scope);
  const rows = parseDatabaseResult(z.array(queueRowSchema), await staffRpc(actor, "list_mod_queue", {
    p_type: type ?? null, p_source: source ?? null, p_status: status, p_after_priority: after?.priority ?? null,
    p_after_at: after?.createdAt ?? null, p_after_id: after?.id ?? null, p_limit: limit,
  }));
  const result = page(rows, limit, scope);
  const covers = await queueCoverPreviews(result.items.flatMap(({ target }) =>
    [target.coverPath, target.revision?.before.coverPath, target.revision?.after.coverPath]
      .filter((path): path is string => typeof path === "string")));
  const url = (path: string | null | undefined) => path ? covers.get(path) ?? null : null;
  return { ...result, items: result.items.map(({ target, ...item }) => {
    const { coverPath, revision, ...preview } = target;
    const withCover = ({ coverPath, ...snapshot }: z.infer<typeof revisionSnapshotRowSchema>) => ({
      ...snapshot, coverPreviewUrl: url(coverPath),
    });
    return { ...item, target: withPreviewUrls(parseDatabaseResult(modTargetPreviewSchema, {
      ...preview, coverPreviewUrl: url(coverPath) ?? preview.coverPreviewUrl,
      revision: revision ? { before: withCover(revision.before), after: withCover(revision.after) } : null,
    })) };
  }) };
}

export async function listModReports(actor: Actor, query: ModReportQuery) {
  const { targetType, status, cursor, limit } = query;
  const scope = `reports/${targetType ?? ""}/${status ?? ""}`;
  const after = decodeCursor(cursorSchema, cursor, scope);
  const rows = parseDatabaseResult(z.array(modReportSchema), await staffRpc(actor, "list_mod_reports", {
    p_type: targetType ?? null, p_status: status ?? null, p_after_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null, p_limit: limit,
  }));
  const result = page(rows, limit, scope);
  return {
    ...result, items: result.items.map((item) => ({
      ...item, target: withPreviewUrls(item.target), reporter: withAvatarUrl(item.reporter),
      handledBy: withAvatarUrl(item.handledBy),
    })),
  };
}

export async function getModUser(actor: Actor, id: string) {
  const profile = parseDatabaseResult(modUserProfileSchema, await staffRpc(actor, "get_mod_user", { p_user: id }));
  return {
    ...profile, user: withAvatarUrl(profile.user),
    history: profile.history.map((entry) => ({ ...entry, actor: withAvatarUrl(entry.actor) })),
  };
}

export async function decideModQueue(actor: Actor, id: string, input: QueueDecisionInput) {
  try {
    return await staffRpc(actor, "decide_moderation", {
      p_queue: id, p_approve: input.approve, p_reason: input.reason, p_content_hash: input.contentHash,
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "PT409") {
      const detail = "message" in error && error.message === "Cần duyệt truyện trước khi duyệt chương"
        ? error.message : "Nội dung hoặc quyết định đã thay đổi. Hãy tải lại hàng chờ.";
      throw new ApiProblem("CONFLICT", { detail });
    }
    throw error;
  }
}

const publicationEffectsSchema = z.object({
  novelId: uuidSchema, slug: novelSlugSchema, chapterId: uuidSchema.nullable(), coverPath: z.string().nullable(),
});

export async function publishModerationApproval(queueId: string, data: unknown) {
  if (data == null) return;
  const approval = publicationEffectsSchema.safeParse(data);
  if (!approval.success) {
    console.error("Invalid moderation publication data", { queueId });
    return;
  }
  const { novelId, slug, chapterId, coverPath } = approval.data;
  if (coverPath) {
    try {
      await copyApprovedCover(novelId, coverPath);
      const { error } = await getServiceClient().rpc("finish_moderation_cover", {
        p_queue: queueId, p_novel: novelId, p_path: coverPath,
      });
      if (error) throw error;
    } catch {
      console.error("Approved cover could not be published", { queueId, novelId });
    }
  }

  const tags = [CATALOG_CACHE_TAGS.novel(novelId), CATALOG_CACHE_TAGS.novelSlug(slug), CATALOG_CACHE_TAGS.toc(novelId)];
  if (chapterId) tags.push(CATALOG_CACHE_TAGS.chapter(chapterId));
  tags.push(CATALOG_CACHE_TAGS.genres, ...rankingTypeSchema.options.map(CATALOG_CACHE_TAGS.rankings));
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  // Listing pages that did not previously contain the approved item have no item tag.
  revalidatePath("/");
  revalidatePath("/tim-kiem");
  revalidatePath("/the-loai/[slug]", "page");
  revalidatePath("/xep-hang");
  revalidatePath("/api/v1/novels");
}

export async function decideModReport(actor: Actor, id: string, input: ReportDecisionInput) {
  await staffRpc(actor, "decide_mod_report", { p_report: id, p_action: input.action, p_note: input.note });
}

export async function setModCommentVisibility(actor: Actor, id: string, input: CommentVisibilityInput) {
  await staffRpc(actor, "set_comment_visibility", { p_comment: id, p_visible: input.visible, p_reason: input.reason });
}

export async function warnModUser(actor: Actor, id: string, input: WarnInput) {
  await staffRpc(actor, "warn_user", { p_user: id, p_message: input.message });
}

export async function muteModUser(actor: Actor, id: string, input: MuteInput) {
  await staffRpc(actor, "mute_user", { p_user: id, p_until: input.until, p_reason: input.reason });
}

export async function banModUser(actor: Actor, id: string, input: BanInput) {
  await staffRpc(actor, "ban_user", { p_user: id, p_until: input.until, p_reason: input.reason });
}

export async function unbanModUser(actor: Actor, id: string) {
  await staffRpc(actor, "unban_user", { p_user: id });
}

export async function appealModeration(actor: Actor, id: string, input: AppealInput) {
  const queueId = await rpc("appeal", { p_queue: id, p_message: input.message }, actor);
  return parseDatabaseResult(appealCreatedSchema, { queueId });
}
