import "server-only";

import type { Actor } from "@/server/auth/get-actor";
import { getServiceClient } from "./service-client";

export async function rpc(name: string, args: Record<string, unknown>, actor: Actor): Promise<unknown> {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error("Invalid API RPC name");

  const { data, error } = await getServiceClient().rpc(name, {
    ...args,
    p_actor: actor.userId,
  });

  if (error) throw error;
  return data;
}
