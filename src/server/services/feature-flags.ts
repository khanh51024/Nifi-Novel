import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { publicFeatureFlagsSchema, type PublicFeatureFlags } from "@/lib/contracts/config";
import { getServiceClient } from "@/server/db/service-client";

export const PUBLIC_CONFIG_CACHE_TAG = "config:public";

const keys = ["feature.maintenance", "feature.giphy"] as const;

type ConfigDatabase = {
  api: { Tables: Record<string, never>; Views: Record<string, never>; Functions: Record<string, never> };
  public: {
    Tables: { app_config: { Row: { key: string; value: unknown }; Insert: never; Update: never; Relationships: [] } };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};

export async function getPublicFeatureFlags(): Promise<PublicFeatureFlags> {
  "use cache";
  cacheTag(PUBLIC_CONFIG_CACHE_TAG);
  cacheLife({ stale: 0, revalidate: 15, expire: 30 });

  // These two flags apply even when their raw config rows are marked private.
  const client = getServiceClient() as unknown as SupabaseClient<ConfigDatabase, "api">;
  const { data, error } = await client.schema("public").from("app_config").select("key,value").in("key", keys);
  if (error) throw error;

  const values = new Map(data.map(({ key, value }) => [key, value]));
  return publicFeatureFlagsSchema.parse({
    maintenance: values.get("feature.maintenance") ?? false,
    giphy: values.get("feature.giphy") ?? true,
  });
}
