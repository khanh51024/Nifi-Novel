export const MAX_PARAGRAPH_DIFF_CELLS = 4_000_000

export type ParagraphDiffEntry =
  | { kind: "equal"; text: string; beforeIndex: number; afterIndex: number }
  | { kind: "added"; text: string; afterIndex: number }
  | { kind: "removed"; text: string; beforeIndex: number }
  | {
      kind: "modified"
      before: string
      after: string
      beforeIndex: number
      afterIndex: number
    }

export interface ParagraphDiffResult {
  fallback: boolean
  entries: ParagraphDiffEntry[]
  beforeParagraphs: string[]
  afterParagraphs: string[]
  stats: {
    added: number
    removed: number
    modified: number
    unchanged: number
  }
}

export function splitParagraphs(text: string | null | undefined): string[] {
  if (!text) return []
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
}

type RawOp =
  | { kind: "equal"; text: string; beforeIndex: number; afterIndex: number }
  | { kind: "removed"; text: string; beforeIndex: number }
  | { kind: "added"; text: string; afterIndex: number }

function mergeModifiedRuns(ops: RawOp[]): ParagraphDiffEntry[] {
  const entries: ParagraphDiffEntry[] = []
  let idx = 0

  while (idx < ops.length) {
    const current = ops[idx]
    if (current.kind === "equal") {
      entries.push(current)
      idx += 1
      continue
    }

    const removedRun: Array<Extract<RawOp, { kind: "removed" }>> = []
    const addedRun: Array<Extract<RawOp, { kind: "added" }>> = []

    while (idx < ops.length && ops[idx].kind !== "equal") {
      const op = ops[idx]
      if (op.kind === "removed") {
        removedRun.push(op)
      } else if (op.kind === "added") {
        addedRun.push(op)
      }
      idx += 1
    }

    const pairedCount = Math.min(removedRun.length, addedRun.length)
    for (let pairIdx = 0; pairIdx < pairedCount; pairIdx += 1) {
      const rem = removedRun[pairIdx]
      const add = addedRun[pairIdx]
      entries.push({
        kind: "modified",
        before: rem.text,
        after: add.text,
        beforeIndex: rem.beforeIndex,
        afterIndex: add.afterIndex,
      })
    }

    for (let remIdx = pairedCount; remIdx < removedRun.length; remIdx += 1) {
      entries.push(removedRun[remIdx])
    }

    for (let addIdx = pairedCount; addIdx < addedRun.length; addIdx += 1) {
      entries.push(addedRun[addIdx])
    }
  }

  return entries
}

export function computeParagraphDiff(
  beforeText: string | null | undefined,
  afterText: string | null | undefined,
  maxCells: number = MAX_PARAGRAPH_DIFF_CELLS
): ParagraphDiffResult {
  const before = splitParagraphs(beforeText)
  const after = splitParagraphs(afterText)

  // Trim identical prefix and suffix to shrink the LCS table on typical edits.
  let prefix = 0
  const maxPrefix = Math.min(before.length, after.length)
  while (prefix < maxPrefix && before[prefix] === after[prefix]) {
    prefix += 1
  }

  let suffix = 0
  const maxSuffix = Math.min(before.length - prefix, after.length - prefix)
  while (
    suffix < maxSuffix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const midBefore = before.slice(prefix, before.length - suffix)
  const midAfter = after.slice(prefix, after.length - suffix)
  const m = midBefore.length
  const n = midAfter.length

  if (m * n > maxCells) {
    return {
      fallback: true,
      entries: [],
      beforeParagraphs: before,
      afterParagraphs: after,
      stats: {
        added: 0,
        removed: 0,
        modified: 0,
        unchanged: prefix + suffix,
      },
    }
  }

  const ops: RawOp[] = []

  for (let i = 0; i < prefix; i += 1) {
    ops.push({
      kind: "equal",
      text: before[i],
      beforeIndex: i,
      afterIndex: i,
    })
  }

  if (m === 0) {
    for (let j = 0; j < n; j += 1) {
      ops.push({
        kind: "added",
        text: midAfter[j],
        afterIndex: prefix + j,
      })
    }
  } else if (n === 0) {
    for (let i = 0; i < m; i += 1) {
      ops.push({
        kind: "removed",
        text: midBefore[i],
        beforeIndex: prefix + i,
      })
    }
  } else {
    const stride = n + 1
    const dp = new Uint32Array((m + 1) * stride)

    for (let i = m - 1; i >= 0; i -= 1) {
      const rowOffset = i * stride
      const nextRowOffset = (i + 1) * stride
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midBefore[i] === midAfter[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1
        } else {
          const down = dp[nextRowOffset + j]
          const right = dp[rowOffset + j + 1]
          dp[rowOffset + j] = down >= right ? down : right
        }
      }
    }

    let i = 0
    let j = 0
    while (i < m && j < n) {
      if (midBefore[i] === midAfter[j]) {
        ops.push({
          kind: "equal",
          text: midBefore[i],
          beforeIndex: prefix + i,
          afterIndex: prefix + j,
        })
        i += 1
        j += 1
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        ops.push({
          kind: "removed",
          text: midBefore[i],
          beforeIndex: prefix + i,
        })
        i += 1
      } else {
        ops.push({
          kind: "added",
          text: midAfter[j],
          afterIndex: prefix + j,
        })
        j += 1
      }
    }

    while (i < m) {
      ops.push({
        kind: "removed",
        text: midBefore[i],
        beforeIndex: prefix + i,
      })
      i += 1
    }

    while (j < n) {
      ops.push({
        kind: "added",
        text: midAfter[j],
        afterIndex: prefix + j,
      })
      j += 1
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    const beforeIndex = before.length - suffix + k
    const afterIndex = after.length - suffix + k
    ops.push({
      kind: "equal",
      text: before[beforeIndex],
      beforeIndex,
      afterIndex,
    })
  }

  const entries = mergeModifiedRuns(ops)
  const stats = {
    added: 0,
    removed: 0,
    modified: 0,
    unchanged: 0,
  }

  for (const entry of entries) {
    if (entry.kind === "added") stats.added += 1
    else if (entry.kind === "removed") stats.removed += 1
    else if (entry.kind === "modified") stats.modified += 1
    else stats.unchanged += 1
  }

  return {
    fallback: false,
    entries,
    beforeParagraphs: before,
    afterParagraphs: after,
    stats,
  }
}
