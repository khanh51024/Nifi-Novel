import { withAdminApi } from "@/server/auth/require-admin";
import { createSticker, listAdminStickers } from "@/server/services/admin-config";

export const GET = withAdminApi(async (_request, actor) => Response.json(await listAdminStickers(actor)));

export const POST = withAdminApi(async (request, actor) =>
  Response.json(await createSticker(actor, request), { status: 201 }));
