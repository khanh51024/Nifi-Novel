import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { appOriginSchema } from "@/env";
import { ApiProblem } from "@/server/http/errors";

const siteverifyResult = z.object({ success: z.literal(true), hostname: z.string().optional() });

export async function verifyTurnstile(token: string, remoteIp?: string): Promise<boolean> {
  const origin = appOriginSchema.safeParse(process.env.APP_ORIGIN);
  const hostname = origin.success ? new URL(origin.data).hostname : undefined;
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    if (hostname === "localhost" || hostname === "127.0.0.1") return true;
    console.error("turnstile_not_configured");
    throw new ApiProblem("INTERNAL");
  }
  if (!token.trim()) return false;

  const body = new URLSearchParams({ secret, response: token, idempotency_key: randomUUID() });
  if (remoteIp) body.set("remoteip", remoteIp);
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return false;
    const result = siteverifyResult.safeParse(await response.json());
    return result.success && (!hostname || result.data.hostname?.toLowerCase() === hostname);
  } catch {
    return false;
  }
}
