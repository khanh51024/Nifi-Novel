import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import { aiGateway, tokenEstimator } from "@/server/ai";
import { getServiceClient } from "@/server/db/service-client";
import { moderationPrompt } from "./prompt";

const verdictSchema = z.strictObject({
  decision: z.enum(["approve", "review", "reject"]),
  category: z.enum(["none", "copyright", "sexual", "violence", "hate", "spam", "other"]),
  severity: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(200),
});

type ModerationTarget = { targetId: string; text: string } & (
  | { targetType: "comment"; editedAt?: string | null }
  | { targetType: "rating"; updatedAt?: string }
  | { targetType: "profile" }
  | { targetType: "novel" | "chapter"; queueId: string }
);

async function classify(text: string) {
  try {
    const { system, user } = moderationPrompt(text);
    const { output } = await aiGateway.object({
      feature: "moderate",
      estimatedTokens: await tokenEstimator.estimate(`${system}\n${user}`, "vi") + 384,
      signal: AbortSignal.timeout(25_000),
      input: { system, messages: [{ role: "user", content: user }], maxOutputTokens: 384, temperature: 0 },
    }, verdictSchema);
    return verdictSchema.parse(output);
  } catch {
    console.warn("AI moderation requires manual review");
    return { decision: "error" as const };
  }
}

export async function moderateText(target: ModerationTarget) {
  try {
    const { decision, ...result } = await classify(target.text);
    const snapshot = target.targetType === "comment"
      ? { ...(target.editedAt !== undefined && { editedAt: target.editedAt }) }
      : target.targetType === "rating" && target.updatedAt !== undefined
        ? { updatedAt: target.updatedAt }
        : null;
    const args = {
      p_decision: decision,
      p_result: snapshot === null ? result : {
        ...result, ...snapshot, bodyHash: createHash("sha256").update(target.text).digest("hex"),
      },
    };
    const client = getServiceClient();
    const { error } = "queueId" in target
      ? await client.rpc("record_auto_moderation", { ...args, p_queue: target.queueId })
      : await client.rpc("record_auto_moderation_target", {
        ...args, p_target_type: target.targetType, p_target: target.targetId,
      });
    if (error) throw error;
  } catch {
    console.error("AI moderation result could not be recorded", { targetType: target.targetType, targetId: target.targetId });
  }
}
