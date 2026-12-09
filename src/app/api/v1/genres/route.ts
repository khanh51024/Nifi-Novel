import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { listGenres } from "@/server/services/catalog";

export const GET = withPublicCatalogApi(async () => Response.json(await listGenres()));
