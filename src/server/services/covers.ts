import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { COVER_MAX_BYTES, COVER_MAX_PIXELS, coverUploadResultSchema } from "@/lib/contracts/studio";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "@/server/http/errors";

const draftBucket = "covers-draft";
const previewTtlSeconds = 600;
const width = 600;
const height = 900;
const maxMultipartBytes = COVER_MAX_BYTES + 16 * 1024;
const coverFileSchema = z.file().min(1);

export class CoverTooLarge extends Error {}

function coverValidationError() {
  return new ApiProblem("VALIDATION_FAILED", { detail: "Ảnh bìa phải là JPEG, PNG hoặc WebP hợp lệ." });
}

async function readMultipart(request: Request) {
  const contentType = request.headers.get("content-type");
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) throw coverValidationError();
  if (length !== null && Number(length) > maxMultipartBytes) throw new CoverTooLarge();
  if (!contentType || !/^multipart\/form-data\s*;/i.test(contentType) || !request.body) throw coverValidationError();

  // Bound the stream even when Content-Length is absent or inaccurate.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxMultipartBytes) {
        void reader.cancel().catch(() => undefined);
        throw new CoverTooLarge();
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof CoverTooLarge) throw error;
    throw coverValidationError();
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { headers: { "Content-Type": contentType } }).formData().catch(() => {
    throw coverValidationError();
  });
}

export async function readCoverFile(request: Request): Promise<Buffer> {
  const form = await readMultipart(request);
  const entries = [...form.entries()];
  if (entries.length !== 1 || entries[0][0] !== "file") throw coverValidationError();
  const file = coverFileSchema.safeParse(entries[0][1]);
  if (!file.success) throw coverValidationError();
  if (file.data.size > COVER_MAX_BYTES) throw new CoverTooLarge();
  return Buffer.from(await file.data.arrayBuffer());
}

function hasImageSignature(bytes: Buffer) {
  return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    || bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    || (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP");
}

export async function processCover(bytes: Buffer) {
  if (bytes.byteLength > COVER_MAX_BYTES) throw new CoverTooLarge();
  if (!hasImageSignature(bytes)) throw coverValidationError();
  try {
    // Sharp strips EXIF and other metadata from output unless explicitly kept.
    return await sharp(bytes, { limitInputPixels: COVER_MAX_PIXELS, failOn: "error" })
      .autoOrient()
      .resize(width, height, { fit: "cover" })
      .webp()
      .toBuffer();
  } catch {
    throw coverValidationError();
  }
}

export async function signCoverPreviews(paths: string[], bucket = draftBucket) {
  if (paths.length === 0) return new Map<string, string>();
  const { data, error } = await getServiceClient().storage.from(bucket)
    .createSignedUrls([...new Set(paths)], previewTtlSeconds);
  if (error) throw error;
  return new Map(data.flatMap(({ path, signedUrl }) => path && signedUrl ? [[path, signedUrl] as const] : []));
}

export async function copyApprovedCover(novelId: string, coverPath: string) {
  if (!coverUploadResultSchema.shape.coverPath.safeParse(coverPath).success || !coverPath.startsWith(novelId + "/")) {
    throw new Error("Invalid approved cover path");
  }
  const storage = getServiceClient().storage;
  const { error } = await storage.from(draftBucket).copy(coverPath, coverPath, { destinationBucket: "covers" });
  // The path is content-addressed. A concurrent copy can leave the same object in place.
  if (error && !(await storage.from("covers").exists(coverPath)).data) throw error;
}

export async function storeDraftCover(id: string, request: Request) {
  const bytes = await processCover(await readCoverFile(request));
  const hash = createHash("sha256").update(bytes).digest("hex");
  const coverPath = id + "/" + hash + ".webp";
  const bucket = getServiceClient().storage.from(draftBucket);
  // Retries write the same bytes to the same path. Keep the object if a concurrent
  // update is rejected, since the winning update may already reference the same hash.
  const { error: uploadError } = await bucket.upload(coverPath, bytes, { contentType: "image/webp", upsert: true });
  if (uploadError) throw uploadError;
  const { data, error } = await bucket.createSignedUrl(coverPath, previewTtlSeconds);
  if (error) throw error;
  return coverUploadResultSchema.parse({ coverPath, previewUrl: data.signedUrl, width, height });
}
