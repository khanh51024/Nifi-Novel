import "server-only";

import { cacheLife } from "next/cache";
import { z } from "zod";
import { adminStatsSchema } from "@/lib/contracts/admin";
import type { AdminStatsQuery } from "@/lib/schemas/admin";
import type { Actor } from "@/server/auth/get-actor";
import { adminRpc } from "./admin-config";
import { parseDatabaseResult } from "./glossary";

const statsSchema = adminStatsSchema.extend({
  db: adminStatsSchema.shape.db.extend({ limitBytes: z.int().positive() }),
});

async function readStats(actor: Actor, from: string, to: string) {
  "use cache";
  cacheLife({ stale: 0, revalidate: 60, expire: 120 });
  return parseDatabaseResult(statsSchema, await adminRpc(actor, "get_admin_stats", { p_from: from, p_to: to }));
}

export async function getAdminStats(actor: Actor, { from, to }: AdminStatsQuery) {
  // Recheck the session and audit every read, including cache hits.
  await adminRpc(actor, "authorize_admin_stats");
  return readStats(actor, from, to);
}
