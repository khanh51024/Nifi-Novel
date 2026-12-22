import "server-only";

type TranslationSource = { provider: string | null; status: string };

/**
 * Chương hiển thị bản dịch AI chưa được người hiệu đính thì không cho lập chỉ mục,
 * trừ khi bật SEO_INDEX_AI_TRANSLATIONS. Sitemap và metadata trang chương dùng chung quy tắc này.
 */
export function shouldIndexChapter(sourceLang: string, translation: TranslationSource | null | undefined): boolean {
  return process.env.SEO_INDEX_AI_TRANSLATIONS === "true" || sourceLang === "vi"
    || translation?.status !== "done" || !translation.provider || translation.provider === "human";
}
