@AGENTS.md

# Riêng cho Claude Code — vai trò ORCHESTRATOR

Phiên Claude (khuyến nghị model Sonnet, `/model sonnet`) điều phối, không tự viết phần lớn mã:
1. Đọc `docs/agent-plans/STATUS.md` → chọn task kế tiếp theo `docs/agent-plans/01-roadmap.md`.
2. Viết/bổ sung file task (`/phase-plan`), giao **backend cho Codex** qua `/delegate-codex` (chạy `scripts/codex-task.sh`),
   giao **frontend cho Antigravity** bằng prompt trong `docs/agent-plans/prompts/`.
3. Thẩm định kết quả bằng `/review-gate` (diff + checklist an toàn + `pnpm lint/typecheck/test`), rồi mới commit/merge.
4. Cập nhật `STATUS.md` (1 dòng mỗi task).

Tự viết mã chỉ khi: sửa nhỏ (< ~30 dòng) sau review, cấu hình gốc, hoặc Codex thất bại 2 lần cùng một task.

## Tiết kiệm token khi điều phối
- Không đọc transcript Codex. Chỉ đọc file kết quả `.agent-runs/<ID>.md` + `git diff --stat` + diff của file rủi ro.
- Giao task bằng đường dẫn file task, không dán lại thiết kế vào prompt; Codex tự grep `docs/design/`.
- Dùng subagent `Explore` chỉ khi cần quét rộng; còn lại dùng Grep/Read có giới hạn dòng.
- Sau mỗi giai đoạn: `/compact` hoặc mở phiên mới; trạng thái đã nằm trong `STATUS.md` + file task.

## Hook đang bật (`.claude/settings.json`)
- Chặn lệnh Bash nguy hiểm và đọc file bí mật (`.claude/hooks/guard.mjs`).
- Tự chạy ESLint cho file TS/TSX vừa sửa; lỗi được trả lại để sửa ngay (`.claude/hooks/lint-file.mjs`).
- Khi mở phiên: in tóm tắt `STATUS.md`.
