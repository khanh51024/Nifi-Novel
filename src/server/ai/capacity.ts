import "server-only";

import { z } from "zod";
import { getServiceClient } from "@/server/db/service-client";
import type { AiProvider } from "./types";

const reservation = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), minuteRemaining: z.number().min(0).max(1).optional() }),
  z.object({ ok: z.literal(false), reason: z.enum(["rpm", "tpm", "rpd"]) }),
]);
export type CapacityReservation = z.infer<typeof reservation>;

export async function reserveCapacity(provider: AiProvider, tokens: number, signal: AbortSignal): Promise<CapacityReservation> {
  const { data, error } = await getServiceClient().rpc("ai_reserve_capacity", {
    p_provider: provider,
    p_tokens: tokens,
  }).abortSignal(signal);
  if (error) throw new Error("AI_CAPACITY_RESERVE_FAILED");
  return reservation.parse(data);
}

const pacificDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", dateStyle: "short" });

export function nextPacificMidnight(now: number): number {
  const today = pacificDay.format(now);
  let low = now;
  // A Pacific calendar day may last 25 hours when daylight saving time ends.
  let high = now + 26 * 60 * 60_000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (pacificDay.format(mid) === today) low = mid;
    else high = mid;
  }
  return high;
}
