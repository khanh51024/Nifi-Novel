import "server-only";

import { z } from "zod";
import {
  glossaryTermCreatedSchema, glossaryTermSchema, novelGlossarySchema, termImportResultSchema,
  termProposeInputSchema, type TermDecisionInput, type TermProposeInput,
} from "@/lib/contracts/glossary";
import { glossaryCursorSchema, type TermListQuery } from "@/lib/schemas/glossary";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "@/server/http/errors";

const columns = ["source_term", "target_term", "term_type", "aliases", "priority", "note"];
const maxCsvKilobytes = 512;
const maxCsvBytes = maxCsvKilobytes * 1024;
const maxCsvRows = 2000;

export function parseDatabaseResult<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error("Invalid glossary or feedback RPC response");
  return result.data;
}

export function decodeGlossaryCursor(cursor?: string) {
  if (cursor === undefined) return null;
  try {
    if (cursor.length > 180) throw new Error();
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw new Error();
    return glossaryCursorSchema.parse(JSON.parse(bytes.toString("utf8")));
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

export function pageByCreation<T extends z.infer<typeof glossaryCursorSchema>>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor = last && rows.length > limit
    ? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id })).toString("base64url")
    : null;
  return { items, nextCursor };
}

export function readListQuery(request: Request) {
  const params = new URL(request.url).searchParams;
  const entries = [...params];
  if (new Set(params.keys()).size !== entries.length) throw new ApiProblem("VALIDATION_FAILED");
  return Object.fromEntries(entries);
}

export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => { throw new ApiProblem("VALIDATION_FAILED"); });
}

async function readRpc(name: string, args: Record<string, unknown>, actor: Actor | null) {
  const { data, error } = await getServiceClient().rpc(name, {
    ...args,
    p_actor: actor?.userId ?? null,
    p_staff_session: actor?.aal === "aal2",
  });
  if (error) throw error;
  return data;
}

export async function getNovelGlossary(slug: string, actor: Actor | null) {
  const data = await readRpc("get_novel_glossary", { p_slug: slug }, actor);
  return parseDatabaseResult(novelGlossarySchema, data);
}

export async function listTerms(id: string, query: TermListQuery, actor: Actor | null) {
  const after = decodeGlossaryCursor(query.cursor);
  const data = await readRpc("list_novel_terms", {
    p_glossary: id,
    p_status: query.status ?? null,
    p_after_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null,
    p_limit: query.limit + 1,
  }, actor);
  return pageByCreation(parseDatabaseResult(z.array(glossaryTermSchema), data), query.limit);
}

export async function proposeTerm(id: string, input: TermProposeInput, actor: Actor) {
  const data = await rpc("propose_term", {
    p_glossary: id,
    p_source: input.sourceTerm,
    p_target: input.targetTerm,
    p_type: input.termType,
    p_note: input.note ?? null,
    p_replaces: input.replacesTermId ?? null,
    p_aliases: input.aliases,
    p_priority: input.priority,
    p_staff_session: actor.aal === "aal2",
  }, actor);
  return parseDatabaseResult(glossaryTermCreatedSchema, data);
}

export async function decideTerm(id: string, input: TermDecisionInput, actor: Actor) {
  await rpc("decide_term", {
    p_term: id, p_approve: input.decision === "approved", p_note: input.note ?? null,
    p_staff_session: actor.aal === "aal2",
  }, actor);
}

export async function deleteTerm(id: string, actor: Actor) {
  await rpc("delete_term", { p_term: id, p_staff_session: actor.aal === "aal2" }, actor);
}

type CsvRecord = { line: number; cells: string[] | null };

function readCsvRecords(text: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let value = "";
  let state: "start" | "plain" | "quoted" | "closed" | "invalid" = "start";
  let line = 1;
  let recordLine = 1;
  let recordStart = 0;

  for (let index = 0; index <= text.length; index++) {
    const char = text[index];
    if (state === "quoted" && char !== undefined) {
      if (char === '"' && text[index + 1] === '"') {
        value += '"';
        index++;
      } else if (char === '"') {
        state = "closed";
      } else {
        value += char;
        if (char === "\n") line++;
      }
      continue;
    }
    if (char === "\n" || char === undefined) {
      if (state === "quoted" || state === "invalid") {
        records.push({ line: recordLine, cells: null });
        // A misplaced quote can swallow subsequent records. Retry their physical lines.
        const [, ...tail] = text.slice(recordStart, index).split("\n");
        tail.forEach((row, offset) => {
          if (row !== "") records.push({ line: recordLine + offset + 1, cells: readCsvRecords(row)[0]?.cells ?? null });
        });
      } else if (index > recordStart) {
        records.push({ line: recordLine, cells: [...cells, value] });
      }
      cells = [];
      value = "";
      state = "start";
      recordLine = ++line;
      recordStart = index + 1;
    } else if (state !== "invalid") {
      if (char === ",") {
        cells.push(value);
        value = "";
        state = "start";
      } else if (char === '"' && state === "start") {
        state = "quoted";
      } else if (char === '"' || state === "closed") {
        state = "invalid";
      } else {
        state = "plain";
        value += char;
      }
    }
  }
  return records;
}

export function parseTermsCsv(csv: string) {
  const records = readCsvRecords(csv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  const header = records.shift();
  if (header?.line !== 1 || header.cells?.length !== columns.length ||
      !columns.every((column, index) => column === header.cells?.[index]?.trim())) {
    throw new ApiProblem("VALIDATION_FAILED");
  }
  if (records.length > maxCsvRows) {
    throw new ApiProblem("VALIDATION_FAILED", {
      detail: `Tệp CSV vượt quá giới hạn ${maxCsvRows.toLocaleString("vi-VN")} dòng dữ liệu.`,
    });
  }

  const rows: (TermProposeInput & { line: number })[] = [];
  const errors: { line: number; message: string }[] = [];
  for (const { line, cells } of records) {
    if (!cells || cells.length !== columns.length) {
      errors.push({ line, message: "Dòng CSV sai định dạng hoặc số cột." });
      continue;
    }
    const [sourceTerm, targetTerm, termType, aliasCell, priority, note] = cells.map((cell) => cell.trim().normalize("NFC"));
    const aliases = aliasCell ? aliasCell.split("|").map((alias) => alias.trim()).filter(Boolean) : [];
    if ([sourceTerm, targetTerm, termType, priority, note, ...aliases].some((cell) => /^[=+@-]/u.test(cell))) {
      errors.push({ line, message: "Ô CSV bắt đầu bằng ký tự công thức." });
      continue;
    }
    const parsed = termProposeInputSchema.safeParse({
      sourceTerm, targetTerm, aliases,
      termType: termType || undefined,
      priority: priority ? (/^\d+$/u.test(priority) ? Number(priority) : NaN) : undefined,
      note: note || undefined,
    });
    if (!parsed.success || cells.some((cell) => cell.includes("\0"))) {
      errors.push({ line, message: "Thuật ngữ hoặc thuộc tính không hợp lệ." });
      continue;
    }
    rows.push({ line, ...parsed.data });
  }
  return { rows, errors };
}

async function readCsvBody(request: Request) {
  const tooLarge = () => new ApiProblem("VALIDATION_FAILED", {
    detail: `Tệp CSV vượt quá giới hạn ${maxCsvKilobytes} KB.`,
  });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/csv" ||
      !request.body) throw new ApiProblem("VALIDATION_FAILED");
  if (Number(request.headers.get("content-length")) > maxCsvBytes) throw tooLarge();

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let csv = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return csv + decoder.decode();
      size += value.byteLength;
      if (size > maxCsvBytes) throw tooLarge();
      csv += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error instanceof ApiProblem ? error : new ApiProblem("VALIDATION_FAILED");
  } finally {
    reader.releaseLock();
  }
}

export async function importTerms(id: string, request: Request, actor: Actor) {
  const { rows, errors } = parseTermsCsv(await readCsvBody(request));
  const data = await rpc("import_terms", {
    p_glossary: id, p_rows: rows, p_staff_session: actor.aal === "aal2",
  }, actor);
  const result = parseDatabaseResult(termImportResultSchema, data);
  return { ...result, errors: [...errors, ...result.errors].sort((a, b) => a.line - b.line) };
}
