import { withApi } from "@/server/http/with-api";
import { recordView } from "@/server/services/library";

export const POST = withApi<RouteContext<"/api/v1/novels/[slug]/view">>(
  async (request, { route }) => {
    await recordView(request, (await route.params).slug);
    return new Response(null, { status: 204 });
  },
);
