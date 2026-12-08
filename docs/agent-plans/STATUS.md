# STATUS — Nifi Novel

Giai đoạn hiện tại: **P1 — Nền tảng** · Cập nhật: 2026-12-08
Việc kế tiếp: P1-04 (Codex) ∥ P1-06 (Antigravity); P1-02/P1-03 chờ Docker.
Đang chạy: Codex — P1-04 · Antigravity — P1-06 (chờ người dùng dán prompt)
Câu hỏi chờ người dùng: push lên GitHub cần đăng nhập tài khoản khanh51024; cài Docker Desktop.

<!-- END-SUMMARY -->

## Bảng task
Trạng thái: `todo` · `doing` · `review` · `done` · `blocked`

| ID | Owner | Trạng thái | Branch | Ghi chú |
|---|---|---|---|---|
| P0-01 | C+U | doing | main | đã commit; chờ push (403 sai tài khoản GitHub) |
| P0-02 | U | todo | — | Supabase CLI đã có qua devDependency; thiếu Docker |
| P0-03 | U | todo | — | tùy chọn |
| P1-01 | C | done | main | |
| P1-02 | X | todo | | effort high |
| P1-03 | X | todo | | effort high |
| P1-04 | X | doing | codex/P1-04-* | |
| P1-05 | X | todo | | effort high |
| P1-06 | G | doing | ag/P1-06-design-system | |
| P1-07 | X | todo | | |
| P1-08 | G | todo | | |
| P1-09 | G | todo | | |
| P1-10 | X | todo | | effort low |
| P1-11 | C | todo | main | |

## Nhật ký quyết định
- 2026-12-08: Chọn workflow Claude (orchestrator) + Codex (backend, worktree `nifinovel-codex`) + Antigravity (frontend, worktree `nifinovel-ag`).
