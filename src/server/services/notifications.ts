import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";
import {
  announcementSchema, markReadResultSchema, notificationSchema, unreadCountSchema,
  type MarkReadResult, type Notification, type NotificationPage, type UnreadCount,
} from "@/lib/contracts/notifications";
import type { MarkReadInput, NotificationListQuery } from "@/lib/schemas/notifications";
import type { Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { ApiProblem } from "@/server/http/errors";

const cursorSchema = z.strictObject({
  createdAt: z.iso.datetime({ offset: true }),
  id: z.int().positive(),
});

function decodeCursor(cursor?: string) {
  if (cursor === undefined) return null;
  try {
    if (cursor.length > 160) throw new Error();
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw new Error();
    return cursorSchema.parse(JSON.parse(bytes.toString("utf8")));
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

// The RPC returns the storage path; clients receive the public URL, as comments do.
function withAvatarUrl(notification: Notification): Notification {
  const { actor } = notification;
  if (!actor?.avatarUrl) return notification;
  const url = createPublicClient().storage.from("avatars").getPublicUrl(actor.avatarUrl).data.publicUrl;
  return { ...notification, actor: { ...actor, avatarUrl: url } };
}

export async function listNotifications(actor: Actor, query: NotificationListQuery): Promise<NotificationPage> {
  const { type, unreadOnly, cursor, limit } = query;
  const after = decodeCursor(cursor);
  const rows = z.array(z.unknown()).parse(await rpc("list_notifications", {
    p_type: type ?? null,
    p_unread_only: unreadOnly ?? false,
    p_after_created_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null,
    p_limit: limit,
  }, actor));

  const items: Notification[] = [];
  for (const row of rows.slice(0, limit)) {
    const parsed = notificationSchema.safeParse(row);
    if (parsed.success) items.push(withAvatarUrl(parsed.data));
    else console.warn("Invalid notification row skipped");
  }

  // Advance past the last database row even if its notification payload failed validation.
  const nextCursor = rows.length > limit
    ? Buffer.from(JSON.stringify(cursorSchema.strip().parse(rows[limit - 1]))).toString("base64url")
    : null;
  return { items, nextCursor };
}

export async function countUnreadNotifications(actor: Actor): Promise<UnreadCount> {
  return unreadCountSchema.parse({ count: await rpc("count_unread_notifications", {}, actor) });
}

export async function markNotificationsRead(actor: Actor, input: MarkReadInput): Promise<MarkReadResult> {
  const updated = await rpc("mark_notifications_read_checked", { p_ids: "all" in input ? null : input.ids }, actor);
  return markReadResultSchema.parse({ updated });
}

export const ANNOUNCEMENTS_CACHE_TAG = "announcements";

async function readAnnouncements() {
  "use cache";
  cacheLife("minutes");
  cacheTag(ANNOUNCEMENTS_CACHE_TAG);

  const { data, error } = await createPublicClient().from("announcements")
    .select("id,title,body,level,startsAt:starts_at,endsAt:ends_at")
    .order("starts_at", { ascending: false }).order("id", { ascending: false });
  if (error) throw error;
  return z.array(announcementSchema).parse(data);
}

export async function listAnnouncements() {
  const announcements = await readAnnouncements();
  const now = Date.now();
  return announcements.filter(({ startsAt, endsAt }) =>
    Date.parse(startsAt) <= now && (endsAt === null || Date.parse(endsAt) > now));
}
