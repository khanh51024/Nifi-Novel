import { novelSlugSchema } from "@/lib/contracts/catalog";
import { getActor } from "@/server/auth/get-actor";
import { enforceGlossaryReadLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { getNovelGlossary } from "@/server/services/glossary";

type Route = { params: Promise<{ slug: string }> };

export const GET = withApi<Route>(async (request, { route }) => {
  const actor = await getActor();
  await enforceGlossaryReadLimit(request, actor?.userId);
  const slug = novelSlugSchema.parse((await route.params).slug);
  return Response.json(await getNovelGlossary(slug, actor), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
