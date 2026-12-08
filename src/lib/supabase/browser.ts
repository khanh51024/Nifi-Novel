"use client";

import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/env";

// Anonymous client for public reads. All Auth operations go through server routes (P1-07).
export function createBrowserSupabaseClient() {
  const env = getPublicEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
