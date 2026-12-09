#!/usr/bin/env bash
# Giao một task cho Codex CLI chạy không tương tác, trong git worktree riêng (mặc định ../nifinovel-codex),
# trên branch codex/<ID>. Codex chỉ sửa file; script tự commit sau khi Codex xong. Thư mục chính (orchestrator) luôn ở main, không bị đụng tới.
# Claude chỉ cần đọc output ngắn ở cuối (tiết kiệm token) — transcript đầy đủ: .agent-runs/<ID>.log.
#
# Dùng:
#   bash scripts/codex-task.sh <TASK_ID> [--effort low|medium|high] [--model <m>] [--fix "<nhận xét review>"] [--base main]
#   bash scripts/codex-task.sh --setup            # tạo worktree + cài node_modules (cần mạng, chạy 1 lần)
# Biến môi trường: CODEX_WORKTREE (đường dẫn worktree), CODEX_MODEL (model mặc định).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WT="${CODEX_WORKTREE:-$(cd "$ROOT/.." && pwd)/nifinovel-codex}"
winpath() { command -v cygpath >/dev/null && cygpath -w "$1" || echo "$1"; }

if [[ "${1:-}" == "--setup" ]]; then
  [[ -d "$WT" ]] || git -C "$ROOT" worktree add --detach "$WT" main
  (cd "$WT" && pnpm install --frozen-lockfile)
  echo "Worktree Codex sẵn sàng: $WT"; exit 0
fi

ID="${1:?Thiếu TASK_ID (vd P1-02)}"; shift || true
EFFORT=medium; MODEL="${CODEX_MODEL:-}"; FIX=""; BASE=main
while [[ $# -gt 0 ]]; do
  case "$1" in
    --effort) EFFORT="$2"; shift 2;;
    --model)  MODEL="$2";  shift 2;;
    --fix)    FIX="$2";    shift 2;;
    --base)   BASE="$2";   shift 2;;
    *) echo "Tham số lạ: $1" >&2; exit 64;;
  esac
done

command -v codex >/dev/null || { echo "Không thấy codex CLI trong PATH" >&2; exit 69; }
[[ -d "$WT/node_modules" ]] || { echo "Chưa có worktree Codex. Chạy: bash scripts/codex-task.sh --setup" >&2; exit 69; }

TASK="docs/agent-plans/tasks/${ID}.md"
git -C "$ROOT" cat-file -e "$BASE:$TASK" 2>/dev/null \
  || { echo "$TASK chưa được commit vào $BASE (Codex làm việc từ $BASE). Commit file task trước." >&2; exit 66; }

cd "$WT"
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Worktree Codex ($WT) đang có thay đổi chưa commit — kiểm tra trước khi giao task mới:" >&2
  git status --short >&2; exit 65
fi
# Branch theo ID (tiêu đề tiếng Việt không chuyển thành slug ASCII đẹp được); dùng lại branch cũ nếu đã có
BRANCH="$(git for-each-ref --format='%(refname:short)' "refs/heads/codex/${ID}" "refs/heads/codex/${ID}-*" | head -n1)"
BRANCH="${BRANCH:-codex/${ID}}"
if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git switch -q "$BRANCH"
  [[ -z "$FIX" ]] || git merge -q --no-edit "$BASE" || { echo "Xung đột khi cập nhật $BRANCH từ $BASE" >&2; exit 65; }
else
  git switch -q -c "$BRANCH" "$BASE"
fi

mkdir -p "$ROOT/.agent-runs"
OUT="$ROOT/.agent-runs/${ID}.md"; LOG="$ROOT/.agent-runs/${ID}.log"

read -r -d '' PROMPT <<EOF || true
Bạn là kỹ sư backend của dự án Nifi Novel. Tuân thủ AGENTS.md (đặc biệt: Quy tắc an toàn, Phối hợp nhiều agent).
Nhiệm vụ: thực hiện task trong file ${TASK}. Đọc file task trước; tra thiết kế bằng skill design-lookup (grep docs/design/, không đọc cả file lớn).
Chỉ sửa file trong "Phạm vi file" của task. Không cài package mới, không gọi mạng, không đổi branch.
KHÔNG chạy git add/commit/push (sandbox không ghi được .git; script sẽ tự commit sau khi bạn xong).
${FIX:+
ĐÂY LÀ LƯỢT SỬA THEO REVIEW. Chỉ sửa các vấn đề sau rồi kiểm tra lại:
${FIX}
}
Khi xong:
1. Chạy: pnpm lint && pnpm typecheck (và test liên quan nếu có). Sửa đến khi đạt hoặc ghi rõ vì sao không đạt.
2. Cập nhật mục "## Kết quả" trong ${TASK} (ngắn gọn).
3. Câu trả lời CUỐI CÙNG tối đa 15 dòng, đúng định dạng:
STATUS: DONE | PARTIAL | BLOCKED
FILES: <danh sách file chính>
CHECKS: <lệnh> => <đạt/lỗi>
NOTES: <quyết định quan trọng, giả định>
QUESTIONS: <câu hỏi cho orchestrator, hoặc "không">
EOF

ARGS=(exec -C "$(winpath "$WT")" -s workspace-write -c approval_policy="never" -c model_reasoning_effort="$EFFORT" --color never -o "$(winpath "$OUT")")
[[ -n "$MODEL" ]] && ARGS+=(-m "$MODEL")
# Lần đầu: lưu trust cho worktree để Codex nạp .codex/config.toml, .codex/rules và .agents/skills của dự án
grep -qi "nifinovel-codex" "${CODEX_HOME:-$HOME/.codex}/config.toml" 2>/dev/null || ARGS+=(--trust)

echo "▶ Codex đang làm $ID — worktree $WT, branch $BRANCH, effort=$EFFORT. Log: .agent-runs/${ID}.log"
set +e
codex "${ARGS[@]}" "$PROMPT" </dev/null >"$LOG" 2>&1  # stdin đóng: chạy nền không treo chờ stdin
RC=$?
set -e

echo "◀ Codex kết thúc (exit=$RC)"
# Sandbox Windows không cho Codex ghi .git của worktree → script (ngoài sandbox) commit hộ. Review-gate thẩm định sau.
if [[ -n "$(git status --porcelain)" ]]; then
  TITLE="$(head -n1 "$TASK" | sed -E 's/^#+ *//; s/^[^ ]+ — //')"
  RSTATUS="$(grep -m1 -oE 'STATUS: *[A-Z]+' "$OUT" 2>/dev/null || echo 'STATUS: ?')"
  if [[ -n "$FIX" ]]; then MSG="fix(${ID}): sửa theo review"; else MSG="feat(${ID}): ${TITLE}"; fi
  git add -A && git commit -q -m "$MSG" -m "Codex thực hiện (exit=$RC, $RSTATUS); script codex-task.sh commit hộ."     && echo "✔ Đã commit: $MSG" || echo "✘ Commit tự động thất bại" >&2
fi
echo "──── Kết quả ────"
if [[ -s "$OUT" ]]; then tail -n 25 "$OUT"; else echo "(không có kết quả) — 20 dòng cuối log:"; tail -n 20 "$LOG"; fi
echo "──── $BRANCH so với $BASE ────"
git --no-pager log --oneline "$BASE..HEAD" | head -n 15
git --no-pager diff --stat "$BASE...HEAD" | tail -n 25
DIRTY="$(git status --short | head -n 15)"; [[ -z "$DIRTY" ]] || { echo "Chưa commit trong worktree:"; echo "$DIRTY"; }
exit $RC
