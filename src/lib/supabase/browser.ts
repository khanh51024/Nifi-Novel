"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getPublicEnv } from "@/env";

export function createBrowserSupabaseClient() {
  const env = getPublicEnv();
  return createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { sameSite: "lax", secure: process.env.NODE_ENV === "production" },
  });
}
