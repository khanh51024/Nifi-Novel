import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { adminAuthorRequestSchema, adminUserSchema } from "@/lib/contracts/admin";
import type { PublicUser } from "@/lib/contracts/community";
import { announcementSchema } from "@/lib/contracts/notifications";
import {
  announcementInputSchema,
  type AdminUserQuery, type AnnouncementInput, type AuthorRequestDecisionInput,
  type AuthorRequestQuery, type FeaturedInput, type RoleChangeInput, type TrustLevelInput,
} from "@/lib/schemas/admin";
import type { Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { decodeGlossaryCursor, pageByCreation, parseDatabaseResult } from "./glossary";
import { ANNOUNCEMENTS_CACHE_TAG } from "./notifications";

export const announcementPatchSchema = z.strictObject(announcementInputSchema.shape).partial()
  .refine((patch) => Object.keys(patch).length > 0);

function adminRpc(actor: Actor, name: string, args: Record<string, unknown> = {}) {
  return rpc(name, { ...args, p_staff_session: actor.aal === "aal2" }, actor);
}

function pageArgs({ cursor, limit }: Pick<AdminUserQuery, "cursor" | "limit">) {
  const after = decodeGlossaryCursor(cursor);
  return { p_after_at: after?.createdAt ?? null, p_after_id: after?.id ?? null, p_limit: limit };
}

function withAvatarUrl<T extends PublicUser>(user: T): T {
  if (!user.avatarUrl) return user;
  const { publicUrl } = createPublicClient().storage.from("avatars").getPublicUrl(user.avatarUrl).data;
  return { ...user, avatarUrl: publicUrl };
}

export async function listAdminUsers(actor: Actor, query: AdminUserQuery) {
  const rows = parseDatabaseResult(z.array(adminUserSchema), await adminRpc(actor, "list_admin_users", {
    ...pageArgs(query), p_q: query.q ?? null, p_role: query.role ?? null,
  }));
  const { items, nextCursor } = pageByCreation(rows, query.limit);
  return { items: items.map(withAvatarUrl), nextCursor };
}

export async function setUserRole(actor: Actor, id: string, input: RoleChangeInput) {
  const row = await adminRpc(actor, "set_role", { p_user: id, p_role: input.role, p_grant: input.grant });
  return withAvatarUrl(parseDatabaseResult(adminUserSchema, row));
}

export async function setUserTrust(actor: Actor, id: string, input: TrustLevelInput) {
  const row = await adminRpc(actor, "set_trust_level", { p_user: id, p_trust_level: input.trustLevel });
  return withAvatarUrl(parseDatabaseResult(adminUserSchema, row));
}

export async function listAdminAuthorRequests(actor: Actor, query: AuthorRequestQuery) {
  const rows = parseDatabaseResult(z.array(adminAuthorRequestSchema), await adminRpc(actor, "list_admin_author_requests", {
    ...pageArgs(query), p_status: query.status,
  }));
  const { items, nextCursor } = pageByCreation(rows, query.limit);
  return { items: items.map((item) => ({ ...item, user: withAvatarUrl(item.user) })), nextCursor };
}

export async function decideAuthorRequest(actor: Actor, id: string, input: AuthorRequestDecisionInput) {
  await adminRpc(actor, "decide_author_request", { p_request: id, p_approve: input.approve, p_reason: input.reason });
}

export async function listAdminAnnouncements(actor: Actor) {
  return parseDatabaseResult(z.array(announcementSchema), await adminRpc(actor, "list_admin_announcements"));
}

export async function createAnnouncement(actor: Actor, input: AnnouncementInput) {
  const row = await adminRpc(actor, "create_announcement", {
    p_title: input.title, p_body: input.body, p_level: input.level, p_starts: input.startsAt, p_ends: input.endsAt,
  });
  revalidateTag(ANNOUNCEMENTS_CACHE_TAG, { expire: 0 });
  return parseDatabaseResult(announcementSchema, row);
}

export async function updateAnnouncement(actor: Actor, id: string, patch: z.infer<typeof announcementPatchSchema>) {
  const row = await adminRpc(actor, "update_announcement", { p_announcement: id, p_patch: patch });
  revalidateTag(ANNOUNCEMENTS_CACHE_TAG, { expire: 0 });
  return parseDatabaseResult(announcementSchema, row);
}

export async function setNovelFeatured(actor: Actor, id: string, input: FeaturedInput) {
  await adminRpc(actor, "set_featured", { p_novel: id, p_until: input.until });
  revalidateTag(CATALOG_CACHE_TAGS.rankings("featured"), { expire: 0 });
  revalidatePath("/");
}
