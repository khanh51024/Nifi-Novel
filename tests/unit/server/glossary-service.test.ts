import { describe, expect, it } from "vitest";
import { decodeGlossaryCursor, pageByCreation, parseTermsCsv } from "@/server/services/glossary";

const header = "source_term,target_term,term_type,aliases,priority,note";

describe("glossary CSV", () => {
  it("normalizes Unicode and reads BOM, escaped quotes, aliases and multiline fields", () => {
    const data = parseTermsCsv(`\uFEFF${header}\r\nNguo\u031b\u031b,\"Bản, dịch\",person,\"GD|BH\",80,\"dòng 1\r\ndòng \"\"2\"\"\"\r\n`);
    expect(data).toEqual({
      rows: [{
        line: 2, sourceTerm: "Nguo\u031b\u031b".normalize("NFC"), targetTerm: "Bản, dịch",
        termType: "person", aliases: ["GD", "BH"], priority: 80, note: 'dòng 1\ndòng "2"',
      }],
      errors: [],
    });
  });

  it("reports physical lines after multiline records and recovers from an unterminated field", () => {
    const data = parseTermsCsv(`${header}\na,b,,,,\"dòng 1\ndòng 2\"\ninvalid\n\"unclosed\nc,d,,,,\n`);
    expect(data.rows.map(({ line }) => line)).toEqual([2, 6]);
    expect(data.errors.map(({ line }) => line)).toEqual([4, 5]);
  });

  it("recovers a quoted row after a malformed multiline field", () => {
    const data = parseTermsCsv(`${header}\n"unclosed\n"quoted",translated,,,,\n`);
    expect(data.rows.map(({ line }) => line)).toEqual([3]);
    expect(data.errors.map(({ line }) => line)).toEqual([2]);
  });

  it("rejects formula-prefixed cells and individual aliases while keeping valid rows", () => {
    const data = parseTermsCsv(`${header}\na,=cmd,,,,\nb,c,,alias| @bad,,\nd,e,,,,\n`);
    expect(data.rows.map(({ line }) => line)).toEqual([4]);
    expect(data.errors.map(({ line }) => line)).toEqual([2, 3]);
  });

  it("rejects more than 1000 data records", () => {
    expect(() => parseTermsCsv(`${header}\n${"a,b,,,,\n".repeat(1001)}`))
      .toThrow(expect.objectContaining({ kind: "VALIDATION_FAILED" }));
  });
});

it("retains the sub-millisecond timestamp of the final included record in the keyset", () => {
  const records = [
    { id: "a1000000-0000-4000-8000-000000000001", createdAt: "2026-12-08T09:00:00.001235+00:00" },
    { id: "a1000000-0000-4000-8000-000000000002", createdAt: "2026-12-08T09:00:00.001234+00:00" },
  ];
  const page = pageByCreation(records, 1);
  expect(page.items).toEqual(records.slice(0, 1));
  expect(decodeGlossaryCursor(page.nextCursor ?? undefined)).toEqual(records[0]);
});
