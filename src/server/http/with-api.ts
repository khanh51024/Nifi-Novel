import "server-only";

import { connection, type NextRequest } from "next/server";
import { requireActor, type Actor, type ActorRequirements } from "@/server/auth/get-actor";
import { getPublicFeatureFlags } from "@/server/services/feature-flags";
import { maintenanceProblemResponse, problemResponse, toApiProblem } from "./errors";
import { assertSameOrigin, isWriteMethod } from "./origin";

type ApiOptions = { auth?: true | ActorRequirements };

type ApiContext<Route> = {
  requestId: string;
  actor: Actor | null;
  route: Route;
};

export function withApi<Route = unknown>(
  handler: (request: NextRequest, context: ApiContext<Route>) => Response | Promise<Response>,
  options: ApiOptions = {},
) {
  return async (request: NextRequest, route: Route): Promise<Response> => {
    // Request IDs must be generated at request time with Cache Components enabled.
    await connection();
    const requestId = crypto.randomUUID();
    const isWrite = isWriteMethod(request.method);

    try {
      if (isWrite) {
        assertSameOrigin(request);
        const { pathname } = request.nextUrl;
        if (/^\/api\/v1(?:\/|$)/.test(pathname) && !/^\/api\/v1\/(?:admin|auth)(?:\/|$)/.test(pathname)
          && (await getPublicFeatureFlags()).maintenance) {
          return maintenanceProblemResponse(requestId);
        }
      }
      const actor = options.auth ? await requireActor(options.auth === true ? {} : options.auth) : null;
      const response = await handler(request, { requestId, actor, route });
      const headers = new Headers(response.headers);
      headers.set("X-Request-Id", requestId);
      if (isWrite || options.auth || headers.has("Set-Cookie")) {
        headers.set("Cache-Control", "private, no-store");
      }
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (error) {
      const problem = toApiProblem(error);
      if (problem.kind === "INTERNAL") {
        console.error("API request failed", { requestId, code: "INTERNAL" });
      }
      return problemResponse(problem, requestId);
    }
  };
}
