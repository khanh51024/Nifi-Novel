import "server-only"

import { notFound, redirect } from "next/navigation"

import type { ErrorCode } from "@/lib/contracts"
import { uuidSchema } from "@/lib/schemas/common"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { getActor, type Actor } from "@/server/auth/get-actor"
import { toApiProblem } from "@/server/http/errors"

export interface StudioNovelInfo {
  id: string
  slug: string
  title: string
  sourceLang: "en" | "zh" | "vi"
  uploaderId: string | null
}

export type StudioPageContext =
  | { kind: "forbidden"; novelSlug: string }
  | {
      kind: "authorized"
      actor: Actor
      novel: StudioNovelInfo
      needsMfaBanner: boolean
      mfaHref: string
    }

export async function resolveStudioNovelContext(
  rawId: string,
  currentPath: string
): Promise<StudioPageContext> {
  const parsedId = uuidSchema.safeParse(rawId)
  if (!parsedId.success) {
    notFound()
  }

  const actor = await getActor()
  if (!actor) {
    redirect(`/dang-nhap?next=${encodeURIComponent(currentPath)}`)
  }

  const supabase = await createServerSupabaseClient({ readOnly: true })
  const { data: novelRow, error } = await supabase
    .from("novels")
    .select("id, slug, title, source_lang, uploader_id")
    .eq("id", parsedId.data)
    .is("deleted_at", null)
    .maybeSingle()

  if (error) {
    throw error
  }
  if (!novelRow) {
    notFound()
  }

  const isOwner = novelRow.uploader_id === actor.userId
  const isStaff =
    actor.roles.includes("moderator") || actor.roles.includes("admin")

  if (!isOwner && !isStaff) {
    return {
      kind: "forbidden",
      novelSlug: novelRow.slug,
    }
  }

  const needsMfaBanner = isStaff && !isOwner && actor.aal !== "aal2"

  return {
    kind: "authorized",
    actor,
    novel: {
      id: novelRow.id,
      slug: novelRow.slug,
      title: novelRow.title,
      sourceLang: novelRow.source_lang as "en" | "zh" | "vi",
      uploaderId: novelRow.uploader_id,
    },
    needsMfaBanner,
    mfaHref: `/xac-minh-mfa?next=${encodeURIComponent(currentPath)}`,
  }
}

function kindToErrorCode(kind: ReturnType<typeof toApiProblem>["kind"]): ErrorCode {
  switch (kind) {
    case "MFA_REQUIRED":
    case "ACCOUNT_BANNED":
    case "NOT_FOUND":
    case "FORBIDDEN":
      return "FORBIDDEN"
    case "CONFLICT":
      return "VALIDATION_FAILED"
    default:
      return kind
  }
}

export function mapStudioServerError(error: unknown): {
  code: string
  message: string
} {
  const problem = toApiProblem(error)
  return {
    code: kindToErrorCode(problem.kind),
    message: problem.options.detail ?? problem.message,
  }
}
