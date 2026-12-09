import { paginationSchema } from "@/lib/schemas/common";
import { getHistory, withLibraryApi } from "@/server/services/library";

export const GET = withLibraryApi(async (request, actor) => {
  const query = paginationSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return Response.json(await getHistory(actor, query));
});
