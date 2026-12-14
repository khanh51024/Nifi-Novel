import "server-only";

import { after } from "next/server";
import { getServiceClient } from "@/server/db/service-client";
import type { AiFeature, AiProvider, AiUsage } from "./types";

const dbFeature = { translate: "translate", moderate: "moderation", extract: "glossary_extract" } as const;

export type UsageEntry = {
  actor: string | null;
  feature: AiFeature;
  provider: AiProvider;
  model: string;
  usage?: AiUsage;
  latencyMs: number;
  ttftMs: number | null;
  status: "ok" | "error" | "blocked";
};

function int(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(0, Math.min(Math.round(value), 2_147_483_647)) : 0;
}

function hasLocalDatabase(): boolean {
  const url = URL.parse(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  return !!url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export function recordAiUsage(entry: UsageEntry): void {
  if (entry.provider === "mock" && !hasLocalDatabase()) return;
  async function persist() {
    try {
      const { error } = await getServiceClient().rpc("record_ai_usage", {
        p_actor: entry.actor,
        p_feature: dbFeature[entry.feature],
        p_provider: entry.provider,
        p_model: entry.model,
        p_input: int(entry.usage?.inputTokens),
        p_output: int(entry.usage?.outputTokens),
        p_cached: int(entry.usage?.cachedTokens),
        p_latency_ms: int(entry.latencyMs),
        p_ttft_ms: entry.ttftMs === null ? null : int(entry.ttftMs),
        p_status: entry.status,
      });
      if (error) throw error;
    } catch {
      console.warn({ provider: entry.provider, model: entry.model, status: entry.status,
        latencyMs: entry.latencyMs, code: "AI_USAGE_WRITE_FAILED" });
    }
  }

  try {
    after(persist);
  } catch {
    // Also usable from a worker or test without a Next request context.
    void persist();
  }
}
