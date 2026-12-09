import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getActor } from "@/server/auth/get-actor";

export function createPublicClient() {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = getPublicEnv();
  return createClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
}

export async function getCatalogViewer() {
  const actor = await getActor();
  if (!actor) return { signedIn: false, includeMature: false };

  const client = await createServerSupabaseClient();
  const { data, error } = await client.from("user_settings").select("show_mature")
    .eq("user_id", actor.userId).maybeSingle();
  if (error) throw error;
  return { signedIn: true, includeMature: data?.show_mature === true };
}
