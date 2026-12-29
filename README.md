# Nifi Novel

Web đọc truyện, dịch truyện bằng AI (Anh/Trung → Việt), nghe đọc, bình luận và kiểm duyệt.
Next.js 16 · React 19 · Supabase · Tailwind 4 · Vercel.

## Chạy trên máy

Cần Node 22, pnpm và Docker Desktop đang chạy.

1. `pnpm install`
2. `pnpm db:start`, rồi `pnpm db:reset` để tạo bảng và dữ liệu mẫu (xóa dữ liệu local cũ).
3. Tạo file cấu hình local theo mẫu `.env.example`; khóa local lấy từ `pnpm exec supabase status`.
4. `pnpm dev` → <http://localhost:3000>

Kiểm tra: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:test`, `pnpm build`.

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/deploy.md](docs/deploy.md) | Triển khai lên Vercel + Supabase, ra bản mới, quay lui |
| [docs/release-checklist.md](docs/release-checklist.md) | Danh sách kiểm trước khi phát hành |
| [docs/ops/backup-restore.md](docs/ops/backup-restore.md) | Sao lưu và khôi phục DB |
| [docs/turnstile.md](docs/turnstile.md) | Khóa Turnstile, khóa thử |
| [docs/agent-plans/STATUS.md](docs/agent-plans/STATUS.md) | Tiến độ và quyết định |
| [AGENTS.md](AGENTS.md) | Kiến trúc và quy tắc cho người viết mã |
