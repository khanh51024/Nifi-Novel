import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { bookmarkCreateSchema } from "@/lib/schemas/library";
import { readAccountInput } from "@/server/services/account";
import { createBookmark, getBookmarks, withLibraryApi } from "@/server/services/library";

const filterSchema = z.strictObject({ novelId: uuidSchema.optional() });

export const GET = withLibraryApi(async (request, actor) => {
  const filter = filterSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return Response.json(await getBookmarks(actor, filter));
});

export const POST = withLibraryApi(async (request, actor) => {
  const input = await readAccountInput(request, bookmarkCreateSchema);
  return Response.json(await createBookmark(actor, input), { status: 201 });
});
