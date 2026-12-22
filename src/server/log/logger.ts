import "server-only";

import { createHash } from "node:crypto";
import type { AiErrorKind, AiProvider } from "@/server/ai/types";

type LogEntry = {
  level: "warn" | "error";
  route: string | null;
  status: number | null;
  requestId: string | null;
  userId: string | null;
} & (
  | { event: "api_error"; code: string; diagnostics?: never }
  | {
    event: "ai_provider_error";
    code: "AI_PROVIDER_ERROR";
    diagnostics: { provider: AiProvider; model: string; statusCode: number | null; kind: Exclude<AiErrorKind, "aborted"> };
  }
  | {
    event: "ai_injection_suspected";
    code: "AI_INJECTION_SUSPECTED";
    diagnostics: { feature: "translate" | "moderate"; contentHash: string };
  }
);

export function writeServerLog({ level, event, code, route, status, requestId, userId, diagnostics }: LogEntry) {
  const userIdHash = userId === null ? null : createHash("sha256").update(userId).digest("hex");
  console[level](JSON.stringify({ level, event, code, route, status, requestId, userIdHash, diagnostics }));
}
