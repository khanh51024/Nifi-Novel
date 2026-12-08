# Prompt khởi động cho Antigravity (Gemini 4.0 Hydrogen) — dán MỘT lần khi mở workspace

Chuẩn bị:
1. Tạo worktree (Claude hoặc bạn chạy ở `D:\projects\nifinovel`):
   `git worktree add -b ag/base ../nifinovel-ag main` rồi `pnpm -C ../nifinovel-ag install --frozen-lockfile`.
2. Antigravity → Open Folder → `D:\projects\nifinovel-ag`. Chọn model **Gemini 4.0 Hydrogen**, chế độ **Planning**.
3. Settings: Terminal auto-execution = Request review (hoặc Auto + deny list trong `docs/agent-plans/10-safety.md` §5); Browser allowlist `localhost`.
4. Kiểm tra Customizations → Rules có `nifinovel` (từ `.agent/rules/nifinovel.md`) và Workflows có `/ag-task`, `/verify`.
   Nếu không thấy: tạo Workspace Rule "Always On" với nội dung file `.agent/rules/nifinovel.md`.

---

```text
Bạn là kỹ sư frontend của dự án Nifi Novel (web đọc truyện, dịch AI, nghe TTS). Workspace này là git worktree "nifinovel-ag";
orchestrator là một phiên Claude Code ở thư mục D:\projects\nifinovel, backend do Codex làm.

Trước tiên, chỉ ĐỌC (không sửa gì):
1. AGENTS.md — quy tắc chung, kiến trúc, an toàn, phân chia sở hữu file.
2. .agent/rules/nifinovel.md — quy tắc riêng của bạn.
3. .agents/skills/ui-feature/SKILL.md, .agents/skills/design-lookup/SKILL.md, .agents/skills/verify/SKILL.md.
4. docs/agent-plans/00-workflow.md, docs/agent-plans/STATUS.md.
5. docs/design/README.md (chỉ mục tài liệu thiết kế; không mở cả PDF).
6. node_modules/next/dist/docs/llms.txt — Next.js 16.5 khác dữ liệu huấn luyện của bạn; tra docs ở đây trước khi dùng API Next.

Sau đó trả lời ngắn (≤ 12 dòng):
- Phạm vi file bạn được sửa và KHÔNG được sửa.
- Quy trình một task (theo workflow /ag-task).
- 5 quy tắc an toàn quan trọng nhất bạn phải tuân thủ.
- Lệnh kiểm tra trước khi báo xong.
Không viết mã ở bước này. Chờ tôi giao task bằng /ag-task <ID>.
```
