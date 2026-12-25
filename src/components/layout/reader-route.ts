const READER_CHAPTER_PATH_RE = /^\/truyen\/[^/]+\/chuong-[1-9]\d*\/?$/i

/**
 * Matches public chapter reader URLs (`/truyen/[slug]/chuong-N`) where header links
 * to `/` and `/dang-nhap` disable background prefetching so the reader first-load JS
 * budget does not pull home ("Continue Reading") or sign-in form chunks.
 */
export function isReaderChapterPath(
  pathname: string | null | undefined
): boolean {
  return typeof pathname === "string" && READER_CHAPTER_PATH_RE.test(pathname)
}
