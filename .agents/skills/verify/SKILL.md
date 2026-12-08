---
name: verify
description: Cổng chất lượng trước khi báo xong một task Nifi Novel — chạy lint, typecheck, test, build theo phạm vi thay đổi và báo cáo ngắn gọn.
---

# Verify

Chọn theo phạm vi thay đổi (nhanh → chậm), dừng ở lỗi đầu tiên và sửa:

| Đổi gì | Lệnh |
|---|---|
| Bất kỳ TS/TSX | `pnpm lint` và `pnpm typecheck` |
| `src/server`, `src/lib` | `pnpm test -- --reporter=dot` (khi đã có Vitest) |
| `supabase/` | `supabase db reset && supabase test db` (chỉ local) |
| Trang/route, `next.config.ts`, `proxy.ts` | `pnpm build 2>&1 \| tail -n 40` |
| Luồng người dùng | `pnpm exec playwright test <spec> --reporter=line` |

Tìm lỗi runtime khi dev server đang chạy: dùng MCP `next-devtools` (`get_errors`, `get_compilation_issues`) thay vì build lại toàn bộ.

Kiểm tra an toàn nhanh trên diff:
```bash
git diff --cached -U0 | grep -nE "dangerouslySetInnerHTML|service_role|SECRET|NEXT_PUBLIC_.*(SECRET|KEY_SECRET)|grant (insert|update|delete)|security invoker|eval\(" || echo "ok"
```

Báo cáo (≤ 8 dòng): lệnh → đạt/lỗi; lỗi còn lại + lý do. Không tuyên bố "đạt" cho lệnh chưa chạy.
