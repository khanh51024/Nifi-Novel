import { expect, it } from "vitest";
import { z } from "zod";
import { encodeNdjson, parseNdjsonStream } from "@/lib/utils/ndjson";

function streamBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
}

it("reads UTF-8 across byte chunks, skips blank lines and accepts a final line without LF", async () => {
  const bytes = new TextEncoder().encode('\r\n{"text":"Tiếng Việt 🌱"}\r\n  \n{"text":"中文"}');
  const schema = z.object({ text: z.string() });
  await expect(Array.fromAsync(parseNdjsonStream(streamBytes(bytes), schema))).resolves.toEqual([
    { text: "Tiếng Việt 🌱" }, { text: "中文" },
  ]);
  expect(new TextDecoder().decode(encodeNdjson({ text: "a\nb" }))).toBe('{"text":"a\\nb"}\n');
});

it.each(["{", "42"])("reports the physical line number for invalid JSON or schema data", async (badLine) => {
  const bytes = new TextEncoder().encode(`"ok"\n\n${badLine}\n`);
  const stream = streamBytes(bytes);
  await expect(Array.fromAsync(parseNdjsonStream(stream, z.string()))).rejects.toThrow("line 3");
  expect(stream.locked).toBe(false);
});
