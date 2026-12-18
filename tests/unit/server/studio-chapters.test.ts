import { describe, expect, it } from "vitest";
import { readStudioChapterJson } from "@/server/services/studio-chapters";

describe("studio chapter JSON limits", () => {
  it("checks actual bytes before parsing even when the request has no content length", async () => {
    const tail = new TextEncoder().encode("x");
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(5 * 1024 * 1024));
        controller.enqueue(tail);
        controller.close();
      },
    });
    const init = { method: "POST", body: stream, duplex: "half" };
    const request = new Request("https://nifi.example", init);
    await expect(readStudioChapterJson(request)).rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
  });

  it("rejects malformed UTF-8 in a JSON string", async () => {
    const request = new Request("https://nifi.example", { method: "POST", body: Uint8Array.of(34, 0xc0, 34) });
    await expect(readStudioChapterJson(request)).rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
  });
});
