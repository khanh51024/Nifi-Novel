import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getPublicEnv } from "@/env";

type ServiceDatabase = {
  api: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: Record<string, { Args: Record<string, unknown>; Returns: unknown }>;
  };
};

let serviceClient: SupabaseClient<ServiceDatabase, "api"> | undefined;

export function getServiceClient() {
  if (serviceClient) return serviceClient;

  const { NEXT_PUBLIC_SUPABASE_URL } = getPublicEnv();
  const secretKey = z.string().min(1).safeParse(process.env.SUPABASE_SECRET_KEY);
  if (!secretKey.success) throw new Error("Invalid Supabase service configuration");
  serviceClient = createClient<ServiceDatabase, "api">(NEXT_PUBLIC_SUPABASE_URL, secretKey.data, {
    db: { schema: "api" },
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  return serviceClient;
}
