---
name: supabase-migration
description: Viết hoặc sửa migration Supabase (bảng, enum, index, trigger, hàm private/api, RLS, grant, pg_cron) và kiểm thử pgTAP cho Nifi Novel. Dùng khi chạm vào thư mục supabase/.
---

# Migration Supabase

## Nguồn
- DDL đã kiểm thử ở Phụ lục B: `docs/design/sql/B1_01_schema.sql` … `B6_08_v6.sql` (bản trích từ PDF — dòng dài có thể bị ngắt, đối chiếu PDF trang 146–200 khi nghi ngờ).
- Đặc tả bảng: `docs/design/08-co-so-du-lieu.txt` §8.4; RLS §8.8; RPC §8.7; test §8.12.

## Quy tắc
1. Một file một mục đích, tên `supabase/migrations/<YYYYMMDDHHMMSS>_<ten>.sql` (dùng `supabase migration new <ten>`). Không sửa migration đã merge — tạo migration mới.
2. Lần đầu (P1-02) chuyển 01→05 rồi 08_v6 thành `0001…0006` giữ nguyên thứ tự; sửa lỗi ngắt dòng của PDF; không "cải tiến" logic khi chưa được giao.
3. Bảo mật mặc định (§8.1, §9):
   - Mọi bảng `public`: `enable row level security`; chỉ cấp `SELECT` (theo cột nếu có cột nội bộ) cho `anon`/`authenticated`. Không cấp INSERT/UPDATE/DELETE.
   - Hàm `api.*`: `security definer`, `set search_path = ''`, tên đầy đủ schema, nhận `p_actor uuid`, kiểm tra `banned_until`, vai trò, `private.check_rate_limit`. `revoke execute ... from public, anon, authenticated; grant execute ... to service_role`.
   - Policy dùng `(select auth.uid())` và hàm `stable`.
   - `alter default privileges` thu hồi EXECUTE với hàm mới (đã có ở 0001 — giữ nguyên).
4. Không `drop` dữ liệu trong migration nếu task không yêu cầu rõ.

## Kiểm thử
- pgTAP trong `supabase/tests/*.test.sql`; mỗi bảng: test policy được phép + bị từ chối theo vai trò; mỗi hàm `api.*`: thành công + bị từ chối; catalog test: `anon`/`authenticated` không có quyền ghi bảng nào, không EXECUTE hàm `api.*`.
- Chạy: `supabase db reset` (local) rồi `supabase test db`. Chỉ local — không bao giờ `--linked`/`db push`.
- Nếu Docker/Supabase local chưa chạy được: viết test, ghi `BLOCKED: cần supabase start` trong Kết quả, không giả là đã chạy.
