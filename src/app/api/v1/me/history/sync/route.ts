import { historySyncInputSchema } from "@/lib/schemas/library";
import { readAccountInput } from "@/server/services/account";
import { syncHistory, withLibraryApi } from "@/server/services/library";

export const POST = withLibraryApi(async (request, actor) => {
  const input = await readAccountInput(request, historySyncInputSchema);
  return Response.json({ synced: await syncHistory(actor, input) });
});
