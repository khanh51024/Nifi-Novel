import "@/components/i18n/register-help"

import type { MessageKey } from "@/components/i18n/t"

export interface LegalNavLink {
  href: "/dieu-khoan" | "/quyen-rieng-tu" | "/huong-dan-cong-dong" | "/ban-quyen"
  navLabelKey: MessageKey
}

export const LEGAL_NAV_LINKS: readonly LegalNavLink[] = [
  { href: "/dieu-khoan", navLabelKey: "footer.terms" },
  { href: "/quyen-rieng-tu", navLabelKey: "footer.privacy" },
  { href: "/huong-dan-cong-dong", navLabelKey: "footer.communityGuide" },
  { href: "/ban-quyen", navLabelKey: "footer.copyright" },
]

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
 * Tách riêng khỏi `legal-data.ts` để `/tro-giup` không kéo gói từ điển `legal`.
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
