import { uuidSchema } from "@/lib/schemas/common";
import { bookmarkPatchSchema } from "@/lib/schemas/library";
import { readAccountInput } from "@/server/services/account";
import { deleteBookmark, updateBookmarkNote, withLibraryApi } from "@/server/services/library";

type Context = RouteContext<"/api/v1/me/bookmarks/[id]">;

export const PATCH = withLibraryApi<Context>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const { note } = await readAccountInput(request, bookmarkPatchSchema);
  await updateBookmarkNote(actor, id, note);
  return new Response(null, { status: 204 });
});

export const DELETE = withLibraryApi<Context>(async (_request, actor, route) => {
  await deleteBookmark(actor, uuidSchema.parse((await route.params).id));
  return new Response(null, { status: 204 });
});
