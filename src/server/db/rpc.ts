import "server-only";

import { requireActor } from "@/server/auth/get-actor";
import { getServiceClient } from "./service-client";

export async function rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error("Invalid API RPC name");

  const actor = await requireActor();
  const { data, error } = await getServiceClient().rpc(name, {
    ...args,
    p_actor: actor.userId,
  });

  if (error) throw error;
  return data;
}
