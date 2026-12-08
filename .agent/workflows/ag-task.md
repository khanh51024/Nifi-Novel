---
description: Thực hiện một task frontend Nifi Novel từ docs/agent-plans/tasks/<ID>.md (dùng: /ag-task P1-05)
---

1. Đọc `AGENTS.md`, `.agent/rules/nifinovel.md`, rồi file task `docs/agent-plans/tasks/<ID>.md`. Nếu task chưa có trên branch hiện tại: `git merge main` (hoặc báo người dùng).
2. Tạo/chuyển branch: `git switch -c ag/<ID>-<slug> main` (hoặc `git switch ag/<ID>-<slug>` nếu đã có). Kiểm tra `git status` sạch trước.
3. Lập kế hoạch ngắn (Implementation Plan artifact): màn hình, component dùng lại, component mới, dữ liệu (contract/mock), trạng thái rỗng/đang tải/lỗi, a11y.
   Chờ người dùng duyệt nếu task ghi "cần duyệt UI".
4. Tra thiết kế theo `.agents/skills/design-lookup/SKILL.md` và làm theo `.agents/skills/ui-feature/SKILL.md`.
5. Code từng phần nhỏ; sau mỗi phần chạy `pnpm lint && pnpm typecheck`.
6. Chạy `pnpm dev`, dùng trình duyệt kiểm tra trang ở 375px và 1280px, bàn phím (Tab/Esc), không lỗi console. Ghi lại screenshot vào walkthrough.
7. Viết/ cập nhật E2E trong `tests/e2e/` nếu task yêu cầu; chạy `pnpm exec playwright test <spec> --reporter=line`.
8. Commit `feat(<ID>): ...`, cập nhật "## Kết quả" trong file task theo định dạng STATUS/FILES/CHECKS/NOTES/QUESTIONS, commit.
9. Dừng và báo người dùng: "Task <ID> xong trên branch ag/<ID>-…, chờ Claude review". Không merge, không push.
