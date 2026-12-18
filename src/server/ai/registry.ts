import "server-only";

import { createGeminiAdapter } from "./adapters/gemini";
import { createMockAdapter, mockModes, type MockMode } from "./adapters/mock";
import { createOpenRouterAdapter } from "./adapters/openrouter";
import { isAllowedModel, type AiConfig } from "./config";
import type { AiFeature, AiProviderAdapter } from "./types";

const localHttpOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;
type ProviderEnv = Record<string, string | undefined>;
const maxModelsPerProvider = 3;
let warnedAboutMock = false;
let loggedGrok = false;

export function getMockMode(env: ProviderEnv = process.env): MockMode | undefined {
  const mode = mockModes.find((value) => value === env.AI_MOCK);
  if (!mode) return undefined;
  if (localHttpOrigin.test(env.APP_ORIGIN ?? "")) return mode;
  if (!warnedAboutMock) {
    warnedAboutMock = true;
    console.warn({ provider: "mock", status: "disabled", code: "AI_MOCK_NONLOCAL_ORIGIN" });
  }
}

// Capabilities are explicit. New app_config model IDs are text-only until reviewed here.
const geminiVisionModels = new Set([
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
]);

export type AiCandidate = { adapter: AiProviderAdapter; model: string; vision?: boolean };

export function selectCandidates(
  feature: AiFeature, config: AiConfig, env: ProviderEnv = process.env, requireVision = false,
): AiCandidate[] {
  const candidates: AiCandidate[] = [];
  for (const provider of new Set(config.providers[feature])) {
    if (provider === "grok") {
      if (!loggedGrok) {
        loggedGrok = true;
        console.info({ provider, status: "skipped", code: "AI_ADAPTER_UNAVAILABLE" });
      }
      continue;
    }
    const key = (provider === "gemini" ? env.GOOGLE_GENERATIVE_AI_API_KEY : env.OPENROUTER_API_KEY)?.trim();
    if (!key) continue;
    const models = [...new Set(config.models[provider][feature])]
      .filter((model) => isAllowedModel(provider, model))
      .map((model) => ({ model, vision: provider === "gemini" && geminiVisionModels.has(model) }))
      .filter(({ vision }) => !requireVision || vision)
      .slice(0, maxModelsPerProvider);
    if (!models.length) continue;
    const adapter = provider === "gemini" ? createGeminiAdapter(key) : createOpenRouterAdapter(key);
    for (const model of models) candidates.push({ adapter, ...model });
  }
  return candidates;
}

export function createMockCandidate(mode: MockMode): AiCandidate {
  return { adapter: createMockAdapter(mode), model: "mock", vision: true };
}
