"use client"

import { gifAttachmentSchema, type GifAttachment } from "@/lib/contracts/community"

const GIPHY_API_BASE = "https://api.giphy.com/v1/gifs"
const GIPHY_MEDIA_URL_RE = /^https:\/\/media[0-9]*\.giphy\.com\//

export class GiphyUnavailableError extends Error {
  constructor(message = "GIPHY is unavailable") {
    super(message)
    this.name = "GiphyUnavailableError"
  }
}

export interface GiphyGifOption {
  id: string
  title: string
  previewUrl: string
  previewWidth: number
  previewHeight: number
  attachment: GifAttachment
}

interface RawGiphyRendition {
  url?: unknown
  width?: unknown
  height?: unknown
}

interface RawGiphyItem {
  id?: unknown
  title?: unknown
  images?: {
    fixed_width_small?: RawGiphyRendition
    fixed_width?: RawGiphyRendition
    fixed_height?: RawGiphyRendition
    downsized?: RawGiphyRendition
    original?: RawGiphyRendition
  }
}

export function getGiphyApiKey(): string {
  return process.env.NEXT_PUBLIC_GIPHY_KEY?.trim() ?? ""
}

export function isGiphyConfigured(): boolean {
  return getGiphyApiKey().length > 0
}

function parseDimension(value: unknown): number | null {
  const num = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(num)) return null
  const rounded = Math.round(num)
  if (rounded < 1 || rounded > 2000) return null
  return rounded
}

function parseSafeMediaUrl(value: unknown): string | null {
  if (typeof value !== "string" || !GIPHY_MEDIA_URL_RE.test(value)) {
    return null
  }
  return value
}

function toGifOption(item: RawGiphyItem): GiphyGifOption | null {
  if (typeof item.id !== "string" || !item.images) return null

  const previewCandidate = item.images.fixed_width_small ?? item.images.fixed_width
  const attachmentCandidate =
    item.images.fixed_height ??
    item.images.downsized ??
    item.images.fixed_width ??
    item.images.original

  if (!attachmentCandidate) return null

  const attachmentUrl = parseSafeMediaUrl(attachmentCandidate.url)
  const attachmentWidth = parseDimension(attachmentCandidate.width)
  const attachmentHeight = parseDimension(attachmentCandidate.height)
  if (!attachmentUrl || !attachmentWidth || !attachmentHeight) {
    return null
  }

  const parsedAttachment = gifAttachmentSchema.safeParse({
    provider: "giphy",
    id: item.id,
    url: attachmentUrl,
    width: attachmentWidth,
    height: attachmentHeight,
  })
  if (!parsedAttachment.success) {
    return null
  }

  const previewUrl =
    parseSafeMediaUrl(previewCandidate?.url) ?? parsedAttachment.data.url
  const previewWidth =
    parseDimension(previewCandidate?.width) ?? parsedAttachment.data.width
  const previewHeight =
    parseDimension(previewCandidate?.height) ?? parsedAttachment.data.height

  return {
    id: parsedAttachment.data.id,
    title:
      typeof item.title === "string" && item.title.trim().length > 0
        ? item.title.trim()
        : parsedAttachment.data.id,
    previewUrl,
    previewWidth,
    previewHeight,
    attachment: parsedAttachment.data,
  }
}

export async function fetchGiphyGifs(params: {
  query?: string
  limit?: number
  offset?: number
  signal?: AbortSignal
}): Promise<GiphyGifOption[]> {
  const apiKey = getGiphyApiKey()
  if (!apiKey) {
    throw new GiphyUnavailableError("Missing NEXT_PUBLIC_GIPHY_KEY")
  }

  const trimmedQuery = params.query?.trim() ?? ""
  const endpoint = trimmedQuery.length > 0 ? "search" : "trending"
  const search = new URLSearchParams({
    api_key: apiKey,
    limit: String(params.limit ?? 20),
    offset: String(params.offset ?? 0),
    rating: "pg-13",
  })
  if (trimmedQuery.length > 0) {
    search.set("q", trimmedQuery)
    search.set("lang", "vi")
  }

  let response: Response
  try {
    response = await fetch(`${GIPHY_API_BASE}/${endpoint}?${search.toString()}`, {
      method: "GET",
      signal: params.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error
    }
    throw new GiphyUnavailableError("GIPHY network error")
  }

  if (!response.ok) {
    throw new GiphyUnavailableError(`GIPHY returned HTTP ${response.status}`)
  }

  let json: unknown
  try {
    json = await response.json()
  } catch {
    throw new GiphyUnavailableError("Invalid GIPHY JSON response")
  }

  if (!json || typeof json !== "object") {
    throw new GiphyUnavailableError("Unexpected GIPHY payload")
  }

  const record = json as { meta?: { status?: unknown }; data?: unknown }
  if (typeof record.meta?.status === "number" && record.meta.status >= 400) {
    throw new GiphyUnavailableError(`GIPHY meta status ${record.meta.status}`)
  }

  if (!Array.isArray(record.data)) {
    return []
  }

  const results: GiphyGifOption[] = []
  for (const rawItem of record.data) {
    if (!rawItem || typeof rawItem !== "object") continue
    const mapped = toGifOption(rawItem as RawGiphyItem)
    if (mapped) results.push(mapped)
  }
  return results
}
