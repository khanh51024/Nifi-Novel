import { novelSlugSchema } from "@/lib/contracts/catalog";
import type { ApiError } from "@/lib/contracts";
import { novelUpdateInputSchema } from "@/lib/schemas/studio";
import { ApiProblem } from "@/server/http/errors";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { schedulePublicationModeration } from "@/server/moderation/ai-moderate";
import { getNovel } from "@/server/services/catalog";
import { readJson } from "@/server/services/glossary";
import { deleteStudioNovel, updateStudioNovel, withStudioApi } from "@/server/services/studio-novels";

export const GET = withPublicCatalogApi<RouteContext<"/api/v1/novels/[slug]">>(async (_request, { route, requestId, includeMature }) => {
  const slug = novelSlugSchema.parse((await route.params).slug);
  const result = await getNovel(slug, { includeMature });
  switch (result.kind) {
    case "ok":
      return Response.json(result.novel);
    case "redirect":
      return new Response(null, {
        status: 301,
        headers: { Location: `/api/v1/novels/${encodeURIComponent(result.slug)}` },
      });
    case "gone": {
      const title = "Truyện không còn tồn tại.";
      const body = { type: "/errors/gone", title, status: 410, code: "FORBIDDEN", detail: title, requestId } satisfies ApiError;
      return Response.json(body, {
        status: body.status,
        headers: { "Content-Type": "application/problem+json", "Cache-Control": "private, no-store" },
      });
    }
    case "not_found":
      throw new ApiProblem("NOT_FOUND");
  }
}, { variesByMaturity: true });

type Route = RouteContext<"/api/v1/novels/[slug]">;

export const PATCH = withStudioApi<Route>(async (request, actor, route) => {
  const input = novelUpdateInputSchema.parse(await readJson(request));
  const result = await updateStudioNovel((await route.params).slug, input, actor);
  if (result.applied === "revision") schedulePublicationModeration(actor, { revisionId: result.revisionId });
  return Response.json(result);
});

export const DELETE = withStudioApi<Route>(async (_request, actor, route) => {
  await deleteStudioNovel((await route.params).slug, actor);
  return new Response(null, { status: 204 });
});
