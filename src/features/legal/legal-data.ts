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

export type HelpCategoryKey =
  | "account"
  | "reading"
  | "translation"
  | "tts"
  | "moderation"
  | "copyright"

export interface HelpFaqItemConfig {
  id: string
  category: HelpCategoryKey
  questionKey: MessageKey
  answerKey: MessageKey
}

export interface HelpCategoryConfig {
  key: HelpCategoryKey
  labelKey: MessageKey
  items: readonly HelpFaqItemConfig[]
}

/**
 * Danh mục FAQ tĩnh (không dùng AI) cho trang /tro-giup.
 * Nguồn tham chiếu các chi tiết và con số trong messages/vi.json (`help.categories.*`):
 * - Tài khoản & MFA 6 chữ số: docs/design/02-chuc-nang-use-case.txt §2.3.1 F01, docs/design/06-giao-dien-component.txt UI-06/UI-07.
 * - Đọc truyện & phím tắt (mũi tên, B, phím cách): docs/design/02-chuc-nang-use-case.txt §2.3.5 F05, §2.3.9 F09.
 * - Dịch AI & làm mới hạn mức lúc 00:00 giờ Việt Nam (con số hạn mức theo vai trò để TODO vì cấu hình được): docs/design/02-chuc-nang-use-case.txt §2.3.6 F06, §2.3.7 F07.
 * - Nghe truyện TTS & hẹn giờ tắt 15, 30, 60 phút: docs/design/02-chuc-nang-use-case.txt §2.3.8 F08.
 * - Trạng thái nội dung & thông điệp "Không tìm thấy nội dung này": docs/design/02-chuc-nang-use-case.txt §2.3.20 F20, docs/design/06-giao-dien-component.txt §6.7.6, docs/design/13-lo-trinh-chatbot.txt §13.3.
 * - Nhãn 18+ & chính sách bản quyền (chưa gắn link UI-32): docs/design/02-chuc-nang-use-case.txt §2.3.18 F18.
 */
export const HELP_CATEGORIES: readonly HelpCategoryConfig[] = [
  {
    key: "account",
    labelKey: "help.categories.account.label",
    items: [
      {
        id: "account-register",
        category: "account",
        questionKey: "help.categories.account.items.register.question",
        answerKey: "help.categories.account.items.register.answer",
      },
      {
        id: "account-forgot-password",
        category: "account",
        questionKey: "help.categories.account.items.forgotPassword.question",
        answerKey: "help.categories.account.items.forgotPassword.answer",
      },
      {
        id: "account-mfa",
        category: "account",
        questionKey: "help.categories.account.items.mfaSecurity.question",
        answerKey: "help.categories.account.items.mfaSecurity.answer",
      },
    ],
  },
  {
    key: "reading",
    labelKey: "help.categories.reading.label",
    items: [
      {
        id: "reading-modes",
        category: "reading",
        questionKey: "help.categories.reading.items.modes.question",
        answerKey: "help.categories.reading.items.modes.answer",
      },
      {
        id: "reading-shortcuts",
        category: "reading",
        questionKey: "help.categories.reading.items.shortcuts.question",
        answerKey: "help.categories.reading.items.shortcuts.answer",
      },
      {
        id: "reading-themes",
        category: "reading",
        questionKey: "help.categories.reading.items.themesAndProgress.question",
        answerKey: "help.categories.reading.items.themesAndProgress.answer",
      },
    ],
  },
  {
    key: "translation",
    labelKey: "help.categories.translation.label",
    items: [
      {
        id: "translation-how",
        category: "translation",
        questionKey: "help.categories.translation.items.howToTranslate.question",
        answerKey: "help.categories.translation.items.howToTranslate.answer",
      },
      {
        id: "translation-quota",
        category: "translation",
        questionKey: "help.categories.translation.items.quotaReset.question",
        answerKey: "help.categories.translation.items.quotaReset.answer",
      },
      {
        id: "translation-glossary",
        category: "translation",
        questionKey: "help.categories.translation.items.glossaryAndPartial.question",
        answerKey: "help.categories.translation.items.glossaryAndPartial.answer",
      },
    ],
  },
  {
    key: "tts",
    labelKey: "help.categories.tts.label",
    items: [
      {
        id: "tts-how",
        category: "tts",
        questionKey: "help.categories.tts.items.howTtsWorks.question",
        answerKey: "help.categories.tts.items.howTtsWorks.answer",
      },
      {
        id: "tts-missing-voice",
        category: "tts",
        questionKey: "help.categories.tts.items.missingVoice.question",
        answerKey: "help.categories.tts.items.missingVoice.answer",
      },
      {
        id: "tts-mobile",
        category: "tts",
        questionKey: "help.categories.tts.items.mobileLockScreen.question",
        answerKey: "help.categories.tts.items.mobileLockScreen.answer",
      },
    ],
  },
  {
    key: "moderation",
    labelKey: "help.categories.moderation.label",
    items: [
      {
        id: "moderation-why-hidden",
        category: "moderation",
        questionKey: "help.categories.moderation.items.whyHidden.question",
        answerKey: "help.categories.moderation.items.whyHidden.answer",
      },
      {
        id: "moderation-not-visible",
        category: "moderation",
        questionKey: "help.categories.moderation.items.notVisibleToOthers.question",
        answerKey: "help.categories.moderation.items.notVisibleToOthers.answer",
      },
      {
        id: "moderation-appeal",
        category: "moderation",
        questionKey: "help.categories.moderation.items.appealProcess.question",
        answerKey: "help.categories.moderation.items.appealProcess.answer",
      },
    ],
  },
  {
    key: "copyright",
    labelKey: "help.categories.copyright.label",
    items: [
      {
        id: "copyright-mature",
        category: "copyright",
        questionKey: "help.categories.copyright.items.matureContent.question",
        answerKey: "help.categories.copyright.items.matureContent.answer",
      },
      {
        id: "copyright-report",
        category: "copyright",
        questionKey: "help.categories.copyright.items.reportAndTakedown.question",
        answerKey: "help.categories.copyright.items.reportAndTakedown.answer",
      },
    ],
  },
]
