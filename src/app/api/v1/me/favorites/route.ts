import { getFavorites, withLibraryApi } from "@/server/services/library";

export const GET = withLibraryApi(async (_request, actor) => {
  return Response.json(await getFavorites(actor));
});
