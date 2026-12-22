import "@/components/i18n/register-legal"

import type { Metadata } from "next"

import { t, type MessageKey } from "@/components/i18n/t"

export type LegalDocKey = "terms" | "privacy" | "community" | "copyright"

export interface LegalSectionConfig {
  id: string
  titleKey: MessageKey
  bodyKey: MessageKey
}

export interface LegalDocumentConfig {
  key: LegalDocKey
  href: "/dieu-khoan" | "/quyen-rieng-tu" | "/huong-dan-cong-dong" | "/ban-quyen"
  navLabelKey: MessageKey
  metaTitleKey: MessageKey
  metaDescriptionKey: MessageKey
  titleKey: MessageKey
  subtitleKey: MessageKey
  showTakedownNote?: boolean
  sections: readonly LegalSectionConfig[]
}

// Nguồn tuyến đường UI-31: docs/design/06-giao-dien-component.txt §6.2;
// Chính sách pháp lý và gỡ nội dung: docs/design/02-chuc-nang-use-case.txt §2.3.18 F18.
export const LEGAL_DOCUMENTS: Record<LegalDocKey, LegalDocumentConfig> = {
  terms: {
    key: "terms",
    href: "/dieu-khoan",
    navLabelKey: "footer.terms",
    metaTitleKey: "legal.terms.metaTitle",
    metaDescriptionKey: "legal.terms.metaDescription",
    titleKey: "legal.terms.title",
    subtitleKey: "legal.terms.subtitle",
    sections: [
      {
        id: "muc-1",
        titleKey: "legal.terms.sections.scope.title",
        bodyKey: "legal.terms.sections.scope.body",
      },
      {
        id: "muc-2",
        titleKey: "legal.terms.sections.account.title",
        bodyKey: "legal.terms.sections.account.body",
      },
      {
        id: "muc-3",
        titleKey: "legal.terms.sections.contentAndAi.title",
        bodyKey: "legal.terms.sections.contentAndAi.body",
      },
      {
        id: "muc-4",
        titleKey: "legal.terms.sections.prohibited.title",
        bodyKey: "legal.terms.sections.prohibited.body",
      },
      {
        id: "muc-5",
        titleKey: "legal.terms.sections.changesAndContact.title",
        bodyKey: "legal.terms.sections.changesAndContact.body",
      },
    ],
  },
  privacy: {
    key: "privacy",
    href: "/quyen-rieng-tu",
    navLabelKey: "footer.privacy",
    metaTitleKey: "legal.privacy.metaTitle",
    metaDescriptionKey: "legal.privacy.metaDescription",
    titleKey: "legal.privacy.title",
    subtitleKey: "legal.privacy.subtitle",
    sections: [
      {
        id: "muc-1",
        titleKey: "legal.privacy.sections.collectedData.title",
        bodyKey: "legal.privacy.sections.collectedData.body",
      },
      {
        id: "muc-2",
        titleKey: "legal.privacy.sections.purpose.title",
        bodyKey: "legal.privacy.sections.purpose.body",
      },
      {
        id: "muc-3",
        titleKey: "legal.privacy.sections.cookiesAndStorage.title",
        bodyKey: "legal.privacy.sections.cookiesAndStorage.body",
      },
      {
        id: "muc-4",
        titleKey: "legal.privacy.sections.thirdParties.title",
        bodyKey: "legal.privacy.sections.thirdParties.body",
      },
      {
        id: "muc-5",
        titleKey: "legal.privacy.sections.userRights.title",
        bodyKey: "legal.privacy.sections.userRights.body",
      },
    ],
  },
  community: {
    key: "community",
    href: "/huong-dan-cong-dong",
    navLabelKey: "footer.communityGuide",
    metaTitleKey: "legal.community.metaTitle",
    metaDescriptionKey: "legal.community.metaDescription",
    titleKey: "legal.community.title",
    subtitleKey: "legal.community.subtitle",
    sections: [
      {
        id: "muc-1",
        titleKey: "legal.community.sections.conduct.title",
        bodyKey: "legal.community.sections.conduct.body",
      },
      {
        id: "muc-2",
        titleKey: "legal.community.sections.commentsAndReports.title",
        bodyKey: "legal.community.sections.commentsAndReports.body",
      },
      {
        id: "muc-3",
        titleKey: "legal.community.sections.matureAndSpoiler.title",
        bodyKey: "legal.community.sections.matureAndSpoiler.body",
      },
      {
        id: "muc-4",
        titleKey: "legal.community.sections.moderationAndAppeal.title",
        bodyKey: "legal.community.sections.moderationAndAppeal.body",
      },
    ],
  },
  copyright: {
    key: "copyright",
    href: "/ban-quyen",
    navLabelKey: "footer.copyright",
    metaTitleKey: "legal.copyright.metaTitle",
    metaDescriptionKey: "legal.copyright.metaDescription",
    titleKey: "legal.copyright.title",
    subtitleKey: "legal.copyright.subtitle",
    showTakedownNote: true,
    sections: [
      {
        id: "muc-1",
        titleKey: "legal.copyright.sections.principles.title",
        bodyKey: "legal.copyright.sections.principles.body",
      },
      {
        id: "muc-2",
        titleKey: "legal.copyright.sections.uploaderCommitment.title",
        bodyKey: "legal.copyright.sections.uploaderCommitment.body",
      },
      {
        id: "muc-3",
        titleKey: "legal.copyright.sections.takedownProcedure.title",
        bodyKey: "legal.copyright.sections.takedownProcedure.body",
      },
      {
        id: "muc-4",
        titleKey: "legal.copyright.sections.counterNotice.title",
        bodyKey: "legal.copyright.sections.counterNotice.body",
      },
    ],
  },
}

export const LEGAL_DOC_LIST: readonly LegalDocumentConfig[] = [
  LEGAL_DOCUMENTS.terms,
  LEGAL_DOCUMENTS.privacy,
  LEGAL_DOCUMENTS.community,
  LEGAL_DOCUMENTS.copyright,
]

export function buildLegalMetadata(docKey: LegalDocKey): Metadata {
  const doc = LEGAL_DOCUMENTS[docKey]
  const title = t(doc.metaTitleKey)
  const description = t(doc.metaDescriptionKey)

  return {
    title,
    description,
    alternates: {
      canonical: doc.href,
    },
    openGraph: {
      title,
      description,
      url: doc.href,
      type: "website",
      locale: "vi_VN",
    },
  }
}
