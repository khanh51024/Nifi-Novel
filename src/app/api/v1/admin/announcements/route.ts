import { announcementInputSchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { createAnnouncement, listAdminAnnouncements } from "@/server/services/admin-users";
import { readJson } from "@/server/services/glossary";

export const GET = withAdminApi(async (_request, actor) =>
  Response.json(await listAdminAnnouncements(actor)));

export const POST = withAdminApi(async (request, actor) => {
  const input = announcementInputSchema.parse(await readJson(request));
  return Response.json(await createAnnouncement(actor, input), { status: 201 });
});
