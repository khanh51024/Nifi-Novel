# Công cụ: MCP, plugin, skill — đã cài gì và nên cài thêm gì

Nguyên tắc: **ít mà đúng**. Mỗi MCP/plugin thêm định nghĩa tool vào ngữ cảnh và tăng rủi ro. Chỉ bật khi giai đoạn cần.

## Đã cấu hình trong repo

| Thành phần | File | Dùng cho |
|---|---|---|
| Hướng dẫn chung (Claude/Codex/Antigravity) | `AGENTS.md` | Kiến trúc, an toàn, phân chia sở hữu, tiết kiệm token |
| Hướng dẫn Claude | `CLAUDE.md` (import `AGENTS.md`) | Vai trò orchestrator |
| Rules Antigravity | `.agent/rules/nifinovel.md`, workflows `.agent/workflows/{ag-task,verify}.md` | Frontend |
| Skills dùng chung (Codex, Antigravity) | `.agents/skills/{design-lookup,supabase-migration,api-endpoint,ui-feature,verify}` | Quy trình chuẩn |
| Skills Claude | `.claude/skills/{delegate-codex,review-gate,phase-plan,design-lookup,verify}` | Điều phối |
| Hook Claude | `.claude/settings.json` + `.claude/hooks/*.mjs` | Chặn lệnh nguy hiểm/bí mật, lint file vừa sửa, nạp STATUS khi mở phiên |
| Codex | `.codex/config.toml`, `.codex/rules/nifinovel.rules` | Sandbox, không mạng, lọc env, execpolicy |
| MCP | `.mcp.json`: `next-devtools` | Lỗi runtime/compile của dev server Next 16 (`/_next/mcp`) |
| Thiết kế dạng text | `docs/design/` + `scripts/extract-design.sh` | Tra cứu bằng grep thay vì đọc PDF |
| Giao task Codex | `scripts/codex-task.sh` | Chạy nền, worktree riêng, output ngắn |

## Nên cài thêm (bạn chạy, theo giai đoạn)

### Ngay bây giờ
```bash
# Skill chính thức của Next.js (vòng sửa–kiểm tra với dev server + trình duyệt). Cài cho project:
npx skills add vercel/next.js --skill next-dev-loop
# Plugin LSP TypeScript cho Claude Code (điều hướng mã chính xác, ít phải grep/đọc file):
#   trong Claude Code: /plugin  → marketplace "claude-plugins-official" → typescript-lsp
```

### Giai đoạn P1 (khi đã có dự án Supabase dev)
Supabase MCP ở chế độ **read-only**, giới hạn 1 project dev (không bao giờ production):
```bash
claude mcp add --scope local --transport http supabase "https://mcp.supabase.com/mcp?project_ref=<DEV_REF>&read_only=true&features=database,docs,debugging,development"
codex mcp add supabase --url "https://mcp.supabase.com/mcp?project_ref=<DEV_REF>&read_only=true"
```
`--scope local` = chỉ trên máy bạn, không commit. Sau khi xong việc soi DB có thể `claude mcp remove supabase`.

### Giai đoạn P2–P4 (UI nhiều)
- Antigravity đã có trình duyệt tích hợp — không cần Playwright MCP cho nó.
- Claude chỉ cần chạy `pnpm exec playwright test`; tránh thêm Playwright MCP (rất nhiều tool) trừ khi cần gỡ lỗi UI tương tác.

### Giai đoạn P6 (hiệu năng)
```bash
npx skills add vercel/next.js --skill next-performance
npx skills add vercel/next.js --skill next-bundle-optimizer
```

### Plugin Claude Code hữu ích (cài qua `/plugin`, tùy chọn)
- `typescript-lsp` — điều hướng symbol, giảm đọc file.
- `security-guidance` — nhắc lỗi bảo mật khi sửa file (hợp với dự án nhiều RLS/auth).
- Các lệnh có sẵn đủ dùng: `/code-review`, `/security-review`, `/simplify` — không cần plugin review riêng.

Không khuyến nghị: Context7/MCP tài liệu cho Next.js (docs đã bundled đúng phiên bản trong `node_modules/next/dist/docs/`), MCP GitHub (dùng `gh` CLI), nhiều MCP chạy cùng lúc.

## Mẹo tiết kiệm token / tăng hiệu suất
- Claude: Sonnet cho điều phối; `/compact` hoặc phiên mới mỗi giai đoạn; `/context` để xem cái gì chiếm ngữ cảnh; tắt MCP không dùng bằng `/mcp`.
- Codex: `--effort low` cho việc cơ học (seed, đổi tên), `high` chỉ cho migration/RLS/AI/auth.
- Antigravity: Planning mode cho task mới; Fast mode cho sửa nhỏ sau review.
- Mỗi lần PDF thiết kế đổi phiên bản: `bash scripts/extract-design.sh docs/<pdf mới>` rồi kiểm tra số trang chương trong script.
