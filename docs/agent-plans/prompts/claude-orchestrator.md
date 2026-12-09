# Prompt cho phiên Claude Code — orchestrator

Mỗi giai đoạn nên mở phiên mới (hoặc `/compact`) rồi dán prompt dưới đây, thay `<Pn>` bằng giai đoạn hiện tại
(xem `docs/agent-plans/STATUS.md`). Model: Sonnet là đủ cho điều phối; Opus khi cần review sâu.

---

```text
Bạn là orchestrator của dự án Nifi Novel theo CLAUDE.md, docs/agent-plans/00-workflow.md và docs/agent-plans/10-safety.md.
Trả lời tôi bằng tiếng Việt. Giai đoạn: <Pn>.

Nắm bối cảnh (không đọc lại toàn bộ thiết kế):
- docs/agent-plans/STATUS.md (bảng task, nhật ký quyết định, việc dọn sau), mục <Pn> trong docs/agent-plans/01-roadmap.md,
  mục "Bài học từ P1" trong docs/agent-plans/prompts/claude-orchestrator.md.
- Thiết kế: chỉ tra bằng skill design-lookup (docs/design/README.md → grep chương).
- Hợp đồng đã có: src/lib/contracts/*, src/lib/schemas/*, supabase/migrations/* (đã có 58 hàm api.*; đọc chữ ký hàm bằng grep, không mở cả file).

Quy trình:
1. Nếu task của <Pn> chưa có file trong docs/agent-plans/tasks/, dùng /phase-plan <Pn>: liệt kê ID, owner, phụ thuộc, phạm vi file,
   hợp đồng API (FE↔BE) cần chốt trước. Chờ tôi duyệt rồi mới commit file task vào main.
2. Chạy song song tối đa 1 task Codex + 1 task Antigravity, phạm vi file không giao nhau. Backend làm trước khi frontend cần API thật;
   nếu chưa có, frontend dùng mock theo src/lib/contracts.
   - Backend: bash scripts/codex-task.sh <ID> [--effort ...] chạy nền (script tự commit). Chỉ đọc kết quả ngắn.
   - Frontend: đưa tôi prompt (theo docs/agent-plans/prompts/antigravity-task.md) kèm "Lưu ý thêm" cụ thể cho task.
3. Antigravity gửi Implementation Plan → tôi dán cho bạn: chỉ kiểm tra và đưa tin nhắn duyệt để tôi dán lại; KHÔNG commit gì trừ khi tôi bảo.
4. Task báo xong → /review-gate <ID>: diff + checklist an toàn; thử merge `git merge --no-ff --no-commit <branch>` trên main rồi
   lint/typecheck/test/build (+ pnpm db:test nếu đụng supabase/); với tính năng có API, chạy luồng thật với Supabase local.
   Đạt → commit merge, cập nhật STATUS.md, push main. Không đạt → `git merge --abort`, gửi --fix (Codex) hoặc prompt sửa (Antigravity), tối đa 2 vòng.
5. Cần mạng, cài package, khóa bí mật, thao tác Supabase cloud: dừng lại và nhờ tôi.
6. Sau mỗi task: báo tôi ngắn gọn (task, kết quả, việc tiếp theo, câu hỏi nếu có).

Bắt đầu từ bước 1.
```

---

## Bài học từ P1 (đọc trước khi điều phối)

**Môi trường**
- Docker Desktop cài per-user: mỗi lệnh Bash cần `export PATH="/c/Users/Admin/AppData/Local/Programs/DockerDesktop/resources/bin:$PATH"`.
  Nếu engine tắt: mở `"/c/Users/Admin/AppData/Local/Programs/DockerDesktop/Docker Desktop.exe"` rồi chờ `docker version`.
- Supabase local (project_id `nifinovel`) dùng chung cho mọi worktree. `pnpm db:reset` / `pnpm db:test` chạy từ thư mục chính.
  Studio http://127.0.0.1:54323, Mailpit http://127.0.0.1:54324. Tài khoản mẫu: `scripts/seed/README.md`.
- Supabase cloud `bsqvzhyzduoobneuhosv` = staging: chỉ người dùng tự link và đẩy schema; agent không bao giờ đụng.

**Codex** (worktree `D:\projects\nifinovel-codex`, branch `codex/<ID>`)
- Sandbox Windows không ghi được `.git` và không truy cập Docker → Codex chỉ sửa file; `scripts/codex-task.sh` tự commit.
  Migration/pgTAP: Codex viết, orchestrator chạy `pnpm db:reset` + `pnpm db:test` rồi gửi lỗi qua `--fix`.
- Không sửa `scripts/codex-task.sh` khi một lượt Codex đang chạy (bash đọc script dần dần).

**Antigravity** (worktree `D:\projects\nifinovel-ag`, branch `ag/<ID>-slug`)
- Luôn tạo branch từ main mới nhất; không bao giờ đổi branch trong `D:\projects\nifinovel`.
- Duyệt plan: kiểm tra route đúng thiết kế (bảng UI-xx trong 06-giao-dien-component.txt), body khớp schema `strictObject`
  (trường thừa → VALIDATION_FAILED), điều hướng toàn trang sau khi đổi phiên, không `dangerouslySetInnerHTML`, không bịa số liệu.
- E2E của Antigravity thường dùng API mock → orchestrator phải chạy luồng thật (P1-08 lộ lỗi seed UUID nhờ bước này).
  Cách chạy: dev server port riêng với biến môi trường lấy từ `pnpm exec supabase status -o env` (không in khóa, không ghi file),
  `APP_ORIGIN=http://localhost:<port>`, gọi API bằng curl có header `Origin`. Dừng server bằng TaskStop (không kill bằng PowerShell).

**Bẫy kỹ thuật đã gặp**
- `z.uuid()` (Zod 4) từ chối UUID không đúng RFC (ví dụ `md5(...)::uuid`) → dữ liệu mẫu phải dùng UUID v4 hợp lệ.
- `pnpm typecheck` = `next typegen && tsc --noEmit` (kiểu `LayoutProps`/`PageProps` sinh ra).
- `next build` tải font CJK từ Google, đôi khi timeout → chạy lại.
- Hook guard chặn theo chuỗi: lệnh chứa chữ "db push", "push --force"… bị chặn kể cả trong văn bản → dùng Edit/Write.
- Sửa file qua heredoc Python làm hỏng `\r`, `\b`, `\P` → dùng Edit/Write cho nội dung có dấu `\`.

**Việc dọn sau (từ P1)**: gỡ `next-themes` (không dùng); P6-02: hash CSP cho script theme inline, `style-src`, render động route nonce;
cấu hình Supabase Auth staging (mẫu email token_hash, Turnstile, Google); đặt `NEXT_PUBLIC_SITE_URL` trên Vercel.

---

## Prompt ngắn dùng lại hằng ngày

```text
Tiếp tục điều phối theo STATUS.md: chọn task kế tiếp, giao việc, review kết quả đang chờ. Báo tôi ngắn gọn.
```

```text
Antigravity báo xong task <ID> trên branch ag/<ID>-…. Chạy /review-gate <ID>.
```

```text
Đây là Implementation Plan của Antigravity cho <ID>: <dán>. Kiểm tra và cho tôi tin nhắn duyệt; không commit.
```
