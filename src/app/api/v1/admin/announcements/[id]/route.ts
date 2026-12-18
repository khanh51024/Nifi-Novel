import { uuidSchema } from "@/lib/schemas/common";
import { withAdminApi } from "@/server/auth/require-admin";
import { announcementPatchSchema, updateAnnouncement } from "@/server/services/admin-users";
import { readJson } from "@/server/services/glossary";

export const PATCH = withAdminApi<RouteContext<"/api/v1/admin/announcements/[id]">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = announcementPatchSchema.parse(await readJson(request));
  return Response.json(await updateAnnouncement(actor, id, input));
});
