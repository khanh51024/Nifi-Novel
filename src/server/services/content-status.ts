import "server-only";

import { z } from "zod";
import { contentReasonCodeSchema, contentStatusSchema } from "@/lib/contracts/content-status";
import { uuidSchema } from "@/lib/schemas/common";
import type { ContentStatusParams } from "@/lib/schemas/content-status";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { parseDatabaseResult } from "./glossary";

const statusResultSchema = z.object({
  visible: z.boolean(),
  reasons: z.array(contentReasonCodeSchema),
  lastDecision: z.object({
    queueId: uuidSchema,
    status: z.literal("rejected"),
    reason: z.string().nullable(),
  }).nullish(),
  canAppeal: z.boolean().optional(),
});

export async function explainContentStatus(actor: Actor, params: ContentStatusParams) {
  const result = parseDatabaseResult(statusResultSchema, await rpc("explain_content_status", {
    p_type: params.type, p_id: params.id, p_staff_session: actor.aal === "aal2",
  }, actor));
  const rejectionCode = params.type.toUpperCase() + "_REJECTED";
  return contentStatusSchema.parse({
    ...params,
    visible: result.visible,
    reasons: result.reasons.map((code) => {
      const decision = code === rejectionCode ? result.lastDecision : null;
      return {
        code, reason: decision?.reason ?? null, queueId: decision?.queueId ?? null,
        canAppeal: decision !== null && decision !== undefined && result.canAppeal === true,
      };
    }),
  });
}
