import { userSettingsSchema } from "@/lib/schemas/library";
import { readAccountInput } from "@/server/services/account";
import { getSettings, updateSettings, withLibraryApi } from "@/server/services/library";

const settingsPatchSchema = userSettingsSchema.partial();

export const GET = withLibraryApi(async (_request, actor) => {
  return Response.json(await getSettings(actor));
});

export const PUT = withLibraryApi(async (request, actor) => {
  const input = await readAccountInput(request, settingsPatchSchema);
  const ageConfirmed = request.headers.get("x-age-confirmed") === "true";
  return Response.json(await updateSettings(actor, input, ageConfirmed));
});
