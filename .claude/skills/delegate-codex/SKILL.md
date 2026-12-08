---
name: delegate-codex
description: Giao một task backend (migration Supabase, src/server, /api/v1, Zod, Vitest) cho Codex CLI chạy nền trên branch riêng, rồi đọc kết quả ngắn. Dùng khi orchestrator đã có file task trong docs/agent-plans/tasks/.
argument-hint: <TASK_ID> [--effort low|medium|high] [--fix "<nhận xét>"]
---

# Giao task cho Codex

1. Kiểm tra file `docs/agent-plans/tasks/<ID>.md` có đủ: Mục tiêu, Phạm vi file, Tham chiếu thiết kế (mục + file), Tiêu chí xong. Thiếu → bổ sung trước (ngắn, chỉ trỏ tới mục thiết kế, không chép nội dung).
2. Codex làm việc trong worktree riêng (`../nifinovel-codex`) từ `main`, nên **file task phải được commit vào `main`** trước.
   Lần đầu: `bash scripts/codex-task.sh --setup` (tạo worktree + `pnpm install`, cần mạng — hỏi người dùng).
3. Dependency cần cho task (Codex không có mạng): orchestrator cài trên `main` bằng `pnpm add ...` (hỏi người dùng), commit,
   rồi `pnpm -C ../nifinovel-codex install --frozen-lockfile`.
4. Chạy NỀN (Codex có thể mất 5–30 phút):
   ```bash
   bash scripts/codex-task.sh <ID> --effort <low|medium|high>
   ```
   dùng Bash với `run_in_background: true`. `high` cho migration/RLS/AI gateway/bảo mật; `medium` mặc định; `low` cho việc cơ học.
   Trong lúc chờ: soạn task tiếp theo hoặc prompt cho Antigravity — không poll.
5. Khi có thông báo hoàn tất: chỉ đọc phần output cuối mà script in ra (STATUS/FILES/CHECKS/NOTES/QUESTIONS + diff --stat).
   KHÔNG đọc `.agent-runs/<ID>.log` trừ khi STATUS=BLOCKED và cần chẩn đoán (khi đó `tail -n 60`).
6. Chuyển sang `/review-gate <ID>`.
7. Review có vấn đề → `bash scripts/codex-task.sh <ID> --fix "<danh sách vấn đề cụ thể, có file:dòng>"` (vẫn chạy nền). Tối đa 2 vòng; sau đó orchestrator tự sửa hoặc tách task.

Ghi chú: script tự tạo/chuyển branch `codex/<ID>-...` từ `main` bên trong worktree; thư mục chính luôn ở `main`,
nên trong lúc Codex chạy, orchestrator vẫn sửa `docs/agent-plans/` và commit trên `main` bình thường.
