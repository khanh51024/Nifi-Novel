/**
 * Nhớ truyện nào người đọc đang chọn xem "Bản của tôi" để giữ lựa chọn khi tải lại trang.
 * Chỉ lưu ID truyện và ID chủ tài khoản, KHÔNG lưu nội dung bản dịch.
 */
export const PRIVATE_VARIANT_STORAGE_KEY = "nifinovel:private-variant:v1"
const MAX_NOVELS = 100

export function readPrivateVariantNovels(userId: string): string[] {
  try {
    const raw = window.localStorage.getItem(PRIVATE_VARIANT_STORAGE_KEY)
    if (!raw) return []
    const data: unknown = JSON.parse(raw)
    if (typeof data !== "object" || data === null) return []
    const { user, novels } = data as { user?: unknown; novels?: unknown }
    if (user !== userId || !Array.isArray(novels)) return []
    return novels
      .filter((id): id is string => typeof id === "string")
      .slice(0, MAX_NOVELS)
  } catch {
    return []
  }
}

export function rememberPrivateVariant(
  userId: string,
  novelId: string,
  isPrivate: boolean
): void {
  try {
    const others = readPrivateVariantNovels(userId).filter((id) => id !== novelId)
    const novels = isPrivate ? [novelId, ...others].slice(0, MAX_NOVELS) : others
    if (novels.length === 0) {
      window.localStorage.removeItem(PRIVATE_VARIANT_STORAGE_KEY)
      return
    }
    window.localStorage.setItem(
      PRIVATE_VARIANT_STORAGE_KEY,
      JSON.stringify({ user: userId, novels })
    )
  } catch {
    // Bộ nhớ trình duyệt có thể bị chặn hoặc đầy: lựa chọn chỉ còn hiệu lực trong phiên này.
  }
}

export function clearPrivateVariantPreference(): void {
  try {
    window.localStorage.removeItem(PRIVATE_VARIANT_STORAGE_KEY)
  } catch {
    // Bộ nhớ trình duyệt có thể bị chặn.
  }
}
