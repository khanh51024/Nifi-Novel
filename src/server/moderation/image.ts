import "server-only";

import sharp from "sharp";
import type { GifAttachment } from "@/lib/contracts/community";
import { COVER_MAX_BYTES, COVER_MAX_PIXELS } from "@/lib/contracts/studio";
import type { AiImagePart } from "@/server/ai/types";

const giphyHost = /^media[0-9]*\.giphy\.com$/;
const giphyId = /^[a-zA-Z0-9]{1,64}$/;
const giphyPath = /^\/media\/(?:v1\.[a-zA-Z0-9_-]+={0,2}\/)?([a-zA-Z0-9]+)\/(giphy(?:_s|-downsized(?:-large|-medium)?)?|(?:100|200)w?)\.gif$/;
const maxGifBytes = 2 * 1024 * 1024;

function hasRasterSignature(bytes: Buffer) {
  return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    || bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    || /^GIF8[79]a$/.test(bytes.toString("latin1", 0, 6))
    || (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP");
}

export async function normalizeForModeration(bytes: Uint8Array): Promise<AiImagePart> {
  if (bytes.byteLength > COVER_MAX_BYTES || !hasRasterSignature(Buffer.from(bytes))) {
    throw new Error("Invalid moderation image");
  }
  const data = await sharp(bytes, { pages: 1, limitInputPixels: COVER_MAX_PIXELS, failOn: "warning" })
    .autoOrient()
    .resize(768, 768, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  return { type: "image", data, mediaType: "image/png" };
}

async function fetchGiphyImage(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal, redirect: "error", cache: "no-store", credentials: "omit" });
  const length = response.headers.get("content-length");
  if (!response.ok || !response.body || (length !== null && (!/^\d+$/.test(length) || Number(length) > maxGifBytes))) {
    void response.body?.cancel().catch(() => undefined);
    if (response.status === 404 || response.status === 410) return null;
    throw new Error("GIPHY image unavailable");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxGifBytes) {
        void reader.cancel().catch(() => undefined);
        throw new Error("GIPHY image exceeds size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, size);
  if (!hasRasterSignature(bytes)) throw new Error("Invalid GIPHY image");
  return bytes;
}

export async function fetchGiphyStill(gif: Pick<GifAttachment, "id" | "url">): Promise<Uint8Array> {
  const url = URL.parse(gif.url);
  if (!url || url.protocol !== "https:" || !giphyHost.test(url.hostname)
    || url.username || url.password || url.port || !giphyId.test(gif.id)) {
    throw new Error("Invalid GIPHY image URL");
  }
  const path = giphyPath.exec(url.pathname);
  if (!path || path[1] !== gif.id) throw new Error("Invalid GIPHY image path");

  // Use the same GIF ID as the displayed asset and omit user-supplied query parameters.
  const media = "/media/" + gif.id + "/";
  const signal = AbortSignal.timeout(5_000);
  const still = await fetchGiphyImage(new URL(media + "giphy_s.gif", url.origin), signal);
  if (still) return still;
  if (path[2] !== "giphy_s") {
    const rendition = await fetchGiphyImage(new URL(media + path[2] + ".gif", url.origin), signal);
    if (rendition) return rendition;
  }
  throw new Error("GIPHY image unavailable");
}
