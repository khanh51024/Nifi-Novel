import type { Metadata } from "next"

import { buildLegalMetadata } from "@/features/legal/legal-data"
import { LegalDocumentPage } from "@/features/legal/legal-document-page"

export const metadata: Metadata = buildLegalMetadata("privacy")

export default function PrivacyPage() {
  return <LegalDocumentPage docKey="privacy" />
}
