# Workflow đa agent — Claude (Sonnet) × Codex CLI × Antigravity (Gemini 4.0 Hydrogen)

## Vai trò

| Agent | Model | Vai trò | Làm việc ở |
|---|---|---|---|
| **Claude Code** | Sonnet (`/model sonnet`); Opus khi review rủi ro cao | Orchestrator: lập task, giao việc, review, chạy kiểm tra, merge, cập nhật trạng thái, cấu hình gốc | `D:\projects\nifinovel` (luôn ở `main`) |
| **Codex CLI** | model trong `~/.codex/config.toml` (hiện `gpt-6.2-sol`) | Backend: migration Supabase + pgTAP, `src/server`, `/api/v1`, Zod/contracts, AI Gateway, Vitest | worktree `D:\projects\nifinovel-codex`, branch `codex/<ID>-*` |
| **Antigravity** | Gemini 4.0 Hydrogen | Frontend: màn hình UI-xx, component, TTS player, a11y, E2E Playwright, kiểm tra trực quan bằng trình duyệt tích hợp | worktree `D:\projects\nifinovel-ag`, branch `ag/<ID>-*` |
| **Bạn (người dùng)** | — | Duyệt kế hoạch, cài phần mềm/khóa, dán prompt cho Antigravity, quyết định khi agent hỏi, push | — |

Lý do chia: backend có thiết kế DDL/RPC rất chi tiết → hợp với Codex chạy nền không tương tác; frontend cần nhìn kết quả →
hợp với Antigravity có trình duyệt; Claude đọc ít, quyết định nhiều → tiết kiệm token của phiên Claude.

## Vòng làm việc của một task

```
Claude: /phase-plan P1  →  tasks/P1-xx.md (commit vào main)
   ├─ backend  → /delegate-codex P1-xx  → scripts/codex-task.sh (nền) → .agent-runs/P1-xx.md
   └─ frontend → đưa prompt prompts/antigravity-task.md cho bạn dán vào Antigravity → branch ag/P1-xx-*
Claude: /review-gate P1-xx  → verify trong worktree → merge --no-ff vào main → STATUS.md
   └─ chưa đạt → --fix (Codex) hoặc ghi "Review" vào file task (Antigravity), tối đa 2 vòng
```

Song song: một task Codex và một task Antigravity cùng lúc, phạm vi file không giao nhau. Hợp đồng FE↔BE là
`src/lib/contracts/*` (Codex viết trước); Antigravity dùng mock đúng type khi API chưa xong.

## Chuẩn bị một lần

```bash
# 1. Commit bộ cấu hình này vào main (Claude làm, bạn duyệt)
# 2. Worktree cho Codex + cài deps (cần mạng)
bash scripts/codex-task.sh --setup
# 3. Worktree cho Antigravity
git worktree add -b ag/base ../nifinovel-ag main && pnpm -C ../nifinovel-ag install --frozen-lockfile
#    Mở thư mục D:\projects\nifinovel-ag trong Antigravity. Copy .env.local thủ công nếu cần (không commit).
# 4. Trust project cho Codex (để nạp .codex/config.toml, .codex/rules, .agents/skills):
codex --cd D:\projects\nifinovel-codex   # chọn "Trust" khi được hỏi, rồi thoát
```

Sau khi merge vào main, cập nhật worktree trước task mới:
`git -C ../nifinovel-ag switch -c ag/<ID>-slug main` (Antigravity tự làm theo workflow `/ag-task`).

## Quy ước giao tiếp qua file (thay cho chat dài → tiết kiệm token)
- `STATUS.md`: bảng tổng, mỗi task 1 dòng. Hook SessionStart của Claude tự nạp phần tóm tắt.
- `tasks/<ID>.md`: hợp đồng của task. Agent ghi "Kết quả", Claude ghi "Review". Câu hỏi ghi trong file, không hỏi qua chat dài.
- `.agent-runs/<ID>.md`: câu trả lời cuối của Codex (≤ 15 dòng). `.agent-runs/` không commit.

## Tiết kiệm token — quy tắc cho phiên Claude
1. Sonnet cho điều phối; chỉ chuyển Opus (`/model opus`) khi review migration RLS/auth/AI gateway hoặc gỡ lỗi khó.
2. Không đọc transcript Codex/Antigravity; đọc kết quả ngắn + `git diff --stat` + diff file rủi ro.
3. Không dán thiết kế vào prompt — chỉ trỏ `docs/design/<file> §mục`.
4. Mỗi giai đoạn một phiên mới (hoặc `/compact`); trạng thái nằm trong file nên không mất ngữ cảnh.
5. MCP tối thiểu (chỉ `next-devtools`); thêm Supabase MCP (read-only) khi đến giai đoạn cần soi DB.
6. Lệnh dài (Codex, build, E2E) chạy nền; không poll.
7. Hook lint tự trả lỗi ESLint của file vừa sửa → không cần chạy lint cả dự án sau mỗi sửa nhỏ.

## Khi nào Claude tự viết mã
Sửa nhỏ sau review (< ~30 dòng), cấu hình gốc (`package.json`, `next.config.ts`, CI), hoặc khi Codex thất bại 2 vòng.
