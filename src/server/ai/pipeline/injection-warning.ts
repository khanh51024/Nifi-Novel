import "server-only";

import { createHash } from "node:crypto";

export function warnSuspectedInjection(feature: "translate" | "moderate", content: string | Uint8Array) {
  console.warn({
    code: "AI_INJECTION_SUSPECTED",
    feature,
    contentHash: createHash("sha256").update(content).digest("hex"),
  });
}
