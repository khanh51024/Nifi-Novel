"use client"

import "@/components/i18n/register-studio"

import { t } from "@/components/i18n/t"
import {
  authorRequestSchema,
  myAuthorRequestSchema,
  type AuthorRequest,
  type MyAuthorRequest,
} from "@/lib/contracts/takedown"
import {
  authorRequestInputSchema,
  type AuthorRequestInput,
} from "@/lib/schemas/takedown"
import { studioNovelsRequest } from "@/features/studio/novels/studio-novels-api"

export const authorRequestQueryKeys = {
  mine: ["me", "author-request"] as const,
}

export async function getMyAuthorRequest(): Promise<MyAuthorRequest> {
  const raw = await studioNovelsRequest<unknown>("/api/v1/me/author-request", {
    fallbackError: t("studio.authorRequest.errorTitle"),
  })
  return myAuthorRequestSchema.parse(raw)
}

export async function submitAuthorRequest(
  input: AuthorRequestInput
): Promise<AuthorRequest> {
  const payload = authorRequestInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>("/api/v1/me/author-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return authorRequestSchema.parse(raw)
}
