import { withApi } from "@/server/http/with-api";
import { getPublicFeatureFlags } from "@/server/services/feature-flags";

export const GET = withApi(async () =>
  Response.json(await getPublicFeatureFlags(), {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=15" },
  }),
);
