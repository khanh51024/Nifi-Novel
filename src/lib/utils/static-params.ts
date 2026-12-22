/** Slug thật không có dấu gạch dưới, nên slug này luôn ra trang 404. */
export const PLACEHOLDER_SLUG = "__placeholder__"

/**
 * Cache Components bắt `generateStaticParams` trả về ít nhất một kết quả, nếu không `next build` hỏng.
 * Khi DB chưa có truyện công khai (lần triển khai đầu), dùng một tham số giữ chỗ.
 */
export function withStaticParamsFallback<T>(params: T[], placeholder: T): T[] {
  return params.length > 0 ? params : [placeholder]
}
