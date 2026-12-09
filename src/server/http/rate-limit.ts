import "server-only";

import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { NextRequest } from "next/server";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "./errors";
import { withApi } from "./with-api";

const windowSeconds = 60;
const cacheControl = "public, s-maxage=60, stale-while-revalidate=300";

function getClientIp(request: NextRequest): string {
  // Vercel overwrites its forwarding header. A self-hosted ingress must sanitize X-Forwarded-For.
  const forwarded = request.headers.get(process.env.VERCEL === "1"
    ? "x-vercel-forwarded-for"
    : "x-forwarded-for");
  const ip = forwarded?.split(",").at(-1)?.trim() ?? "";
  if (isIPv4(ip)) return ip;
  if (isIPv6(ip) && !ip.includes("%")) {
    const normalized = new URL(`http://[${ip}]`).hostname.slice(1, -1);
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
    if (mapped) {
      const hi = parseInt(mapped[1], 16);
      const lo = parseInt(mapped[2], 16);
      return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
    }
    return normalized;
  }
  return "unknown";
}

export async function enforcePublicRateLimit(request: NextRequest, bucket: "search" | "catalog") {
  const { data, error } = await getServiceClient().rpc("check_public_rate_limit", {
    p_bucket: bucket,
    p_key_hash: createHash("sha256").update(getClientIp(request)).digest("hex"),
    p_limit: bucket === "search" ? 60 : 30,
    p_window: windowSeconds,
  });
  if (error) throw error;
  if (data === false) throw new ApiProblem("RATE_LIMITED", { retryAfter: windowSeconds * 2 });
  if (data !== true) throw new Error("Invalid public rate limit response");
}

export function withPublicCatalogApi<Route = unknown>(
  handler: Parameters<typeof withApi<Route>>[0],
  bucket: "search" | "catalog" = "catalog",
) {
  return withApi<Route>(async (request, context) => {
    await enforcePublicRateLimit(request, bucket);
    const response = await handler(request, context);
    if (!response.ok && response.status !== 301) return response;
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", cacheControl);
    return new Response(response.body, { status: response.status, headers });
  });
}
