"use client"

import { t } from "@/components/i18n/t"
import {
  CommunityApiError,
  formatCommunityProblem,
  parseCommunityProblem,
} from "@/features/reports/problem"
import { reportCreatedSchema, type ReportCreated } from "@/lib/contracts/community"
import { reportInputSchema, type ReportInput } from "@/lib/schemas/community"

export async function submitReport(input: ReportInput): Promise<ReportCreated> {
  const payload = reportInputSchema.parse(input)

  let response: Response
  try {
    response = await fetch("/api/v1/reports", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    })
  } catch {
    const problem = { status: 0, code: "NETWORK" } as const
    throw new CommunityApiError(problem, t("errors.NETWORK"))
  }

  if (!response.ok) {
    const problem = await parseCommunityProblem(
      response,
      t("reports.errorFallback")
    )
    const message = formatCommunityProblem(problem, {
      conflictMessage: t("reports.duplicateError"),
    })
    throw new CommunityApiError(problem, message)
  }

  const raw: unknown = await response.json()
  return reportCreatedSchema.parse(raw)
}
