-- RAW EXTRACT Phụ lục B.5. 05_jobs_seed.sql từ docs/Nifi-Novel-Thiet-ke-v6.pdf
-- Dòng dài có thể bị PDF ngắt xuống dòng; đối chiếu PDF trước khi đưa vào supabase/migrations.

Job định kỳ (pg_cron) và dữ liệu khởi tạo.

-- =====================================================================
-- Nifi Novel - Migration 0005: tác vụ định kỳ (pg_cron) và dữ liệu khởi tạo
-- =====================================================================

-- Khóa dịch quá hạn quá 10 phút -> failed; chưa có đoạn nào thì hoàn hạn mức (C6).
create or replace function private.job_expire_translation_leases() returns int
language plpgsql security definer set search_path = '' as
$$
declare t record; n int := 0;
begin

   for t in select id from public.chapter_translations
                     where status = 'processing' and lease_until < now() - interval '10 minutes' loop

       perform api.fail_translation(t.id);
       n := n + 1;
   end loop;
   return n;
end $$;

-- Thông báo chương mới (L7): chỉ chương vừa công khai lần đầu, truyện đang công khai,
-- gộp theo truyện thành một thông báo chưa đọc, chạy nền thay vì trong giao dịch duyệt.
create or replace function private.job_dispatch_new_chapters() returns int
language plpgsql security definer set search_path = '' as
$$
declare v_n int;
begin

   with batch as (
       select c.id, c.novel_id, c.number from public.chapters c
         where c.published_at is not null and c.notified_at is null and c.moderation_status = 'approved'
            and c.deleted_at is null and private.novel_public(c.novel_id)
         order by c.published_at limit 1000
         for update skip locked),

   per_novel as (
       select novel_id, count(*) cnt, max(number) last_number, (array_agg(id order by number desc))[1]

last_id
          from batch group by novel_id),

   ins as (
       insert into public.notifications as n (user_id, type, novel_id, chapter_id, data)
       select f.user_id, 'new_chapter', p.novel_id, p.last_id,
                    jsonb_build_object('count', p.cnt, 'lastNumber', p.last_number)
          from per_novel p join public.favorites f on f.novel_id = p.novel_id and f.notify_new_chapter
         where private.notify_enabled(f.user_id, 'new_chapter')
       on conflict (user_id, novel_id) where type = 'new_chapter' and read_at is null
       do update set chapter_id = excluded.chapter_id, created_at = now(),
            data = jsonb_build_object('count', coalesce((n.data ->> 'count')::int, 0) + (excluded.data ->>

'count')::int,
                                                            'lastNumber', excluded.data -> 'lastNumber')

       returning 1)
   update public.chapters c set notified_at = now() from batch b where c.id = b.id;
   get diagnostics v_n = row_count;
   -- Chương công khai khi truyện chưa công khai: đánh dấu đã xử lý để không bắn lại về sau
   update public.chapters c set notified_at = now()

     where c.published_at is not null and c.notified_at is null
         and c.published_at < now() - interval '1 day' and not private.novel_public(c.novel_id);

   return v_n;
end $$;

create or replace function private.job_rollup_ai_usage(p_day date) returns void
language sql security definer set search_path = '' as
$$

   insert into public.ai_usage_daily (day, feature, provider, model, calls, failures, input_tokens,
output_tokens)

   select p_day, feature, provider, model, count(*), count(*) filter (where status <> 'ok'),
                sum(input_tokens), sum(output_tokens)

       from public.ai_usage
     where created_at >= (p_day::timestamp at time zone 'Asia/Ho_Chi_Minh')

         and created_at < ((p_day + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')
     group by feature, provider, model
   on conflict (day, feature, provider, model) do update set calls = excluded.calls, failures =
excluded.failures,

         input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens
$$;

create or replace function private.job_refresh_views_7d() returns void
language sql security definer set search_path = '' as
$$

   update public.novel_stats s set views_7d = coalesce(q.v, 0)
   from public.novel_stats s2
   left join (select novel_id, sum(views)::int v from public.novel_daily_stats

                         where day > private.vn_today() - 7 group by novel_id) q on q.novel_id = s2.novel_id
   where s.novel_id = s2.novel_id and s.views_7d is distinct from coalesce(q.v, 0)
$$;

-- Độ tin cậy (L2, R3): 1 = tài khoản >= 7 ngày; 2 = tài khoản >= 30 ngày, có >= 10 chương được KIỂM
DUYỆT VIÊN
-- duyệt (không tính chương tự duyệt, không tính bình luận vì bình luận sạch được công khai ngay) và
-- không bị từ chối nội dung trong 30 ngày. Không hạ mức 3 (QT đặt tay).
create or replace function private.job_recompute_trust() returns void
language sql security definer set search_path = '' as
$$

   update public.profiles p set trust_level = q.lvl
   from (

       select pr.id,
          case when pr.created_at > now() - interval '7 days' then 0
                    when pr.created_at <= now() - interval '30 days'
                     and (select count(distinct m.target_id) from public.moderation_queue m
                                  join public.chapters c on c.id = m.target_id join public.novels n on n.id =

c.novel_id
                                where m.target_type = 'chapter' and m.status = 'approved' and m.reviewer_id is not

null
                                    and n.uploader_id = pr.id and c.moderation_status = 'approved' and c.deleted_at is

null) >= 10
                     and not exists (select 1 from public.moderation_queue m
                                                    where m.status = 'rejected' and m.decided_at > now() - interval '30 days'
                                                        and private.target_owner(m.target_type, m.target_id) = pr.id)

                    then 2 else 1 end lvl
       from public.profiles pr where pr.trust_level < 3 and not pr.is_system) q
   where p.id = q.id and p.trust_level <> q.lvl
$$;

create or replace function private.job_cleanup() returns void
language plpgsql security definer set search_path = '' as
$$ begin

   delete from private.rate_limit where window_start < now() - interval '2 days';
   delete from private.idempotency_keys where created_at < now() - interval '24 hours';
   delete from public.notifications where read_at is not null and read_at < now() - interval '90 days';
   delete from public.ai_usage where created_at < now() - interval '90 days';
   delete from private.ai_quota_charges where day < private.vn_today() - 7;
   delete from private.ai_quota_daily where day < private.vn_today() - 30;
   -- T6: gợi ý thuật ngữ quá 30 ngày chưa xử lý
   delete from public.glossary_terms where status = 'proposed' and created_at < now() - interval '30
days';
end $$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function

   private.is_staff_session(), private.novel_visible(uuid), private.novel_public(uuid),
   private.owns_novel(uuid, uuid), private.is_staff(uuid)
   to anon, authenticated;

-- Lịch chạy (chỉ khi có pg_cron, như trên Supabase)

do $$

begin

if exists (select 1 from pg_extension where extname = 'pg_cron') then

perform cron.schedule('expire-translation-leases', '*/5 * * * *', 'select

private.job_expire_translation_leases()');

perform cron.schedule('dispatch-new-chapters',        '* * * * *', 'select

private.job_dispatch_new_chapters()');

perform cron.schedule('refresh-views-7d',             '15 * * * *', 'select

private.job_refresh_views_7d()');

perform cron.schedule('rollup-ai-usage',              '10 17 * * *', $c$select

private.job_rollup_ai_usage(private.vn_today() - 1)$c$);

perform cron.schedule('recompute-trust',              '20 17 * * *', 'select

private.job_recompute_trust()');

perform cron.schedule('cleanup',                      '30 17 * * *', 'select private.job_cleanup()');

end if;

end $$;

-- ---------------------------------------------------------------------
-- Dữ liệu khởi tạo
-- ---------------------------------------------------------------------
insert into public.genres (slug, name, sort_order) values

   ('tien-hiep','Tiên hiệp',1), ('huyen-huyen','Huyền huyễn',2), ('do-thi','Đô thị',3), ('kiem-
hiep','Kiếm hiệp',4),

   ('ngon-tinh','Ngôn tình',5), ('khoa-huyen','Khoa huyễn',6), ('lich-su','Lịch sử',7), ('dong-
nhan','Đồng nhân',8),

   ('fantasy','Fantasy',9), ('litrpg','LitRPG',10), ('romance','Lãng mạn',11), ('trinh-tham','Trinh
thám',12),

   ('kinh-di','Kinh dị',13), ('hai-huoc','Hài hước',14), ('hoc-duong','Học đường',15), ('xuyen-
khong','Xuyên không',16)
on conflict (slug) do nothing;

insert into public.app_config (key, value, is_public) values

('quota.translate_chars.reader',        '300000', true),

('quota.translate_chars.author',        '3000000', true),

   ('quota.translate_chars.moderator',  '3000000', false),
   ('quota.translate_chars.admin',
   ('ai.daily_budget_chars',            '10000000', false),
   ('ai.moderation_reserve_pct',
   ('ai.translate_lease_seconds',       '20000000', false),
   ('ai.providers.translate',
   ('rate.comment_per_minute',          '20',    false),
   ('rate.comment_per_day',
   ('rate.submit_per_hour.reader',      '120',   false),
   ('rate.submit_per_hour.author',
   ('rate.retranslate_per_day',         '["gemini","openrouter","grok"]', false),
   ('moderation.report_threshold',
   ('moderation.auto_approve_trust',    '5',     true),
   ('feature.maintenance',
   ('feature.giphy',                    '100',   true),
on conflict (key) do nothing;
                                        '0',     false),

                                        '5',     false),

                                        '50',    false),

                                        '3',     false),

                                        '2',     false),

                                        'false', true),

                                        'true',  true)

-- Tài khoản hệ thống: một dòng thật trong auth.users (do FK), khóa đăng nhập vĩnh viễn (4.10).
-- Trên Supabase tạo bằng Admin API (email không nhận thư, ban_duration rất dài) rồi chạy:
-- update public.profiles set is_system = true, trust_level = 3 where id = '<uuid>';

