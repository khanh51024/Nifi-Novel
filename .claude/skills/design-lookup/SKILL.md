---
name: design-lookup
description: Tra cứu tài liệu thiết kế Nifi Novel (F01–F20, UI-xx, /api/v1, bảng, RPC, RLS, bảo mật, hạn mức) tiết kiệm token bằng grep theo chương thay vì đọc PDF.
---

Làm theo `.agents/skills/design-lookup/SKILL.md` (dùng chung với Codex và Antigravity). Tóm tắt:
chỉ mục `docs/design/README.md` → `grep -n "<từ khóa>" docs/design/<file>` → chỉ đọc 40–150 dòng quanh kết quả.
