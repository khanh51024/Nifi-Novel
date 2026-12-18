import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { z } from "zod";
import type { GifAttachment } from "@/lib/contracts/community";
import { COVER_MAX_BYTES, coverUploadResultSchema } from "@/lib/contracts/studio";
import { contentHashSchema } from "@/lib/contracts/moderation";
import { uuidSchema } from "@/lib/schemas/common";
import { splitParagraphs } from "@/lib/utils/paragraphs";
import { AiError, aiGateway, tokenEstimator } from "@/server/ai";
import { warnSuspectedInjection } from "@/server/ai/pipeline/injection-warning";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { publishModerationApproval } from "@/server/services/moderation";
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

async function classifyText(text: string, publication = false) {
  const { system, user } = moderationPrompt(text, publication);
  try {
    const { output } = await aiGateway.object({
      feature: "moderate",
      estimatedTokens: await tokenEstimator.estimate(`${system}\n${user}`, "vi") + 384,
      signal: AbortSignal.timeout(25_000),
      input: { system, messages: [{ role: "user", content: user }], maxOutputTokens: 384, temperature: 0 },
    }, verdictSchema);
    return verdictSchema.parse(output);
  } catch (error) {
    if (error instanceof z.ZodError || (error instanceof AiError && error.kind === "invalid_output")) {
      warnSuspectedInjection("moderate", text);
    }
    throw error;
  }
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
  } catch (error) {
    if (error instanceof AiError && error.kind === "invalid_output") warnSuspectedInjection("moderate", bytes);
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

export async function moderateText(target: ModerationTarget | Publication) {
  if ("before" in target) return moderatePublication(target);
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

const novelSnapshotSchema = z.object({
  title: z.string(),
  originalTitle: z.string().nullable(),
  altTitles: z.array(z.string()),
  description: z.string().nullable(),
  coverPath: z.string().nullable(),
  isMature: z.boolean(),
});
const chapterSnapshotSchema = z.object({ title: z.string(), content: z.string() });
const queueSnapshotSchema = z.object({
  queueId: uuidSchema, targetId: uuidSchema, contentHash: contentHashSchema, baseHash: contentHashSchema.nullable(),
});
const publicationSchema = z.discriminatedUnion("targetType", [
  queueSnapshotSchema.extend({ targetType: z.literal("novel"), before: novelSnapshotSchema.nullable(), after: novelSnapshotSchema }),
  queueSnapshotSchema.extend({ targetType: z.literal("chapter"), before: chapterSnapshotSchema.nullable(), after: chapterSnapshotSchema }),
]);
type Publication = z.infer<typeof publicationSchema>;
type PublicationSelector = { queueId: string } | { revisionId: string } | { chapterIds: string[] };

function clip(text: string, length: number) {
  return [...text].slice(0, length).join("");
}

function chapterSample(content: string, seed: string) {
  // Subdivide long paragraphs so the middle and end of an undivided chapter can be sampled.
  const sections = splitParagraphs(content).flatMap((paragraph) =>
    paragraph.match(/[\s\S]{1,2000}/gu) ?? []);
  const count = Math.min(3, sections.length);
  const indices = sections.map((_, index) => index);
  for (let i = 0; i < count; i++) {
    const random = createHash("sha256").update(seed).update(String(i)).digest().readUInt32BE();
    const index = i + random % (sections.length - i);
    [indices[i], indices[index]] = [indices[index], indices[i]];
  }
  return indices.slice(0, count).sort((a, b) => a - b)
    .map((index) => ({ section: index, text: sections[index] }));
}

function changedParagraphs(before: string, after: string) {
  const previous = splitParagraphs(before);
  const current = splitParagraphs(after);
  const positions = new Map<string, number[]>();
  previous.forEach((text, index) => {
    const matches = positions.get(text);
    if (matches) matches.push(index);
    else positions.set(text, [index]);
  });

  // Match unchanged paragraphs in order. Binary search keeps repeated paragraphs cheap.
  let previousIndex = -1;
  const changed = current.map((text) => {
    const matches = positions.get(text) ?? [];
    let lo = 0;
    let hi = matches.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (matches[mid] <= previousIndex) lo = mid + 1;
      else hi = mid;
    }
    if (lo === matches.length) return true;
    previousIndex = matches[lo];
    return false;
  });
  return current.flatMap((text, index) => changed[index] ? [{
    paragraph: index, text,
    contextBefore: index > 0 && !changed[index - 1] ? [...current[index - 1]].slice(-160).join("") : undefined,
    contextAfter: index + 1 < current.length && !changed[index + 1] ? clip(current[index + 1], 160) : undefined,
  }] : []);
}

function publicationText(item: Publication, seed: string) {
  if (item.targetType === "chapter") {
    if (!item.before) return { title: item.after.title, sample: chapterSample(item.after.content, seed) };
    return {
      title: item.after.title !== item.before.title ? item.after.title : undefined,
      changes: changedParagraphs(item.before.content, item.after.content),
    };
  }
  const { before, after: { title, originalTitle, altTitles, description, isMature } } = item;
  if (!before) return { title, originalTitle, altTitles, description };
  return {
    title: title !== before.title ? title : undefined,
    originalTitle: originalTitle !== before.originalTitle ? originalTitle : undefined,
    altTitles: altTitles.filter((value) => !before.altTitles.includes(value)),
    description: changedParagraphs(before.description ?? "", description ?? ""),
    isMature: isMature !== before.isMature ? isMature : undefined,
    contextTitle: clip(title, 160),
  };
}

async function classifyPublication(item: Publication, seed: string) {
  const text = JSON.stringify(publicationText(item, seed));
  const oversizedRevision = item.before !== null && text.length > 16_000;
  const textResult = oversizedRevision
    ? Promise.resolve({ decision: "review" as const, category: "none" as const, severity: 0.5,
      reason: "Bản sửa dài, cần kiểm duyệt thủ công." })
    : classifyText(text, true).catch(moderationError);
  const cover = item.targetType === "novel" && item.after.coverPath && item.after.coverPath !== item.before?.coverPath
    ? moderateCover({ novelId: item.targetId, ...item.after, coverPath: item.after.coverPath })
    : null;
  const [verdict, image] = await Promise.all([textResult, cover]);
  if (verdict.decision === "error" || image?.decision === "error") return { decision: "error" as const };

  const worst = image && image.severity > verdict.severity ? image : verdict;
  const decision = verdict.decision === "reject" || image?.decision === "reject" || worst.severity >= 0.8
    ? "reject"
    : verdict.decision === "review" || image?.decision === "review" || worst.severity >= 0.3 ? "review" : "approve";
  const explanation = decision === "reject" && worst.decision !== "reject"
    ? [verdict, image].find((result) => result?.decision === "reject") ?? worst
    : worst;
  return { ...explanation, severity: worst.severity, decision };
}

async function moderatePublication(item: Publication) {
  try {
    const seed = randomBytes(16).toString("hex");
    const { decision, ...result } = await classifyPublication(item, seed).catch(moderationError);
    const { data, error } = await getServiceClient().rpc("record_auto_moderation", {
      p_queue: item.queueId, p_decision: decision,
      p_result: { ...result, contentHash: item.contentHash, baseHash: item.baseHash,
        ...(item.targetType === "chapter" && !item.before ? { seed } : {}) },
    });
    if (error) throw error;
    if (data === "approved") {
      const publication = await getServiceClient().rpc("get_moderation_publication", { p_queue: item.queueId });
      if (publication.error) throw publication.error;
      await publishModerationApproval(item.queueId, publication.data);
    }
  } catch {
    console.error("Publication moderation could not be completed", { queueId: item.queueId });
  }
}

export async function moderateSubmittedContent(actor: Actor, selector: PublicationSelector) {
  try {
    const data = await rpc("claim_publication_moderation", {
      p_queue: "queueId" in selector ? selector.queueId : null,
      p_revision: "revisionId" in selector ? selector.revisionId : null,
      p_chapters: "chapterIds" in selector ? selector.chapterIds : null,
    }, actor);
    const items = z.array(publicationSchema).max(10).parse(data);
    await Promise.all(items.map(moderateText));
  } catch {
    console.error("Publication moderation could not be scheduled", { userId: actor.userId });
  }
}

export function schedulePublicationModeration(actor: Actor, selector: PublicationSelector) {
  try {
    after(() => moderateSubmittedContent(actor, selector));
  } catch (error) {
    // Handlers invoked without Next's request runtime leave their queue items available for staff.
    if (!(error instanceof Error) || !error.message.includes("called outside a request scope")) throw error;
    console.warn("Publication moderation requires an active request scope");
  }
}
