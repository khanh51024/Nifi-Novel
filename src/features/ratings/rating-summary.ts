import type { Rating } from "@/lib/contracts/rating"

export interface RatingSummary {
  avg: number | null
  count: number
}

type Counted = Pick<Rating, "score" | "moderationStatus"> | null

/** Áp thay đổi đánh giá của chính người dùng vào tổng hợp; giống DB, chỉ tính bản `approved`. */
export function applyMyRating(
  summary: RatingSummary,
  previous: Counted,
  next: Counted
): RatingSummary {
  let count = summary.count
  let sum = (summary.avg ?? 0) * count
  if (previous?.moderationStatus === "approved" && count > 0) {
    count -= 1
    sum -= previous.score
  }
  if (next?.moderationStatus === "approved") {
    count += 1
    sum += next.score
  }
  // `avg` từ máy chủ đã làm tròn 2 chữ số nên giữ kết quả trong thang điểm.
  return { count, avg: count > 0 ? Math.min(5, Math.max(1, sum / count)) : null }
}
