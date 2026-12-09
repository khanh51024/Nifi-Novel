import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { getPublicEnv } from "@/env";
import { sessionCookieOptions } from "@/lib/supabase/cookie-options";

export async function createServerSupabaseClient({ readOnly = false } = {}) {
  const env = getPublicEnv();
  const cookieStore = await cookies();
  // supabase-js reads Date.now() while loading the session; keep that at request time under Cache Components.
  await connection();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        // Server Components rely on the proxy to persist any refreshed session.
        if (readOnly) return;
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      },
    },
  });
}
