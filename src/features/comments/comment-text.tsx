import * as React from "react"

export type CommentTextSegment =
  | { kind: "text"; value: string }
  | { kind: "link"; value: string; href: string }

const URL_CANDIDATE_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi
const TRAILING_PUNCT_RE = /[.,!?;:'"]+$/

function trimTrailingPunctuation(raw: string): {
  urlPart: string
  trailing: string
} {
  let urlPart = raw
  let trailing = ""

  while (urlPart.length > 0) {
    const punctMatch = TRAILING_PUNCT_RE.exec(urlPart)
    if (punctMatch) {
      trailing = punctMatch[0] + trailing
      urlPart = urlPart.slice(0, urlPart.length - punctMatch[0].length)
      continue
    }

    if (urlPart.endsWith(")")) {
      const openCount = (urlPart.match(/\(/g) ?? []).length
      const closeCount = (urlPart.match(/\)/g) ?? []).length
      if (closeCount > openCount) {
        trailing = ")" + trailing
        urlPart = urlPart.slice(0, -1)
        continue
      }
    }
    break
  }

  return { urlPart, trailing }
}

function isSafeHttpUrl(candidate: string): string | null {
  if (!URL.canParse(candidate)) return null
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

/**
 * Splits plain text into plain text nodes and validated http/https links.
 * Never parses HTML; `<script>` or markup strings remain plain text.
 */
export function splitCommentTextLinks(text: string): CommentTextSegment[] {
  const segments: CommentTextSegment[] = []
  let lastIndex = 0
  URL_CANDIDATE_RE.lastIndex = 0

  let match: RegExpExecArray | null
  while ((match = URL_CANDIDATE_RE.exec(text)) !== null) {
    const start = match.index
    const raw = match[0]
    if (start > lastIndex) {
      segments.push({ kind: "text", value: text.slice(lastIndex, start) })
    }

    const { urlPart, trailing } = trimTrailingPunctuation(raw)
    const safeHref = isSafeHttpUrl(urlPart)
    if (safeHref) {
      segments.push({ kind: "link", value: urlPart, href: safeHref })
      if (trailing) {
        segments.push({ kind: "text", value: trailing })
      }
    } else {
      segments.push({ kind: "text", value: raw })
    }

    lastIndex = start + raw.length
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", value: text.slice(lastIndex) })
  }

  return segments
}

export interface CommentTextProps {
  text: string
  className?: string
}

export function CommentText({ text, className }: CommentTextProps) {
  const segments = React.useMemo(() => splitCommentTextLinks(text), [text])

  return (
    <p className={className ?? "whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground"}>
      {segments.map((segment, index) =>
        segment.kind === "link" ? (
          <a
            key={`${index}-${segment.href}`}
            href={segment.href}
            target="_blank"
            rel="nofollow ugc noopener noreferrer"
            className="break-all text-primary underline underline-offset-2 transition-opacity hover:opacity-85"
          >
            {segment.value}
          </a>
        ) : (
          <React.Fragment key={index}>{segment.value}</React.Fragment>
        )
      )}
    </p>
  )
}
