import "server-only";

import type { NextRequest } from "next/server";
import { ApiProblem, problemResponse } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import type { Actor } from "./get-actor";

export function withAdminApi<Route = unknown>(
  handler: (request: NextRequest, actor: Actor, route: Route) => Promise<Response>,
) {
  return withApi<Route>(async (request, { actor, route, requestId }) => {
    // withApi verifies the role before we decide whether to prompt for MFA.
    if (!actor) throw new ApiProblem("UNAUTHENTICATED");
    if (actor.aal !== "aal2") {
      const problem = problemResponse(new ApiProblem("MFA_REQUIRED"), requestId);
      return Response.json({ ...await problem.json(), code: "MFA_REQUIRED" }, {
        status: problem.status, headers: problem.headers,
      });
    }
    return handler(request, actor, route);
  }, { auth: { roles: ["admin"] } });
}
