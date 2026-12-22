import "server-only";

import { opsAlertSchema, opsAlertsSchema, type OpsAlertsQuery } from "@/lib/contracts/admin";
import type { Actor } from "@/server/auth/get-actor";
import { adminRpc } from "./admin-config";
import { parseDatabaseResult } from "./glossary";

export async function listOpsAlerts(actor: Actor, { status }: OpsAlertsQuery) {
  return parseDatabaseResult(opsAlertsSchema, await adminRpc(actor, "list_ops_alerts", { p_status: status }));
}

export async function acknowledgeOpsAlert(actor: Actor, id: string) {
  return parseDatabaseResult(opsAlertSchema, await adminRpc(actor, "acknowledge_ops_alert", { p_id: id }));
}
