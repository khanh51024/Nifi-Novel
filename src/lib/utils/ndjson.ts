import type { ZodType } from "zod";

export function encodeNdjson(value: unknown): Uint8Array {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError("NDJSON requires a JSON value");
  return new TextEncoder().encode(json + "\n");
}

export async function* parseNdjsonStream<T>(
  stream: ReadableStream<Uint8Array>,
  schema: ZodType<T>,
): AsyncGenerator<T> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let line = "";
  let lineNumber = 1;
  let finished = false;

  function decode(bytes: Uint8Array, streaming: boolean) {
    try {
      line += decoder.decode(bytes, { stream: streaming });
    } catch (cause) {
      throw new Error(`Invalid NDJSON at line ${lineNumber}`, { cause });
    }
  }

  function parseLine() {
    try {
      return schema.parse(JSON.parse(line));
    } catch (cause) {
      throw new Error(`Invalid NDJSON at line ${lineNumber}`, { cause });
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        decode(new Uint8Array(), false);
        if (line.trim()) yield parseLine();
        return;
      }
      let start = 0;
      for (let end = value.indexOf(10); end !== -1; end = value.indexOf(10, start)) {
        decode(value.subarray(start, end), false);
        if (line.trim()) yield parseLine();
        line = "";
        lineNumber++;
        start = end + 1;
      }
      decode(value.subarray(start), true);
    }
  } finally {
    try {
      if (!finished) await reader.cancel().catch(() => undefined);
    } finally {
      reader.releaseLock();
    }
  }
}
