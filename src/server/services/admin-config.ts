import "server-only";

import { createHash } from "node:crypto";
import { revalidateTag } from "next/cache";
import sharp from "sharp";
import { z } from "zod";
import { adminConfigEntrySchema, adminConfigSchema, adminGenreSchema, adminStickerSchema, bannedTermMatchTypeSchema, bannedTermSchema } from "@/lib/contracts/admin";
import { COVER_MAX_PIXELS } from "@/lib/contracts/studio";
import {
  STICKER_MAX_BYTES, bannedTermInputSchema, configUpdateInputSchema, stickerUploadSchema,
  type GenreInput, type GenreUpdate, type StickerUpdate,
} from "@/lib/schemas/admin";
import { p5TextSchema } from "@/lib/schemas/studio";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { invalidateAiConfig } from "@/server/ai";
import { ApiProblem } from "@/server/http/errors";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { getStickerPublicUrl } from "./community";
import { PUBLIC_CONFIG_CACHE_TAG } from "./feature-flags";
import { parseDatabaseResult } from "./glossary";

export function adminRpc(actor: Actor, name: string, args: Record<string, unknown> = {}) {
  return rpc(name, { ...args, p_staff_session: actor.aal === "aal2" }, actor);
}

export const adminGenreIdSchema = z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).pipe(z.int().max(32767));
export const adminItemIdSchema = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.int32());
export const adminConfigUpdateSchema = z.union([configUpdateInputSchema, z.strictObject({
  key: z.literal("feature.private_translation"),
  value: z.boolean(),
  isPublic: z.boolean(),
})]);
const matchTypeSchema = bannedTermMatchTypeSchema;
export const adminBannedTermInputSchema = bannedTermInputSchema.extend({
  term: p5TextSchema(1, 200),
  matchType: matchTypeSchema.optional(),
});
const adminBannedTermSchema = bannedTermSchema;
type AdminBannedTermInput = z.infer<typeof adminBannedTermInputSchema>;

export async function listAdminConfig(actor: Actor) {
  const { entries } = parseDatabaseResult(adminConfigSchema, await adminRpc(actor, "list_admin_config"));
  return { entries: entries.filter(({ key, value, isPublic }) => key === "db.limit_bytes"
    ? z.int32().positive().safeParse(value).success
    : adminConfigUpdateSchema.safeParse({ key, value, isPublic }).success) };
}

export async function setAdminConfig(actor: Actor, input: z.infer<typeof adminConfigUpdateSchema>) {
  const entry = parseDatabaseResult(adminConfigEntrySchema, await adminRpc(actor, "set_config", {
    p_key: input.key, p_value: input.value, p_is_public: input.isPublic,
  }));
  if (input.key.startsWith("ai.")) invalidateAiConfig();
  if (input.key.startsWith("feature.")) revalidateTag(PUBLIC_CONFIG_CACHE_TAG, { expire: 0 });
  return entry;
}

export async function listAdminGenres(actor: Actor) {
  return parseDatabaseResult(z.array(adminGenreSchema), await adminRpc(actor, "list_admin_genres"));
}

export async function saveGenre(actor: Actor, id: number | null, input: GenreInput | GenreUpdate) {
  const row = await adminRpc(actor, "save_admin_genre", { p_id: id, p_patch: input });
  revalidateTag(CATALOG_CACHE_TAGS.genres, { expire: 0 });
  return parseDatabaseResult(adminGenreSchema, row);
}

export async function deleteGenre(actor: Actor, id: number) {
  await adminRpc(actor, "delete_admin_genre", { p_id: id });
  revalidateTag(CATALOG_CACHE_TAGS.genres, { expire: 0 });
}

const stickerBucket = "stickers";
const maxMultipartBytes = STICKER_MAX_BYTES + 16 * 1024;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function invalidSticker() {
  return new ApiProblem("VALIDATION_FAILED", { detail: "Nhãn dán phải là ảnh PNG hoặc WebP tối đa 300 KB." });
}

async function readSticker(request: Request) {
  const contentType = request.headers.get("content-type");
  const length = request.headers.get("content-length");
  if (!request.body || !contentType || !/^multipart\/form-data\s*;/i.test(contentType)
    || (length !== null && (!/^\d+$/.test(length) || Number(length) > maxMultipartBytes))) {
    throw invalidSticker();
  }
  let size = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > maxMultipartBytes) throw invalidSticker();
      controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: { "Content-Type": contentType } }).formData().catch(() => {
    throw invalidSticker();
  });
  const fields = [...form.entries()];
  if (fields.length !== new Set(form.keys()).size) throw invalidSticker();
  return stickerUploadSchema.parse(Object.fromEntries(fields));
}

async function toStickerWebp(file: File) {
  const bytes = Buffer.from(await file.arrayBuffer());
  const isPng = bytes.subarray(0, pngSignature.length).equals(pngSignature);
  const isWebp = bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP";
  if ((file.type === "image/png" && !isPng) || (file.type === "image/webp" && !isWebp)) throw invalidSticker();
  try {
    // Sharp keeps the first frame and strips metadata by default.
    const output = await sharp(bytes, { limitInputPixels: COVER_MAX_PIXELS, failOn: "error" })
      .autoOrient().resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 75, alphaQuality: 80 }).toBuffer();
    if (output.length > STICKER_MAX_BYTES) throw invalidSticker();
    return output;
  } catch {
    throw invalidSticker();
  }
}

function withStickerUrl(sticker: z.infer<typeof adminStickerSchema>) {
  return { ...sticker, url: getStickerPublicUrl(sticker.url) };
}

export async function listAdminStickers(actor: Actor) {
  const rows = parseDatabaseResult(z.array(adminStickerSchema), await adminRpc(actor, "list_admin_stickers"));
  return rows.map(withStickerUrl);
}

export async function createSticker(actor: Actor, request: Request) {
  const { pack, name, file } = await readSticker(request);
  await adminRpc(actor, "authorize_admin_sticker_upload");
  const bytes = await toStickerWebp(file);
  // Keep the supplied label in the database and use a safe, stable Storage segment.
  const packPath = /^[a-zA-Z0-9_-]{1,50}$/.test(pack) ? pack : "pack-" + createHash("sha256").update(pack).digest("hex");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${packPath}/${hash}.webp`;
  // Retries and concurrent uploads of identical bytes share this immutable path.
  const { error } = await getServiceClient().storage.from(stickerBucket).upload(path, bytes, {
    contentType: "image/webp", upsert: true,
  });
  if (error) throw error;
  const row = await adminRpc(actor, "create_admin_sticker", { p_pack: pack, p_name: name, p_path: path });
  revalidateTag("stickers", { expire: 0 });
  return withStickerUrl(parseDatabaseResult(adminStickerSchema, row));
}

export async function updateSticker(actor: Actor, id: number, input: StickerUpdate) {
  const row = await adminRpc(actor, "update_admin_sticker", { p_id: id, p_patch: input });
  revalidateTag("stickers", { expire: 0 });
  return withStickerUrl(parseDatabaseResult(adminStickerSchema, row));
}

export async function deleteSticker(actor: Actor, id: number) {
  await adminRpc(actor, "delete_admin_sticker", { p_id: id });
  revalidateTag("stickers", { expire: 0 });
}

export async function listBannedTerms(actor: Actor) {
  return parseDatabaseResult(z.array(adminBannedTermSchema), await adminRpc(actor, "list_admin_banned_terms"));
}

export async function saveBannedTerm(actor: Actor, id: number | null, input: AdminBannedTermInput) {
  return parseDatabaseResult(adminBannedTermSchema, await adminRpc(actor, "save_admin_banned_term", {
    p_id: id, p_term: input.term, p_level: input.level, p_match_type: input.matchType ?? null,
  }));
}

export async function deleteBannedTerm(actor: Actor, id: number) {
  await adminRpc(actor, "delete_admin_banned_term", { p_id: id });
}
