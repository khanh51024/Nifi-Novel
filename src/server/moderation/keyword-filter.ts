import "server-only";

import { z } from "zod";
import { getServiceClient } from "@/server/db/service-client";
import { createGlossaryMatcher } from "@/server/glossary/matcher";

const levelSchema = z.enum(["block", "review"]);
const termSchema = z.object({
  term: z.string().min(1),
  matchType: z.enum(["word", "substring"]),
  severity: levelSchema,
});
const matchSchema = z.object({ term: z.string(), severity: levelSchema });
type Match = z.infer<typeof matchSchema>;
type Term = z.infer<typeof termSchema>;
const levels = levelSchema.options;

function normalize(text: string, stripAccents: boolean) {
  const lower = text.normalize("NFC").toLowerCase();
  return stripAccents ? lower.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d") : lower;
}

export function compileKeywordFilter(terms: Term[], stripAccents = false) {
  const normalizer = (text: string) => normalize(text, stripAccents);
  const matchers = levels.map((severity) => {
    const words = terms.filter((entry) => entry.matchType === "word" && entry.severity === severity);
    const match = createGlossaryMatcher(words.map(({ term }) => ({
      source: term, target: term, aliases: [], priority: 0, scope: "novel",
    })), normalizer);
    return (text: string) => match(text).map(({ term }): Match => ({ term: term.target, severity }));
  });
  const substrings = terms.filter((entry) => entry.matchType === "substring")
    .map(({ term, severity }) => ({ term, severity, normalized: normalizer(term) }));

  return (text: string): Match[] => {
    const input = normalizer(text);
    return [
      ...matchers.flatMap((match) => match(input)),
      ...substrings.filter(({ normalized }) => normalized && input.includes(normalized))
        .map(({ term, severity }) => ({ term, severity })),
    ];
  };
}

const ruleSchema = z.object({ terms: z.array(termSchema), hasRegex: z.boolean() });
async function loadFilters() {
  const { data, error } = await getServiceClient().rpc("get_keyword_rules");
  if (error) throw error;
  const result = ruleSchema.safeParse(data);
  if (!result.success) throw new Error("Invalid keyword rules RPC response");
  const { terms, hasRegex } = result.data;
  return { exact: compileKeywordFilter(terms), folded: compileKeywordFilter(terms, true), hasRegex };
}

let cache: { expires: number; filters: ReturnType<typeof loadFilters> } | undefined;
function getFilters() {
  if (!cache || Date.now() >= cache.expires) {
    const filters = loadFilters();
    cache = { expires: Date.now() + 30_000, filters };
    void filters.catch(() => { if (cache?.filters === filters) cache = undefined; });
  }
  return cache.filters;
}

export async function filterKeywords(text: string, { stripAccents = false } = {}) {
  const filters = await getFilters();
  const matches = (stripAccents ? filters.folded : filters.exact)(text);
  // PostgreSQL owns regex syntax and validation for staff-configured patterns.
  if (filters.hasRegex) {
    const { data, error } = await getServiceClient().rpc("match_keyword_regex", { p_text: text.normalize("NFC") });
    if (error) throw error;
    const result = z.array(matchSchema).safeParse(data);
    if (!result.success) throw new Error("Invalid keyword matches RPC response");
    matches.push(...result.data);
  }
  return {
    blocked: matches.some(({ severity }) => severity === "block"),
    suspicious: matches.some(({ severity }) => severity === "review"),
    matches,
  };
}
