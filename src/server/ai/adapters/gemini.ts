import "server-only";

import { createGoogle, googleModelCapabilities } from "@ai-sdk/google";
import { createSdkAdapter } from "./sdk";

export function createGeminiAdapter(apiKey: string) {
  const google = createGoogle({ apiKey });
  return createSdkAdapter("gemini", (model) => {
    const reasoning = googleModelCapabilities(model)?.endpoints.generateContent?.capabilities.reasoning;
    if (!reasoning || reasoning.support === false) return { model: google(model) };
    // The Google SDK maps "none" to zero/minimum budget or the lowest thinking level in its model catalog.
    return {
      model: google(model),
      reasoning: "none",
      providerOptions: { google: { thinkingConfig: { includeThoughts: false } } },
    };
  });
}
