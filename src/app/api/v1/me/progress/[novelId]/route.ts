import { uuidSchema } from "@/lib/schemas/common";
import { progressInputSchema } from "@/lib/schemas/library";
import { ApiProblem } from "@/server/http/errors";
import { readAccountInput } from "@/server/services/account";
import { saveProgress, withLibraryApi } from "@/server/services/library";

export const POST = withLibraryApi<RouteContext<"/api/v1/me/progress/[novelId]">>(
  async (request, actor, route) => {
    const novelId = uuidSchema.parse((await route.params).novelId);
    const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json" && contentType !== "text/plain") {
      throw new ApiProblem("VALIDATION_FAILED");
    }
    // Request.json reads the bytes regardless of the media type used by sendBeacon.
    await saveProgress(actor, novelId, await readAccountInput(request, progressInputSchema));
    return new Response(null, { status: 204 });
  },
);
