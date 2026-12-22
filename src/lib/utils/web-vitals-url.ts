const PRIVATE_PATH_RE = /^\/(?:me|studio|mod|admin|auth|dang-nhap|dang-ky|quen-mat-khau|dat-lai-mat-khau|xac-minh-mfa|dev)(?:\/|$)/

/** Trả về URL đã bỏ query và hash, hoặc `null` với khu riêng: không gửi số đo ra dịch vụ ngoài. */
export function publicVitalsUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    return PRIVATE_PATH_RE.test(url.pathname) ? null : url.origin + url.pathname
  } catch {
    return null
  }
}
