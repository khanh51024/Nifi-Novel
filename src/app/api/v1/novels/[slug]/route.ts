import { novelSlugSchema } from "@/lib/contracts/catalog";
import type { ApiError } from "@/lib/contracts";
import { ApiProblem } from "@/server/http/errors";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { getNovel } from "@/server/services/catalog";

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
