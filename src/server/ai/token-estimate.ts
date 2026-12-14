import "server-only";

import { defaultAiConfig, getAiConfig } from "./config";
import { getMockMode } from "./registry";
import type { AiLanguage } from "./types";

export function createTokenEstimator(getRatios: () => Promise<Record<AiLanguage, number>>) {
  const movingRatio = new Map<AiLanguage, number>();

  return {
    async estimate(text: string, language: AiLanguage): Promise<number> {
      const ratio = movingRatio.get(language) ?? (await getRatios())[language];
      return Math.ceil([...text].length / ratio);
    },
    async observe(language: AiLanguage, characters: number, inputTokens: number): Promise<void> {
      if (!Number.isFinite(characters) || !Number.isFinite(inputTokens) || characters <= 0 || inputTokens <= 0) return;
      const baseline = (await getRatios())[language];
      const previous = movingRatio.get(language) ?? baseline;
      movingRatio.set(language, previous * 0.8 + (characters / inputTokens) * 0.2);
    },
  };
}

export const tokenEstimator = createTokenEstimator(async () => (
  getMockMode() ? defaultAiConfig : await getAiConfig()
).charsPerToken);
