"use client"

import "@/components/i18n/register-admin"

import { z } from "zod"

import { t } from "@/components/i18n/t"
import {
  AdminApiError,
  formatAdminProblem,
  parseAdminProblem,
} from "@/features/admin/shared/admin-api"
import {
  adminConfigEntrySchema,
  adminConfigSchema,
  adminGenreSchema,
  adminStickerSchema,
  bannedTermMatchTypeSchema,
  bannedTermSchema,
  type AdminConfig,
  type AdminConfigEntry,
  type AdminGenre,
  type AdminSticker,
  type BannedTerm,
} from "@/lib/contracts/admin"
import {
  bannedTermInputSchema,
  configUpdateInputSchema,
  genreInputSchema,
  genreUpdateSchema,
  stickerUpdateSchema,
  stickerUploadSchema,
  type ConfigUpdateInput,
  type GenreInput,
  type GenreUpdate,
  type StickerUpdate,
  type StickerUpload,
} from "@/lib/schemas/admin"

export type BannedTermMatchType = z.infer<typeof bannedTermMatchTypeSchema>

export interface BannedTermSaveInput {
  term: string
  level: "block" | "review"
  matchType?: BannedTermMatchType
}

export const ADMIN_CONFIG_QUERY_KEYS = {
  config: ["admin", "config"] as const,
  genres: ["admin", "genres"] as const,
  stickers: ["admin", "stickers"] as const,
  bannedTerms: ["admin", "banned-terms"] as const,
}

async function requestConfigApi<T>(
  input: string,
  init: RequestInit & { fallbackError: string },
  parse: (raw: unknown) => T
): Promise<T> {
  const { fallbackError, headers, ...rest } = init
  let response: Response

  try {
    response = await fetch(input, {
      ...rest,
      credentials: "same-origin",
      headers,
    })
  } catch {
    throw new AdminApiError(
      { status: 0, code: "NETWORK" },
      t("admin.errors.network")
    )
  }

  if (!response.ok) {
    const problem = await parseAdminProblem(response, fallbackError)
    const message = formatAdminProblem(problem, fallbackError)
    throw new AdminApiError(problem, message)
  }

  if (response.status === 204) {
    return parse(undefined)
  }

  const raw: unknown = await response.json()
  return parse(raw)
}

export async function fetchAdminConfig(
  signal?: AbortSignal
): Promise<AdminConfig> {
  return requestConfigApi(
    "/api/v1/admin/config",
    {
      method: "GET",
      signal,
      fallbackError: t("admin.errors.loadConfig"),
    },
    (raw) => adminConfigSchema.parse(raw)
  )
}

export async function updateAdminConfig(
  input: ConfigUpdateInput
): Promise<AdminConfigEntry> {
  const payload = configUpdateInputSchema.parse(input)
  return requestConfigApi(
    "/api/v1/admin/config",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveConfig"),
    },
    (raw) => adminConfigEntrySchema.parse(raw)
  )
}

const adminGenreListSchema = z.array(adminGenreSchema)

export async function fetchAdminGenres(
  signal?: AbortSignal
): Promise<AdminGenre[]> {
  return requestConfigApi(
    "/api/v1/admin/genres",
    {
      method: "GET",
      signal,
      fallbackError: t("admin.errors.loadGenres"),
    },
    (raw) => adminGenreListSchema.parse(raw)
  )
}

export async function createAdminGenre(input: GenreInput): Promise<AdminGenre> {
  const payload = genreInputSchema.parse(input)
  return requestConfigApi(
    "/api/v1/admin/genres",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveGenre"),
    },
    (raw) => adminGenreSchema.parse(raw)
  )
}

export async function updateAdminGenre(
  id: number,
  patch: GenreUpdate
): Promise<AdminGenre> {
  const payload = genreUpdateSchema.parse(patch)
  return requestConfigApi(
    `/api/v1/admin/genres/${encodeURIComponent(String(id))}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveGenre"),
    },
    (raw) => adminGenreSchema.parse(raw)
  )
}

export async function deleteAdminGenre(id: number): Promise<void> {
  await requestConfigApi(
    `/api/v1/admin/genres/${encodeURIComponent(String(id))}`,
    {
      method: "DELETE",
      fallbackError: t("admin.errors.deleteGenre"),
    },
    () => undefined
  )
}

const adminStickerListSchema = z.array(adminStickerSchema)

export async function fetchAdminStickers(
  signal?: AbortSignal
): Promise<AdminSticker[]> {
  return requestConfigApi(
    "/api/v1/admin/stickers",
    {
      method: "GET",
      signal,
      fallbackError: t("admin.errors.loadStickers"),
    },
    (raw) => adminStickerListSchema.parse(raw)
  )
}

export async function uploadAdminSticker(
  input: StickerUpload
): Promise<AdminSticker> {
  const parsed = stickerUploadSchema.parse(input)
  const formData = new FormData()
  formData.set("pack", parsed.pack)
  formData.set("name", parsed.name)
  formData.set("file", parsed.file)

  return requestConfigApi(
    "/api/v1/admin/stickers",
    {
      method: "POST",
      body: formData,
      fallbackError: t("admin.errors.uploadSticker"),
    },
    (raw) => adminStickerSchema.parse(raw)
  )
}

export async function updateAdminSticker(
  id: number,
  patch: StickerUpdate
): Promise<AdminSticker> {
  const payload = stickerUpdateSchema.parse(patch)
  return requestConfigApi(
    `/api/v1/admin/stickers/${encodeURIComponent(String(id))}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.updateSticker"),
    },
    (raw) => adminStickerSchema.parse(raw)
  )
}

export async function deleteAdminSticker(id: number): Promise<void> {
  await requestConfigApi(
    `/api/v1/admin/stickers/${encodeURIComponent(String(id))}`,
    {
      method: "DELETE",
      fallbackError: t("admin.errors.deleteSticker"),
    },
    () => undefined
  )
}

const bannedTermListSchema = z.array(bannedTermSchema)

function prepareBannedTermPayload(input: BannedTermSaveInput) {
  const base = bannedTermInputSchema.parse({
    term: input.term,
    level: input.level,
  })
  const matchType =
    input.matchType !== undefined
      ? bannedTermMatchTypeSchema.parse(input.matchType)
      : undefined
  return matchType !== undefined ? { ...base, matchType } : base
}

export async function fetchAdminBannedTerms(
  signal?: AbortSignal
): Promise<BannedTerm[]> {
  return requestConfigApi(
    "/api/v1/admin/banned-terms",
    {
      method: "GET",
      signal,
      fallbackError: t("admin.errors.loadBannedTerms"),
    },
    (raw) => bannedTermListSchema.parse(raw)
  )
}

export async function createAdminBannedTerm(
  input: BannedTermSaveInput
): Promise<BannedTerm> {
  const payload = prepareBannedTermPayload(input)
  return requestConfigApi(
    "/api/v1/admin/banned-terms",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveBannedTerm"),
    },
    (raw) => bannedTermSchema.parse(raw)
  )
}

export async function updateAdminBannedTerm(
  id: number,
  input: BannedTermSaveInput
): Promise<BannedTerm> {
  const payload = prepareBannedTermPayload(input)
  return requestConfigApi(
    `/api/v1/admin/banned-terms/${encodeURIComponent(String(id))}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveBannedTerm"),
    },
    (raw) => bannedTermSchema.parse(raw)
  )
}

export async function deleteAdminBannedTerm(id: number): Promise<void> {
  await requestConfigApi(
    `/api/v1/admin/banned-terms/${encodeURIComponent(String(id))}`,
    {
      method: "DELETE",
      fallbackError: t("admin.errors.deleteBannedTerm"),
    },
    () => undefined
  )
}
