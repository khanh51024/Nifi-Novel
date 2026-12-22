import "server-only";

import { connection, type NextRequest } from "next/server";
import { requireActor, type Actor, type ActorRequirements } from "@/server/auth/get-actor";
import { writeServerLog } from "@/server/log/logger";
import { getPublicFeatureFlags } from "@/server/services/feature-flags";
import { maintenanceProblemResponse, problemResponse, toApiProblem } from "./errors";
import { assertSameOrigin, isWriteMethod } from "./origin";

type ApiOptions = { auth?: true | ActorRequirements };

type ApiContext<Route> = {
  requestId: string;
  actor: Actor | null;
  route: Route;
};

// Keep only static route groups. Dynamic path segments and queries can contain private data.
const loggedRoute = /^\/api\/v1\/(admin\/alerts|auth\/sign-in|admin|announcements|auth|chapters|comments|config|content-status|genres|glossaries|health|me|mod|moderation|novels|rankings|reports|stickers|studio|takedown-requests|terms|translation-feedback|translations)(?:\/|$)/;
const loggedCodes = new Set(["UNAUTHENTICATED", "FORBIDDEN", "MFA_REQUIRED", "RATE_LIMITED", "QUOTA_EXCEEDED",
  "AI_UNAVAILABLE", "MAINTENANCE", "INTERNAL"]);

async function logApiFailure(
  request: NextRequest, response: Response, requestId: string, actor: Actor | null, code?: string,
) {
  const { status } = response;
  if (status !== 401 && status !== 403 && status !== 429 && status < 500) return;

  if (code === undefined && response.headers.get("Content-Type") === "application/problem+json") {
    const body: unknown = await response.clone().json().catch(() => null);
    if (body !== null && typeof body === "object" && "code" in body &&
      typeof body.code === "string" && loggedCodes.has(body.code)) {
      code = body.code;
    }
  }
  const group = loggedRoute.exec(request.nextUrl.pathname)?.[1];
  writeServerLog({
    level: status >= 500 ? "error" : "warn",
    event: "api_error",
    code: code ?? `HTTP_${status}`,
    route: group ? `/api/v1/${group}` : "/api/v1",
    status,
    requestId,
    userId: actor?.userId ?? null,
  });
}

export function withApi<Route = unknown>(
  handler: (request: NextRequest, context: ApiContext<Route>) => Response | Promise<Response>,
  options: ApiOptions = {},
) {
  return async (request: NextRequest, route: Route): Promise<Response> => {
    // Request IDs must be generated at request time with Cache Components enabled.
    await connection();
    const requestId = crypto.randomUUID();
    const isWrite = isWriteMethod(request.method);
    let actor: Actor | null = null;

    try {
      if (isWrite) {
        assertSameOrigin(request);
        const { pathname } = request.nextUrl;
        if (/^\/api\/v1(?:\/|$)/.test(pathname) && !/^\/api\/v1\/(?:admin|auth)(?:\/|$)/.test(pathname)
          && (await getPublicFeatureFlags()).maintenance) {
          const response = maintenanceProblemResponse(requestId);
          await logApiFailure(request, response, requestId, actor, "MAINTENANCE");
          return response;
        }
      }
      actor = options.auth ? await requireActor(options.auth === true ? {} : options.auth) : null;
      const response = await handler(request, { requestId, actor, route });
      const headers = new Headers(response.headers);
      headers.set("X-Request-Id", requestId);
      if (isWrite || options.auth || headers.has("Set-Cookie")) {
        headers.set("Cache-Control", "private, no-store");
      }
      await logApiFailure(request, response, requestId, actor);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (error) {
      const problem = toApiProblem(error);
      const response = problemResponse(problem, requestId);
      await logApiFailure(request, response, requestId, actor, problem.kind);
      return response;
    }
  };
}
