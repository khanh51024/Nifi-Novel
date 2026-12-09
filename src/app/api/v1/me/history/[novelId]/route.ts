import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { deleteProgress, withLibraryApi } from "@/server/services/library";

const targetSchema = z.union([z.literal("all"), uuidSchema]);

export const DELETE = withLibraryApi<RouteContext<"/api/v1/me/history/[novelId]">>(
  async (_request, actor, route) => {
    const target = targetSchema.parse((await route.params).novelId);
    await deleteProgress(actor, target === "all" ? null : target);
    return new Response(null, { status: 204 });
  },
);
