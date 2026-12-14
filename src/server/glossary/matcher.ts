import "server-only";

export type Term = {
  source: string;
  target: string;
  aliases: string[];
  priority: number;
  scope: "novel" | "genre" | "global";
};

type Pattern = { term: Term; source: string; length: number };
type Node = { edges: Map<string, number>; failure: number; outputs: Pattern[] };
export type TermMatch = { term: Term; source: string };
const scopeRank = { novel: 2, genre: 1, global: 0 };
const latinWord = /[\p{Script=Latin}\p{N}_]/u;

export function createGlossaryMatcher(terms: Term[], normalize: (text: string) => string) {
  const nodes: Node[] = [{ edges: new Map(), failure: 0, outputs: [] }];
  const preferred = new Map<string, Pattern>();
  for (const term of terms) {
    for (const source of [term.source, ...term.aliases]) {
      const key = normalize(source).toLowerCase().trim();
      if (!key) continue;
      const existing = preferred.get(key)?.term;
      if (existing && (scopeRank[existing.scope] > scopeRank[term.scope] ||
        (existing.scope === term.scope && existing.priority >= term.priority))) continue;
      preferred.set(key, { term, source: normalize(source).trim(), length: [...key].length });
    }
  }

  for (const [key, pattern] of preferred) {
    let index = 0;
    for (const ch of key) {
      let edge = nodes[index].edges.get(ch);
      if (edge === undefined) {
        edge = nodes.length;
        nodes[index].edges.set(ch, edge);
        nodes.push({ edges: new Map(), failure: 0, outputs: [] });
      }
      index = edge;
    }
    nodes[index].outputs.push(pattern);
  }

  function next(index: number, ch: string): number {
    while (index && !nodes[index].edges.has(ch)) index = nodes[index].failure;
    return nodes[index].edges.get(ch) ?? 0;
  }

  const queue = [...nodes[0].edges.values()];
  for (let i = 0; i < queue.length; i++) {
    const node = nodes[queue[i]];
    for (const [ch, edge] of node.edges) {
      const child = nodes[edge];
      child.failure = next(node.failure, ch);
      child.outputs.push(...nodes[child.failure].outputs);
      queue.push(edge);
    }
  }

  return (text: string): TermMatch[] => {
    const chars = [...normalize(text).toLowerCase()];
    const bestAt = new Map<number, Pattern>();
    let node = 0;
    for (let end = 0; end < chars.length; end++) {
      node = next(node, chars[end]);
      for (const pattern of nodes[node].outputs) {
        const start = end - pattern.length + 1;
        if ((start > 0 && latinWord.test(chars[start - 1]) && latinWord.test(chars[start])) ||
          (end + 1 < chars.length && latinWord.test(chars[end]) && latinWord.test(chars[end + 1]))) continue;
        const best = bestAt.get(start);
        if (!best || pattern.length > best.length ||
          (pattern.length === best.length && pattern.term.priority > best.term.priority)) bestAt.set(start, pattern);
      }
    }
    const matches = new Map<string, TermMatch>();
    for (let index = 0; index < chars.length;) {
      const match = bestAt.get(index);
      if (!match) {
        index++;
        continue;
      }
      matches.set(match.source, { term: match.term, source: match.source });
      index += match.length;
    }
    return [...matches.values()];
  };
}

export type GlossaryMatcher = ReturnType<typeof createGlossaryMatcher>;
