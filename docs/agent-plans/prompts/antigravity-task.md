# Prompt giao task cho Antigravity

Claude (orchestrator) điền `<ID>` và phần "Lưu ý thêm" rồi đưa cho bạn dán vào Antigravity.
Trước khi dán: file task đã được commit vào `main`.

---

```text
/ag-task <ID>

Task: docs/agent-plans/tasks/<ID>.md (đã có trên main — nếu worktree chưa thấy file, chạy `git merge main` trên branch hiện tại trước khi tạo branch mới).

Yêu cầu:
- Tạo branch ag/<ID>-<slug> từ main; chỉ sửa file trong "Phạm vi file" của task.
- Lập Implementation Plan ngắn (màn hình, component dùng lại từ src/components/common và ui, component mới, dữ liệu theo src/lib/contracts hoặc mock, trạng thái rỗng/đang tải/lỗi, a11y) và chờ tôi duyệt trước khi code.
- Tra thiết kế bằng grep trong docs/design/ theo mục ghi trong task; không đọc cả file lớn, không mở PDF trừ khi bảng bị vỡ.
- Next.js 16.5: tra node_modules/next/dist/docs/ trước khi dùng API (proxy.ts, "use cache", cacheTag, Server/Client Components).
- Không cài package, không sửa src/server, src/app/api, supabase, src/lib/{schemas,contracts,supabase}, package.json, next.config.ts. Cần thay đổi → ghi "Yêu cầu thay đổi" trong file task.
- Kiểm tra: pnpm lint && pnpm typecheck; mở http://localhost:3000 kiểm tra 375px và 1280px, bàn phím, console sạch; E2E nếu task yêu cầu.
- Xong: commit "feat(<ID>): …", điền "## Kết quả" (STATUS/FILES/CHECKS/NOTES/QUESTIONS, ≤ 15 dòng), commit. Không merge, không push.

Lưu ý thêm cho task này: <orchestrator điền, ví dụ: "API P1-07 chưa merge — dùng mock theo src/lib/contracts/account.ts">
```

---

## Khi Claude review xong và cần sửa

```text
Claude đã review task <ID> — xem mục "## Review" trong docs/agent-plans/tasks/<ID>.md (đã merge vào main: chạy `git merge main` trên branch ag/<ID>-… để thấy).
Sửa đúng các mục được nêu, chạy lại kiểm tra, commit "fix(<ID>): …", cập nhật "## Kết quả". Không mở rộng phạm vi.
```
