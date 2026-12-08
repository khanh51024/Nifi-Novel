import "server-only";

import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ApiProblem } from "@/server/http/errors";

const appRoleSchema = z.enum(["reader", "author", "moderator", "admin"]);
const roleRowsSchema = z.array(z.object({ role: appRoleSchema }));
const banSchema = z.union([z.literal("infinity"), z.iso.datetime({ offset: true })]);

type AppRole = z.infer<typeof appRoleSchema>;

export type Actor = {
  userId: string;
  roles: AppRole[];
  aal: "aal1" | "aal2";
  bannedUntil: string | null;
};

export type ActorRequirements = {
  aal2?: boolean;
  roles?: readonly AppRole[];
};

export async function getActor(): Promise<Actor | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getClaims();

  if (error) {
    if (isAuthSessionMissingError(error) || (error.status && error.status >= 400 && error.status < 500)) {
      return null;
    }
    throw error;
  }

  const claims = data?.claims;
  const userId = uuidSchema.safeParse(claims?.sub);
  if (!claims || !userId.success) return null;

  const { data: rows, error: rolesError } = await supabase
    .from("user_roles").select("role").eq("user_id", userId.data);
  if (rolesError) throw rolesError;
  const roles = roleRowsSchema.safeParse(rows);
  if (!roles.success) throw new Error("Invalid user role data");

  // If provided by a server-managed claim, this can reject early. Write RPCs check profiles.banned_until.
  const ban = banSchema.safeParse(claims.app_metadata?.banned_until);
  return {
    userId: userId.data,
    roles: roles.data.map(({ role }) => role),
    aal: claims.aal === "aal2" ? "aal2" : "aal1",
    bannedUntil: ban.data ?? null,
  };
}

export async function requireActor(requirements: ActorRequirements = {}): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");

  if (actor.bannedUntil && (actor.bannedUntil === "infinity" || Date.parse(actor.bannedUntil) > Date.now())) {
    throw new ApiProblem("ACCOUNT_BANNED");
  }
  if (requirements.aal2 && actor.aal !== "aal2") throw new ApiProblem("MFA_REQUIRED");
  if (requirements.roles?.length && !requirements.roles.some((role) => actor.roles.includes(role))) {
    throw new ApiProblem("FORBIDDEN");
  }
  return actor;
}
