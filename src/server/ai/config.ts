import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getServiceClient } from "@/server/db/service-client";
import type { AiFeature, AiLanguage, AiProvider } from "./types";

const features = ["translate", "moderate", "extract"] as const;
const providers = ["gemini", "openrouter", "grok"] as const;
type LiveProvider = (typeof providers)[number];
type AiLimits = { rpm: number; tpm: number; rpd: number };

export type AiConfig = {
  providers: Record<AiFeature, readonly LiveProvider[]>;
  models: Record<LiveProvider, Record<AiFeature, readonly string[]>>;
  limits: Record<LiveProvider, AiLimits>;
  timeouts: { firstTokenMs: number; chunkMs: number };
  charsPerToken: Record<AiLanguage, number>;
  breakerFailures: number;
};

// Đo P3-06 (2026-12-15); đổi model qua app_config, không cần deploy.
const openRouterFree = ["google/gemma-4-31b-it:free"];
export const defaultAiConfig: AiConfig = {
  providers: {
    translate: ["gemini", "openrouter", "grok"],
    moderate: ["gemini", "openrouter"],
    extract: ["gemini", "openrouter"],
  },
  models: {
    gemini: {
      translate: ["gemini-3.5-flash-lite", "gemma-4-31b-it", "gemini-3.1-flash-lite"],
      moderate: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
      extract: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
    },
    openrouter: { translate: openRouterFree, moderate: openRouterFree, extract: openRouterFree },
    grok: { translate: [], moderate: [], extract: [] },
  },
  limits: {
    gemini: { rpm: 15, tpm: 250_000, rpd: 500 },
    openrouter: { rpm: 20, tpm: 0, rpd: 50 },
    grok: { rpm: 60, tpm: 0, rpd: 0 },
  },
  timeouts: { firstTokenMs: 12_000, chunkMs: 30_000 },
  charsPerToken: { en: 4, zh: 1, vi: 3 },
  breakerFailures: 3,
};

// The model ID is also the value persisted in ai_usage and written to operational logs.
export function isAllowedModel(provider: AiProvider, model: string): boolean {
  return /^[\w./:-]{1,100}$/.test(model) && (provider !== "openrouter" || model.endsWith(":free"));
}

const keys = [
  ...features.map((feature) => `ai.providers.${feature}`),
  ...providers.flatMap((provider) => [`ai.models.${provider}`, `ai.limits.${provider}`]),
  "ai.timeouts", "ai.chars_per_token", "ai.breaker_failures",
];
const stringArray = z.array(z.string());
const modelLists = z.partialRecord(z.enum(features), z.unknown());
const counts = z.int().nonnegative();
const limits = z.object({ rpm: counts, tpm: counts, rpd: counts });
const ms = z.int().positive().max(2_147_483_647);
const timeouts = z.object({ firstTokenMs: ms, chunkMs: ms });
const ratio = z.number().positive();
const ratios = z.object({ en: ratio, zh: ratio, vi: ratio });

export function parseAiConfig(values: ReadonlyMap<string, unknown>): AiConfig {
  const config: AiConfig = {
    providers: { ...defaultAiConfig.providers },
    models: { ...defaultAiConfig.models },
    limits: { ...defaultAiConfig.limits },
    timeouts: timeouts.safeParse(values.get("ai.timeouts")).data ?? defaultAiConfig.timeouts,
    charsPerToken: ratios.safeParse(values.get("ai.chars_per_token")).data ?? defaultAiConfig.charsPerToken,
    breakerFailures: z.int().positive().safeParse(values.get("ai.breaker_failures")).data ?? defaultAiConfig.breakerFailures,
  };
  for (const feature of features) {
    const key = `ai.providers.${feature}`;
    if (!values.has(key)) continue;
    const order = stringArray.safeParse(values.get(key)).data ?? [];
    config.providers[feature] = [...new Set(order)].filter((id): id is LiveProvider => providers.some((p) => p === id));
  }
  for (const provider of providers) {
    config.limits[provider] = limits.safeParse(values.get(`ai.limits.${provider}`)).data ?? config.limits[provider];
    const key = `ai.models.${provider}`;
    if (!values.has(key)) continue;
    const lists = modelLists.safeParse(values.get(key)).data;
    config.models[provider] = { translate: [], moderate: [], extract: [] };
    for (const feature of features) {
      const models = stringArray.safeParse(lists?.[feature]).data ?? [];
      config.models[provider][feature] = [...new Set(models)].filter((model) => isAllowedModel(provider, model));
    }
  }
  return config;
}

type ConfigDatabase = {
  api: { Tables: Record<string, never>; Views: Record<string, never>; Functions: Record<string, never> };
  public: {
    Tables: { app_config: { Row: { key: string; value: unknown }; Insert: never; Update: never; Relationships: [] } };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};

async function readConfig() {
  // The shared service client is typed for the api schema. This query uses the same client with a public schema profile.
  const client = getServiceClient() as unknown as SupabaseClient<ConfigDatabase, "api">;
  const { data, error } = await client.schema("public").from("app_config").select("key,value").in("key", keys);
  if (error) throw new Error("AI_CONFIG_READ_FAILED");
  return parseAiConfig(new Map(data.map(({ key, value }) => [key, value])));
}

let cached: { config: AiConfig; expiresAt: number } | undefined;
let loading: Promise<AiConfig> | undefined;

/** Bỏ cache cấu hình AI của tiến trình hiện tại (sau khi quản trị viên ghi khóa `ai.*`). Tiến trình khác tự hết hạn sau 60 giây. */
export function invalidateAiConfig() {
  cached = undefined;
}

export function getAiConfig(): Promise<AiConfig> {
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.config);
  loading ??= readConfig().then((config) => {
    cached = { config, expiresAt: Date.now() + 60_000 };
    return config;
  }).finally(() => { loading = undefined; });
  return loading;
}
