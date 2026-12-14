import "server-only";

import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { isAllowedModel } from "../config";
import { AiError } from "../types";
import { createSdkAdapter } from "./sdk";

export function createOpenRouterAdapter(apiKey: string) {
  const openRouter = createOpenRouter({ apiKey });
  return createSdkAdapter("openrouter", (model) => {
    if (!isAllowedModel("openrouter", model)) throw new AiError("config", "openrouter");
    return { model: openRouter.chat(model) };
  });
}
