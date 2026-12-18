import "server-only";

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { GifAttachment } from "@/lib/contracts/community";
import { COVER_MAX_BYTES, coverUploadResultSchema } from "@/lib/contracts/studio";
import { AiError, aiGateway, tokenEstimator } from "@/server/ai";
import { getServiceClient } from "@/server/db/service-client";
import { fetchGiphyStill, normalizeForModeration } from "./image";
import { filterKeywords } from "./keyword-filter";
import { imageModerationPrompt, moderationPrompt, type ImageModerationContext } from "./prompt";

const verdictSchema = z.strictObject({
  decision: z.enum(["approve", "review", "reject"]),
  category: z.enum(["none", "copyright", "sexual", "violence", "hate", "spam", "other"]),
  severity: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(200),
});

const imageVerdictSchema = verdictSchema.extend({
  category: z.enum([...verdictSchema.shape.category.options, "sexualized_minors", "suggestive"]),
  aiGenerated: z.boolean().nullable(),
  offTopic: z.boolean().nullable(),
  visibleText: z.string().max(4_000).nullable(),
});

type CommentTarget = { targetType: "comment"; text: string | null; editedAt?: string | null } & (
  | { gif: GifAttachment; novelId: string }
  | { gif?: undefined; novelId?: undefined }
);
type ModerationTarget = { targetId: string } & (
  | CommentTarget
  | ({ text: string } & (
      | { targetType: "rating"; updatedAt?: string }
      | { targetType: "profile" }
      | { targetType: "novel" | "chapter"; queueId: string }
    ))
);

function moderationError() {
  console.warn("AI moderation requires manual review");
  return { decision: "error" as const };
}

async function classifyText(text: string) {
  const { system, user } = moderationPrompt(text);
  const { output } = await aiGateway.object({
    feature: "moderate",
    estimatedTokens: await tokenEstimator.estimate(`${system}\n${user}`, "vi") + 384,
    signal: AbortSignal.timeout(25_000),
    input: { system, messages: [{ role: "user", content: user }], maxOutputTokens: 384, temperature: 0 },
  }, verdictSchema);
  return verdictSchema.parse(output);
}

export async function moderateImage(bytes: Uint8Array, context: ImageModerationContext) {
  try {
    const image = await normalizeForModeration(bytes);
    const { system, text, content } = imageModerationPrompt(image, context);
    const maxOutputTokens = 1_024;
    const { output } = await aiGateway.object({
      feature: "moderate",
      estimatedTokens: await tokenEstimator.estimate(`${system}\n${text}`, "vi") + maxOutputTokens,
      signal: AbortSignal.timeout(25_000),
      input: { system, messages: [{ role: "user", content }], maxOutputTokens, temperature: 0 },
    }, imageVerdictSchema);
    const parsed = imageVerdictSchema.safeParse(output);
    if (!parsed.success) throw new AiError("invalid_output");
    const { visibleText, ...verdict } = parsed.data;
    if (!context.cover) verdict.offTopic = null;
    if (verdict.offTopic && verdict.category === "none") {
      verdict.decision = "approve";
      verdict.severity = Math.min(verdict.severity, 0.2);
    }
    if (verdict.category === "sexualized_minors") {
      return { ...verdict, decision: "reject" as const, severity: 1 };
    }
    if (verdict.category === "suggestive" && !context.isMature) {
      return { ...verdict, decision: "reject" as const };
    }
    if (visibleText?.trim() && verdict.decision !== "reject") {
      // Keep the OCR result out of the recorded verdict.
      const { blocked, suspicious } = await filterKeywords(visibleText);
      if (blocked || (suspicious && verdict.decision === "approve")) {
        return { ...verdict, category: "other" as const, decision: blocked ? "reject" as const : "review" as const,
          severity: blocked ? 1 : Math.max(0.5, verdict.severity), reason: "Chữ trong ảnh khớp quy tắc từ cấm." };
      }
    }
    return verdict;
  } catch {
    return moderationError();
  }
}

export async function moderateCover({ novelId, coverPath, title, description, isMature }: {
  novelId: string; coverPath: string; title: string; description: string | null; isMature: boolean;
}) {
  try {
    if (!coverUploadResultSchema.shape.coverPath.safeParse(coverPath).success || !coverPath.startsWith(novelId + "/")) {
      throw new Error("Invalid draft cover path");
    }
    const { data, error } = await getServiceClient().storage.from("covers-draft").download(coverPath);
    if (error || !data || data.size > COVER_MAX_BYTES) throw new Error("Draft cover unavailable");
    return await moderateImage(new Uint8Array(await data.arrayBuffer()), { isMature, cover: { title, description } });
  } catch {
    return moderationError();
  }
}

type NovelMaturityDatabase = {
  public: {
    Tables: { novels: { Row: { id: string; is_mature: boolean }; Insert: never; Update: never; Relationships: [] } };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};

async function readNovelMaturity(novelId: string) {
  const client = getServiceClient() as unknown as SupabaseClient<NovelMaturityDatabase, "public">;
  const { data, error } = await client.schema("public").from("novels").select("is_mature").eq("id", novelId).single();
  if (error) throw error;
  return z.boolean().parse(data?.is_mature);
}

async function classifyTarget(target: ModerationTarget) {
  try {
    if (target.targetType !== "comment" || !target.gif) return await classifyText(target.text ?? "");

    if (target.text === null) {
      // create_comment returns needsModeration=false both for GIF-only content and for replays.
      const snapshotKey = `${target.targetId}|${target.editedAt ?? ""}|${target.gif.id}`;
      const { data, error } = await getServiceClient().rpc("check_public_rate_limit", {
        p_bucket: "gif-moderation",
        p_key_hash: createHash("sha256").update(snapshotKey).digest("hex"),
        p_limit: 1,
        p_window: 86_400,
      });
      if (error) throw error;
      if (!z.boolean().parse(data)) return null;
    }

    const isMature = await readNovelMaturity(target.novelId);
    const bytes = await fetchGiphyStill(target.gif);
    return await moderateImage(bytes, { text: target.text ?? undefined, isMature });
  } catch {
    return moderationError();
  }
}

export async function moderateText(target: ModerationTarget) {
  try {
    const verdict = await classifyTarget(target);
    if (!verdict) return;
    const { decision, ...result } = verdict;
    const snapshot = target.targetType === "comment"
      ? { ...(target.editedAt !== undefined && { editedAt: target.editedAt }) }
      : target.targetType === "rating" && target.updatedAt !== undefined
        ? { updatedAt: target.updatedAt }
        : null;
    const args = {
      p_decision: decision,
      p_result: snapshot === null ? result : {
        ...result, ...snapshot, bodyHash: createHash("sha256").update(target.text ?? "").digest("hex"),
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
