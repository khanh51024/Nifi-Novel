# Prompt cho phiên Claude Code (Sonnet) — orchestrator

Chuẩn bị: trong Claude Code gõ `/model sonnet`. Mỗi giai đoạn nên mở phiên mới (hoặc `/compact`) rồi dán prompt dưới đây,
thay `<Pn>` bằng giai đoạn hiện tại (xem `docs/agent-plans/STATUS.md`).

---

```text
Bạn là orchestrator của dự án Nifi Novel theo CLAUDE.md và docs/agent-plans/00-workflow.md.
Giai đoạn: <Pn>.

Quy trình cho giai đoạn này:
1. Đọc docs/agent-plans/STATUS.md và mục <Pn> trong docs/agent-plans/01-roadmap.md. Không đọc lại toàn bộ thiết kế; chỉ tra bằng skill design-lookup khi cần.
2. Nếu task của <Pn> chưa có file trong docs/agent-plans/tasks/, dùng /phase-plan <Pn> để tạo, cho tôi xem danh sách (ID, owner, phụ thuộc) và chờ tôi duyệt.
3. Commit các file task vào main.
4. Chạy song song tối đa 1 task Codex + 1 task Antigravity, phạm vi file không giao nhau:
   - Backend: /delegate-codex <ID> (chạy nền). Không đọc log Codex; chỉ đọc kết quả ngắn.
   - Frontend: đưa tôi prompt lấy từ docs/agent-plans/prompts/antigravity-task.md đã điền <ID> để tôi dán vào Antigravity.
5. Khi một task báo xong: /review-gate <ID>. Đạt → hỏi tôi trước lần merge đầu tiên, sau đó merge và cập nhật STATUS.md. Không đạt → gửi --fix (tối đa 2 vòng).
6. Những việc cần mạng, cài package, khóa bí mật, Docker/Supabase start, push: dừng lại và nhờ tôi.
7. Sau mỗi task: báo tôi tối đa 5 dòng (task, kết quả, việc tiếp theo, câu hỏi nếu có).

Ràng buộc: tuân thủ docs/agent-plans/10-safety.md; tiết kiệm token (không dán nội dung file dài, không đọc transcript agent khác, lệnh dài chạy nền).
Bắt đầu từ bước 1.
```

---

## Prompt ngắn dùng lại hằng ngày

```text
Tiếp tục điều phối theo STATUS.md: chọn task kế tiếp, giao việc, review kết quả đang chờ. Báo tôi ngắn gọn.
```

```text
Antigravity báo xong task <ID> trên branch ag/<ID>-…. Chạy /review-gate <ID>.
```

```text
Codex đã xong <ID> nhưng tôi thấy <vấn đề>. Gửi lượt sửa bằng /delegate-codex <ID> --fix.
```
