import "server-only";

import { createHash } from "node:crypto";

type LogEntry = {
  level: "warn" | "error";
  event: string;
  code: string;
  route: string | null;
  status: number | null;
  requestId: string | null;
  userId: string | null;
};

export function writeServerLog({ level, event, code, route, status, requestId, userId }: LogEntry) {
  const userIdHash = userId === null ? null : createHash("sha256").update(userId).digest("hex");
  console[level](JSON.stringify({ level, event, code, route, status, requestId, userIdHash }));
}
