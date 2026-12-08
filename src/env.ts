import { z } from "zod";

const httpUrl = z.url({ protocol: /^https?$/ });

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export function getPublicEnv() {
  const env = publicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  if (!env.success) throw new Error("Invalid public Supabase configuration");
  return env.data;
}

// Server modules supply the value so private environment reads stay server-side.
export const appOriginSchema = httpUrl.transform((value, ctx) => {
  const url = new URL(value);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    ctx.addIssue({ code: "custom", message: "APP_ORIGIN must be an HTTP(S) origin" });
    return z.NEVER;
  }
  return url.origin;
});
