import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { COVER_MAX_BYTES } from "@/lib/contracts/studio";
import { CoverTooLarge, processCover, readCoverFile } from "@/server/services/covers";

function multipart(bytes: Uint8Array<ArrayBuffer>, filename = "cover.txt") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "text/plain" }), filename);
  return new Request("http://localhost/api/v1/novels/demo/cover", { method: "POST", body: form });
}

describe("novel covers", () => {
  it("rejects renamed text and an invalid PNG that matches the magic bytes", async () => {
    const text = await readCoverFile(multipart(new TextEncoder().encode("Not a PNG"), "fake.png"));
    const fake = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    await expect(processCover(text)).rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
    await expect(processCover(fake)).rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
  });

  it("rejects more than 25 million pixels even within the byte limit", async () => {
    const png = await sharp({ create: {
      width: 5_001, height: 5_000, channels: 3, background: "#103050",
    } }).png().toBuffer();
    expect(png.length).toBeLessThan(COVER_MAX_BYTES);
    await expect(processCover(png)).rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
  });

  it("normalizes a valid image to 600 by 900 WebP and removes metadata", async () => {
    const input = await sharp({ create: {
      width: 90, height: 60, channels: 3, background: "#210732",
    } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const bytes = await readCoverFile(multipart(new Uint8Array(input)));
    const output = await processCover(bytes);
    const metadata = await sharp(output).metadata();
    expect(metadata).toMatchObject({ width: 600, height: 900, format: "webp" });
    expect(metadata.orientation).toBeUndefined();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
  });

  it("enforces the file size from the multipart data, including the exact boundary", async () => {
    await expect(readCoverFile(multipart(new Uint8Array(COVER_MAX_BYTES)))).resolves.toHaveLength(COVER_MAX_BYTES);
    await expect(readCoverFile(multipart(new Uint8Array(COVER_MAX_BYTES + 1)))).rejects.toBeInstanceOf(CoverTooLarge);
  });

  it("rejects an oversized Content-Length without consuming the stream", async () => {
    const request = multipart(new Uint8Array());
    request.headers.set("content-length", String(COVER_MAX_BYTES + 64 * 1024));
    await expect(readCoverFile(request)).rejects.toBeInstanceOf(CoverTooLarge);
    expect(request.bodyUsed).toBe(false);
  });

  it("stops consuming an oversized stream without relying on its Content-Length", async () => {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(COVER_MAX_BYTES + 32 * 1024)); },
      cancel() { cancelled = true; },
    });
    const request = new Request("http://localhost/cover", {
      method: "POST", headers: { "content-type": "multipart/form-data; boundary=cover", "content-length": "1" },
      body, duplex: "half",
    } as RequestInit);
    await expect(readCoverFile(request)).rejects.toBeInstanceOf(CoverTooLarge);
    expect(cancelled).toBe(true);
  });
});
