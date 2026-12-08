---
name: phase-plan
description: Chia một giai đoạn trong lộ trình Nifi Novel (docs/agent-plans/01-roadmap.md) thành các file task nhỏ, giao cho Codex (backend) hoặc Antigravity (frontend), có phạm vi file không chồng lấn và tiêu chí xong kiểm chứng được.
argument-hint: <P1..P6> | <TASK_ID>
---

# Lập task cho một giai đoạn

1. Đọc mục giai đoạn trong `docs/agent-plans/01-roadmap.md` và `STATUS.md`. Thiết kế liên quan: dùng skill design-lookup (grep), không đọc cả chương.
2. Mỗi task = 1 file `docs/agent-plans/tasks/<ID>.md` theo `tasks/_TEMPLATE.md`. Cỡ task: một agent làm xong trong một lượt (≈ ≤ 15 file, ≤ ~800 dòng thay đổi).
3. Quy tắc chia:
   - Backend trước hợp đồng: task Codex tạo Zod schema + type ở `src/lib/contracts` sớm để Antigravity làm song song với mock.
   - Phạm vi file của hai task chạy song song không được giao nhau (xem "Sở hữu mặc định" trong AGENTS.md).
   - Tiêu chí xong phải chạy được bằng lệnh (lint/typecheck/test/pgTAP/E2E) hoặc kiểm tra thủ công cụ thể.
   - Ghi "Tham chiếu thiết kế" dạng `07-api.txt §7.2.4`, `sql/B4_04_api.sql: api.create_comment` — không chép nội dung.
4. Cập nhật bảng task trong `STATUS.md` (ID, owner, trạng thái `todo`, phụ thuộc).
5. Với task của Antigravity: tạo prompt từ `docs/agent-plans/prompts/antigravity-task.md` (thay `<ID>`), đưa cho người dùng dán vào Antigravity.
