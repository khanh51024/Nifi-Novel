---
name: api-endpoint
description: Tạo hoặc sửa Route Handler /api/v1 và module nghiệp vụ src/server cho Nifi Novel (Zod, xác thực getClaims, gọi RPC api.* bằng secret key, lỗi RFC 9457, rate limit, idempotency, test Vitest).
---

# Endpoint `/api/v1`

Đọc trước: `node_modules/next/dist/docs/app/getting-started/route-handlers.md`, thiết kế `docs/design/07-api.txt` (grep endpoint), §12.1 mã lỗi.

## Cấu trúc
```
src/app/api/v1/<resource>/route.ts      # mỏng: parse → gọi service → trả JSON
src/server/http/with-api.ts             # bọc chung: requestId, bắt lỗi, map lỗi → RFC 9457, log không lộ stack
src/server/auth/get-actor.ts            # getClaims() (KHÔNG getSession), aal, banned
src/server/services/<domain>.ts         # nghiệp vụ, gọi repository
src/server/db/rpc.ts                    # client service-role (server-only) gọi api.* với p_actor
src/lib/schemas/<domain>.ts             # Zod: input + output; dùng chung FE
src/lib/contracts/<domain>.ts           # type request/response xuất cho frontend
```
Mọi file trong `src/server/**` bắt đầu bằng `import "server-only";`.

## Quy tắc
- GET công khai đọc qua Data API/RPC đọc; thêm `Cache-Control` theo §10.1 khi phù hợp.
- Ghi: chỉ POST/PUT/PATCH/DELETE; kiểm tra header `Origin` cùng site; Zod `.strict()` cho body; userId lấy từ JWT, không từ body.
- Map lỗi Postgres: `PT429` → 429 + `Retry-After`; vi phạm unique/check → 409/400; RLS/không thấy → 404 (không lộ tồn tại); quyền → 403.
- POST tạo bình luận/báo cáo nhận `Idempotency-Key` (§7.1).
- Không trả stack trace, SQL, tên nhà cung cấp AI trong lỗi.
- Đầu ra AI và nội dung người dùng: coi là dữ liệu không tin cậy; validate bằng Zod trước khi lưu/trả.

## Test (Vitest)
- Mỗi endpoint ≥ 1 test thành công + 1 test bị từ chối (chưa đăng nhập / sai quyền / Zod lỗi / rate limit).
- Mock nhà cung cấp AI và GIPHY; không gọi mạng thật trong test.
