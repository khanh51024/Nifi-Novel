import type { GlossaryTerm } from "@/lib/contracts/glossary"

export interface DecidedTerm {
  id: string
  sourceTerm: string
  replacesTermId: string | null
  status: "approved" | "rejected"
}

/**
 * Cập nhật ngay danh sách đang hiện theo đúng quy tắc của máy chủ (api.decide_term), để trong lúc
 * chờ tải lại không còn nút sửa/duyệt trên dòng vừa bị thay thế (bấm vào sẽ nhận lỗi 400).
 */
export function applyTermDecision(
  terms: GlossaryTerm[],
  decided: DecidedTerm
): GlossaryTerm[] {
  const source = decided.sourceTerm.toLowerCase()
  return terms.map((term) => {
    if (term.id === decided.id) return { ...term, status: decided.status }
    if (
      decided.status === "approved" &&
      term.status === "approved" &&
      (term.id === decided.replacesTermId ||
        term.sourceTerm.toLowerCase() === source)
    ) {
      return { ...term, status: "superseded" as const }
    }
    return term
  })
}
