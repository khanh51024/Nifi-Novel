import "server-only";

import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { NextRequest } from "next/server";
import { getCatalogViewer } from "@/server/db/public-client";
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

export async function enforcePublicRateLimit(request: NextRequest, bucket: "search" | "catalog" | "community") {
  await consume(bucket, getClientIp(request), bucket === "search" ? 60 : 30);
}

/**
 * Bảng thuật ngữ: người đã đăng nhập có hạn mức riêng theo tài khoản, để tác giả duyệt nhanh
 * nhiều thuật ngữ không bị chặn vì dùng chung IP. `userId` phải lấy từ phiên đã xác minh.
 */
export async function enforceGlossaryReadLimit(request: NextRequest, userId: string | undefined) {
  if (userId) await consume("glossary-user", userId, 90);
  else await enforcePublicRateLimit(request, "catalog");
}

async function consume(bucket: string, key: string, limit: number) {
  const { data, error } = await getServiceClient().rpc("check_public_rate_limit", {
    p_bucket: bucket,
    p_key_hash: createHash("sha256").update(key).digest("hex"),
    p_limit: limit,
    p_window: windowSeconds,
  });
  if (error) throw error;
  if (data === false) throw new ApiProblem("RATE_LIMITED", { retryAfter: windowSeconds * 2 });
  if (data !== true) throw new Error("Invalid public rate limit response");
}

export function withPublicCatalogApi<Route = unknown>(
  handler: (request: NextRequest, context: {
    route: Route;
    requestId: string;
    includeMature: boolean;
  }) => Response | Promise<Response>,
  { bucket = "catalog", variesByMaturity = false }: {
    bucket?: "search" | "catalog";
    variesByMaturity?: boolean;
  } = {},
) {
  return withApi<Route>(async (request, context) => {
    await enforcePublicRateLimit(request, bucket);
    const viewer = variesByMaturity ? await getCatalogViewer() : null;
    const response = await handler(request, { ...context, includeMature: viewer?.includeMature ?? false });
    if (!response.ok && response.status !== 301) return response;
    const headers = new Headers(response.headers);
    if (variesByMaturity) headers.append("Vary", "Cookie");
    headers.set("Cache-Control", viewer?.signedIn ? "private, no-store" : cacheControl);
    return new Response(response.body, { status: response.status, headers });
  });
}
