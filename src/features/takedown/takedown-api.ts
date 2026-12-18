"use client"

import { t } from "@/components/i18n/t"
import {
  StudioNovelsApiError,
  studioNovelsRequest,
} from "@/features/studio/novels/studio-novels-api"
import {
  takedownCreatedSchema,
  type TakedownCreated,
} from "@/lib/contracts/takedown"
import {
  takedownInputSchema,
  type TakedownInput,
} from "@/lib/schemas/takedown"

export { StudioNovelsApiError as TakedownApiError }

export async function submitTakedownRequest(
  input: TakedownInput
): Promise<TakedownCreated> {
  const payload = takedownInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>("/api/v1/takedown-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    fallbackError: t("takedown.errors.generic"),
  })
  return takedownCreatedSchema.parse(raw)
}
