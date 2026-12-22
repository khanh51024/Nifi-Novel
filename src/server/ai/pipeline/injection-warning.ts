import "server-only";

import { createHash } from "node:crypto";
import { writeServerLog } from "@/server/log/logger";

export function warnSuspectedInjection(feature: "translate" | "moderate", content: string | Uint8Array) {
  writeServerLog({
    level: "warn", event: "ai_injection_suspected", code: "AI_INJECTION_SUSPECTED",
    route: null, status: null, requestId: null, userId: null,
    diagnostics: { feature, contentHash: createHash("sha256").update(content).digest("hex") },
  });
}
