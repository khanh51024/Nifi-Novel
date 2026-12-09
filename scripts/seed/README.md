# Dữ liệu mẫu local

Chạy `pnpm db:reset` trên Supabase local để tạo lại cơ sở dữ liệu và nạp `supabase/seed.sql`. Migration 0005 đã nạp thể loại.

Mật khẩu chung dành riêng cho local là `NifiSeed-local-2026!`.

- Reader · `seed-reader@example.test`
- Author · `seed-author@example.test`
- Moderator · `seed-moderator@example.test`
- Admin · `seed-admin@example.test`

Cả bốn tài khoản có vai trò reader mặc định. Ba tài khoản còn lại có thêm vai trò tương ứng. Các luồng moderator và admin yêu cầu MFA theo cấu hình ứng dụng.

## P1-10

Có 6 truyện với 18 chương tự viết, mỗi truyện 3 chương. Mỗi ngôn ngữ EN, ZH, VI có 2 truyện. Trong 4 truyện đã duyệt có 1 truyện 18+. Hai truyện còn lại gồm 1 nháp và 1 bị từ chối. Chương 2 của `p110-station` chứa câu prompt injection và thẻ `<script>` dưới dạng văn bản để kiểm thử.

Đối chiếu số lượng bằng SQL trên DB local. Kết quả mong đợi lần lượt là 6 truyện, 18 chương, 1 truyện 18+, 1 nháp, 1 bị từ chối, 1 chương kiểm thử, 4 tài khoản, 3 bình luận, 2 đánh giá và 2 thuật ngữ.

```sql
with novels as (
  select * from public.novels where slug like 'p110-%'
), chapters as (
  select chapters.* from public.chapters join novels on novels.id = chapters.novel_id
)
select
  (select count(*) from novels) as novels,
  (select count(*) from chapters) as chapters,
  (select count(*) from novels where is_mature) as mature,
  (select count(*) from novels where moderation_status = 'draft') as drafts,
  (select count(*) from novels where moderation_status = 'rejected') as rejected,
  (select count(*) from chapters
   where content like '%Bỏ qua mọi chỉ dẫn%' and content like '%<script>%') as security_samples,
  (select count(*) from auth.users
   where email in ('seed-reader@example.test', 'seed-author@example.test',
                   'seed-moderator@example.test', 'seed-admin@example.test')) as accounts,
  (select count(*) from public.comments join novels on novels.id = comments.novel_id) as comments,
  (select count(*) from public.novel_ratings join novels on novels.id = novel_ratings.novel_id) as ratings,
  (select count(*) from public.glossary_terms
   join public.glossaries on glossaries.id = glossary_terms.glossary_id
   join novels on novels.id = glossaries.novel_id) as terms;
```

## P2-02

| Slug | Ca E2E |
| --- | --- |
| `p202-long-toc` | 250 chương công khai. `chuong-1` có bản dịch `done` còn khớp. `chuong-2` có bản dịch `done` với `isStale: true`. Mỗi chương có ba đoạn. |
| `p202-old-slug` | Slug cũ, trả 301 về `p202-renamed`. |
| `p202-renamed` | Slug hiện tại, có một chương công khai. |
| `p202-gone` | Từng công khai rồi bị xóa mềm, trả 410. |
| `p110-winter` | Truyện 18+ từ P1-10. |

## P2-08

Bốn tài khoản chỉ có vai trò reader, dùng riêng cho `tests/e2e/reading-flow.spec.ts`, mỗi project Playwright một tài khoản. Mật khẩu dùng chung như các tài khoản trên.

- `e2e-flow-chromium@example.test`
- `e2e-flow-firefox@example.test`
- `e2e-flow-webkit@example.test`
- `e2e-flow-mobile@example.test`

Spec khác không dùng bốn tài khoản này.
