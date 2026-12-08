-- =====================================================================
-- Nifi Novel - Migration 0006 (bản 6): thuật toán và tối ưu AI
--   6.1 Tìm kiếm: chuỗi tên đã bỏ dấu + trigram (gõ sai nhẹ), điểm liên quan tổng hợp
--   6.2 Xếp hạng: "Thịnh hành" giảm dần theo thời gian, "Đánh giá cao" theo trung bình Bayes
--   6.3 Gợi ý: bảng truyện tương tự (đồng đọc + thể loại), gợi ý cá nhân
--   6.4 Giới hạn tần suất cửa sổ trượt; hạn mức theo nhà cung cấp AI (RPM, TPM, RPD)
--   6.5 Dấu vân tay SimHash chống đăng trùng nội dung
--   6.6 Giải thích trạng thái nội dung cho chủ sở hữu
-- Chạy sau 0001..0005. Mọi hàm ghi vẫn ở schema api, chỉ service_role gọi.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 6.1 Tìm kiếm
-- ---------------------------------------------------------------------
alter table public.novels add column if not exists title_search text;
comment on column public.novels.title_search is
  'Tên, tên gốc, tên khác viết thường, bỏ dấu (trigger tính); dùng cho tìm gần đúng bằng trigram';
grant select (title_search) on public.novels to anon, authenticated;
create index if not exists novels_title_search_trgm on public.novels using gin (title_search extensions.gin_trgm_ops);

create or replace function private.tg_novel_before() returns trigger
language plpgsql set search_path = '' as
$$
begin
  new.search_vector :=
       setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.title, ''))), 'A')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.title_original, '') || ' '
                 || array_to_string(new.alt_titles, ' '))), 'A')
    || setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.author_name, ''))), 'B')
    || setweight(to_tsvector('simple', extensions.unaccent(left(coalesce(new.description, ''), 2000))), 'C');
  new.title_search := lower(extensions.unaccent(concat_ws(' ', new.title, new.title_original,
                                                          array_to_string(new.alt_titles, ' '))));
  if new.moderation_status = 'approved' and new.published_at is null then
    new.published_at := now();
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

-- Điền dữ liệu cũ mà không đổi updated_at
alter table public.novels disable trigger novels_before;
update public.novels set title_search = lower(extensions.unaccent(concat_ws(' ', title, title_original,
                                                                            array_to_string(alt_titles, ' '))))
 where title_search is null;
alter table public.novels enable trigger novels_before;

-- ---------------------------------------------------------------------
-- 6.2 Xếp hạng
-- ---------------------------------------------------------------------
alter table public.novel_stats
  add column if not exists trend_score  real not null default 0 check (trend_score >= 0),
  add column if not exists rating_score real not null default 0 check (rating_score between 0 and 5);
comment on column public.novel_stats.trend_score is
  'Điểm thịnh hành: lượt xem và lượt yêu thích 14 ngày, giảm một nửa sau mỗi rank.trend_half_life_days ngày';
comment on column public.novel_stats.rating_score is
  'Điểm đánh giá trung bình Bayes (m lượt ảo bằng điểm trung bình toàn hệ thống); 0 khi dưới rank.rating_min_votes lượt';
create index if not exists novel_stats_trend_idx  on public.novel_stats(trend_score desc, novel_id);
create index if not exists novel_stats_rating_idx on public.novel_stats(rating_score desc, novel_id);

insert into public.app_config (key, value, is_public) values
  ('rank.trend_half_life_days',  '2',   false),
  ('rank.trend_favorite_weight', '3',   false),
  ('rank.rating_prior_votes',    '10',  false),
  ('rank.rating_min_votes',      '3',   false),
  ('rank.similar_top_k',         '12',  false),
  ('rank.coread_min_support',    '3',   false),
  ('rank.coread_max_items_per_user', '200', false),
  ('rank.genre_pool_size',       '200', false),
  ('rate.explain_per_minute',    '30',  false),
  ('ai.limits.gemini',      '{"rpm": 10, "tpm": 250000, "rpd": 250}', false),
  ('ai.limits.openrouter',  '{"rpm": 20, "tpm": 0, "rpd": 50}',       false),
  ('ai.limits.grok',        '{"rpm": 60, "tpm": 0, "rpd": 0}',        false)
on conflict (key) do nothing;

-- Chạy mỗi giờ (thay thân hàm job_refresh_views_7d, giữ nguyên lịch pg_cron 'refresh-views-7d').
create or replace function private.job_refresh_rankings() returns void
language plpgsql security definer set search_path = '' as
$$
declare
  v_half   real := greatest(private.config_int('rank.trend_half_life_days', 2), 1);
  v_favw   real := private.config_int('rank.trend_favorite_weight', 3);
  v_m      real := private.config_int('rank.rating_prior_votes', 10);
  v_min    int  := private.config_int('rank.rating_min_votes', 3);
  v_c      real;
begin
  -- Điểm trung bình toàn hệ thống C (chỉ truyện công khai)
  select coalesce(sum(s.rating_sum)::real / nullif(sum(s.rating_count), 0), 3)
    into v_c
    from public.novel_stats s join public.novels n on n.id = s.novel_id
   where n.moderation_status = 'approved' and n.deleted_at is null;

  with v as (
    select novel_id,
           sum(views) filter (where day > private.vn_today() - 7)::int as v7,
           sum(views * power(0.5, (private.vn_today() - day) / v_half)) as tv
      from public.novel_daily_stats
     where day > private.vn_today() - 14
     group by novel_id),
  f as (
    select novel_id,
           sum(power(0.5, extract(epoch from now() - created_at) / 86400.0 / v_half)) as tf
      from public.favorites
     where created_at > now() - interval '14 days'
     group by novel_id),
  calc as (
    select s.novel_id,
           coalesce(v.v7, 0) as v7,
           round((coalesce(v.tv, 0) + v_favw * coalesce(f.tf, 0))::numeric, 3)::real as trend,
           case when s.rating_count >= v_min
                then round(((v_m * v_c + s.rating_sum) / (v_m + s.rating_count))::numeric, 4)::real
                else 0 end as rscore
      from public.novel_stats s
      left join v on v.novel_id = s.novel_id
      left join f on f.novel_id = s.novel_id)
  update public.novel_stats s
     set views_7d = c.v7, trend_score = c.trend, rating_score = c.rscore
    from calc c
   where s.novel_id = c.novel_id
     and (s.views_7d, s.trend_score, s.rating_score) is distinct from (c.v7, c.trend, c.rscore);
end $$;

create or replace function private.job_refresh_views_7d() returns void
language sql security definer set search_path = '' as
$$ select private.job_refresh_rankings() $$;

-- Tìm kiếm v6: cùng chữ ký và kiểu trả về với bản 5.
--   relevance = 0,6 x ts_rank_cd (chuẩn hóa 32 về 0..1) + 0,3 x word_similarity(tên) + 0,1 x độ phổ biến
--   Khớp khi: full-text khớp, HOẶC từ khóa gần đúng với tên (gõ sai nhẹ, <%), HOẶC trigram tên gốc.
create or replace function public.search_novels(
  p_q text default null, p_genres smallint[] default null, p_status public.novel_status default null,
  p_lang public.lang default null, p_vi_only boolean default false, p_min_chapters int default 0,
  p_author text default null, p_sort text default 'updated',
  p_after_value double precision default null, p_after_id uuid default null, p_limit int default 20)
returns table (id uuid, slug text, title text, title_original text, cover_path text, status public.novel_status,
  source_lang public.lang, is_mature boolean, chapter_count int, translated_chapter_count int, favorite_count int,
  rating_avg numeric, latest_chapter_at timestamptz, sort_value double precision)
language sql stable security invoker set search_path = '' as
$$
  with p as (
    select nullif(btrim(left(p_q, 200)), '') as raw,
           lower(extensions.unaccent(nullif(btrim(left(p_q, 200)), ''))) as norm),
  t as (select p.raw, p.norm, case when p.norm is not null then websearch_to_tsquery('simple', p.norm) end as tsq from p),
  q as (
    select n.id, n.slug, n.title, n.title_original, n.cover_path, n.status, n.source_lang, n.is_mature,
           s.chapter_count, s.translated_chapter_count, s.favorite_count,
           case when s.rating_count > 0 then round(s.rating_sum::numeric / s.rating_count, 2) end rating_avg,
           s.latest_chapter_at,
           case
             when p_sort = 'new'       then extract(epoch from n.published_at)
             when p_sort = 'favorites' then s.favorite_count::double precision
             when p_sort = 'views'     then s.views_7d::double precision
             when p_sort = 'trending'  then s.trend_score::double precision
             when p_sort = 'rating'    then s.rating_score::double precision
             when p_sort = 'relevance' and t.norm is not null then
                  round((0.6 * ts_rank_cd(n.search_vector, t.tsq, 32)
                       + 0.3 * extensions.word_similarity(t.norm, coalesce(n.title_search, ''))
                       + 0.1 * least(ln(1 + s.favorite_count) / ln(10001), 1))::numeric, 6)::double precision
             else extract(epoch from coalesce(s.latest_chapter_at, n.published_at))
           end as sort_value
    from t, public.novels n join public.novel_stats s on s.novel_id = n.id
    where (t.norm is null
           or n.search_vector @@ t.tsq
           or t.norm operator(extensions.<%) n.title_search
           or n.title_original operator(extensions.%) t.raw)
      and (p_genres is null or exists (select 1 from public.novel_genres g where g.novel_id = n.id and g.genre_id = any (p_genres)))
      and (p_status is null or n.status = p_status)
      and (p_lang is null or n.source_lang = p_lang)
      and (not p_vi_only or n.source_lang = 'vi' or s.translated_chapter_count > 0)
      and s.chapter_count >= coalesce(p_min_chapters, 0)
      and (p_author is null or n.author_name ilike replace(replace(replace(left(p_author, 200), '\', '\\'), '%', '\%'), '_', '\_'))
      and n.moderation_status = 'approved' and n.deleted_at is null and not n.author_hidden)
  select * from q
  where p_after_value is null or (q.sort_value, q.id) < (p_after_value, p_after_id)
  order by q.sort_value desc nulls last, q.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

-- ---------------------------------------------------------------------
-- 6.3 Gợi ý truyện
-- ---------------------------------------------------------------------
create table if not exists public.novel_similar (
  novel_id    uuid not null references public.novels(id) on delete cascade,
  similar_id  uuid not null references public.novels(id) on delete cascade,
  score       real not null check (score between 0 and 1),
  coread      real not null default 0 check (coread between 0 and 1),
  genre_jac   real not null default 0 check (genre_jac between 0 and 1),
  computed_at timestamptz not null default now(),
  primary key (novel_id, similar_id),
  check (novel_id <> similar_id)
);
comment on table  public.novel_similar is 'Top K truyện tương tự của mỗi truyện, pg_cron tính lại mỗi đêm';
comment on column public.novel_similar.novel_id is 'Truyện gốc';
comment on column public.novel_similar.similar_id is 'Truyện tương tự';
comment on column public.novel_similar.score is 'Điểm tổng hợp 0,6 x đồng đọc + 0,3 x Jaccard thể loại + 0,1 x cùng ngôn ngữ';
comment on column public.novel_similar.coread is 'Độ tương đồng cosine theo tập người đọc (yêu thích, lịch sử đọc)';
comment on column public.novel_similar.genre_jac is 'Hệ số Jaccard của tập thể loại';
comment on column public.novel_similar.computed_at is 'Thời điểm tính';
create index if not exists novel_similar_similar_idx on public.novel_similar(similar_id);
create index if not exists novel_similar_rank_idx on public.novel_similar(novel_id, score desc);

alter table public.novel_similar enable row level security;
revoke all on public.novel_similar from public, anon, authenticated;
grant select on public.novel_similar to anon, authenticated;
grant all on public.novel_similar to service_role;
create policy novel_similar_read on public.novel_similar for select to anon, authenticated
  using (private.novel_visible(novel_id) and private.novel_visible(similar_id));

-- Độ phức tạp: đồng đọc O(sum k_u^2) với k_u <= rank.coread_max_items_per_user;
-- thể loại chỉ ghép với "bể" rank.genre_pool_size truyện phổ biến nhất mỗi thể loại, nên O(N x pool x số thể loại).
create or replace function private.job_compute_similar() returns int
language plpgsql security definer set search_path = '' as
$$
declare
  v_k    int := private.config_int('rank.similar_top_k', 12);
  v_sup  int := private.config_int('rank.coread_min_support', 3);
  v_cap  int := private.config_int('rank.coread_max_items_per_user', 200);
  v_pool int := private.config_int('rank.genre_pool_size', 200);
  v_rows int;
begin
  create temp table pub on commit drop as
    select n.id, n.source_lang from public.novels n
     where n.moderation_status = 'approved' and n.deleted_at is null and not n.author_hidden;
  create unique index on pub(id);

  create temp table ui on commit drop as
    select user_id, novel_id from (
      select x.user_id, x.novel_id,
             row_number() over (partition by x.user_id order by max(x.ts) desc) rn
        from (select f.user_id, f.novel_id, f.created_at ts from public.favorites f
              union all
              select r.user_id, r.novel_id, r.updated_at from public.reading_progress r) x
        join pub on pub.id = x.novel_id
       group by x.user_id, x.novel_id) y
     where rn <= v_cap;
  create index on ui(user_id);

  create temp table cand on commit drop as
  with deg as (select novel_id, count(*)::real d from ui group by novel_id),
  co as (
    select a.novel_id x, b.novel_id y, count(*)::real k
      from ui a join ui b on a.user_id = b.user_id and a.novel_id <> b.novel_id
     group by 1, 2 having count(*) >= v_sup),
  gcount as (select g.novel_id, count(*)::real c from public.novel_genres g join pub on pub.id = g.novel_id group by 1),
  pool as (
    select genre_id, novel_id from (
      select g.genre_id, g.novel_id,
             row_number() over (partition by g.genre_id order by s.trend_score desc, s.favorite_count desc, g.novel_id) rn
        from public.novel_genres g join pub on pub.id = g.novel_id join public.novel_stats s on s.novel_id = g.novel_id) z
     where rn <= v_pool),
  gen as (
    select a.novel_id x, b.novel_id y, count(*)::real inter
      from public.novel_genres a join pub on pub.id = a.novel_id
      join pool b on b.genre_id = a.genre_id and b.novel_id <> a.novel_id
     group by 1, 2),
  pairs as (select x, y from co union select x, y from gen)
  select p.x, p.y,
         coalesce(co.k / sqrt(dx.d * dy.d), 0)::real as coread,
         coalesce(gen.inter / nullif(gx.c + gy.c - gen.inter, 0), 0)::real as jac,
         (px.source_lang = py.source_lang) as same_lang
    from pairs p
    join pub px on px.id = p.x join pub py on py.id = p.y
    left join co  on co.x = p.x and co.y = p.y
    left join gen on gen.x = p.x and gen.y = p.y
    left join deg dx on dx.novel_id = p.x left join deg dy on dy.novel_id = p.y
    left join gcount gx on gx.novel_id = p.x left join gcount gy on gy.novel_id = p.y;

  delete from public.novel_similar;
  insert into public.novel_similar (novel_id, similar_id, score, coread, genre_jac)
  select x, y, sc, least(coread, 1), least(jac, 1) from (
    select x, y, coread, jac,
           least(0.6 * least(coread, 1) + 0.3 * least(jac, 1) + case when same_lang then 0.1 else 0 end, 1)::real sc,
           row_number() over (partition by x order by 0.6 * coread + 0.3 * jac + case when same_lang then 0.1 else 0 end desc, y) rn
      from cand) r
   where rn <= v_k and sc > 0.1;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- Đọc công khai (SECURITY INVOKER: RLS của novels, novel_similar vẫn áp dụng)
create or replace function public.get_similar_novels(p_novel uuid, p_limit int default 12)
returns table (id uuid, slug text, title text, cover_path text, score real)
language sql stable security invoker set search_path = '' as
$$
  select n.id, n.slug, n.title, n.cover_path, ns.score
    from public.novel_similar ns join public.novels n on n.id = ns.similar_id
   where ns.novel_id = p_novel
   order by ns.score desc, n.id
   limit least(greatest(coalesce(p_limit, 12), 1), 24)
$$;

-- Gợi ý cá nhân: cộng điểm tương tự từ tối đa 30 truyện người dùng tương tác gần nhất,
-- trọng số giảm theo thời gian (nửa đời 30 ngày), bỏ truyện đã đọc hoặc đã yêu thích.
-- Không có hạt giống (người mới) thì trả rỗng, giao diện dùng "Thịnh hành" thay thế. Chỉ cho authenticated.
create or replace function public.recommend_for_me(p_limit int default 20)
returns table (id uuid, slug text, title text, cover_path text, score real)
language sql stable security invoker set search_path = '' as
$$
  with me as (select (select auth.uid()) uid),
  seeds as (
    select novel_id, max(w) w from (
      select f.novel_id, power(0.5, extract(epoch from now() - f.created_at) / 86400.0 / 30) * 1.5 w
        from public.favorites f, me where f.user_id = me.uid
      union all
      select r.novel_id, power(0.5, extract(epoch from now() - r.updated_at) / 86400.0 / 30) * (0.5 + r.percent) w
        from public.reading_progress r, me where r.user_id = me.uid) s
    group by novel_id order by max(w) desc limit 30),
  cand as (
    select ns.similar_id, sum(ns.score * seeds.w)::real sc
      from seeds join public.novel_similar ns on ns.novel_id = seeds.novel_id
     group by ns.similar_id)
  select n.id, n.slug, n.title, n.cover_path, cand.sc
    from cand join public.novels n on n.id = cand.similar_id, me
   where not exists (select 1 from public.favorites f where f.user_id = me.uid and f.novel_id = n.id)
     and not exists (select 1 from public.reading_progress r where r.user_id = me.uid and r.novel_id = n.id)
   order by cand.sc desc, n.id
   limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

grant execute on function public.get_similar_novels(uuid, int) to anon, authenticated, service_role;
revoke all on function public.recommend_for_me(int) from public, anon;
grant execute on function public.recommend_for_me(int) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6.4 Giới hạn tần suất: cửa sổ trượt (ước lượng từ hai cửa sổ cố định)
--   ước lượng = số lần cửa sổ trước x (1 - phần đã trôi của cửa sổ hiện tại) + số lần cửa sổ hiện tại
--   Chặn được kiểu dồn 2 x giới hạn quanh ranh giới cửa sổ cố định; vẫn chỉ 1 dòng mỗi khóa mỗi cửa sổ.
-- ---------------------------------------------------------------------
create or replace function private.rl_estimate(p_key text, p_window_seconds int, out est real, out win_start timestamptz)
language plpgsql security definer set search_path = '' as
$$
declare
  v_now  double precision := extract(epoch from clock_timestamp());
  v_s    double precision := floor(v_now / p_window_seconds) * p_window_seconds;
  v_cur  int; v_prev int;
begin
  win_start := to_timestamp(v_s);
  -- khóa dòng hiện tại để các giao dịch đồng thời xếp hàng
  insert into private.rate_limit as r (key, window_start, hits) values (p_key, win_start, 0)
  on conflict (key, window_start) do update set hits = r.hits
  returning hits into v_cur;
  select hits into v_prev from private.rate_limit where key = p_key and window_start = to_timestamp(v_s - p_window_seconds);
  est := coalesce(v_prev, 0) * (1 - (v_now - v_s) / p_window_seconds) + v_cur;
end $$;

create or replace function private.check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as
$$
declare e real; w timestamptz;
begin
  select est, win_start into e, w from private.rl_estimate(p_key, p_window_seconds);
  update private.rate_limit set hits = hits + 1 where key = p_key and window_start = w;
  return e + 1 <= p_limit;
end $$;
comment on function private.check_rate_limit(text, int, int) is
  'Giới hạn tần suất cửa sổ trượt (ước lượng hai cửa sổ); trả false khi vượt. Lần bị chặn vẫn được đếm';

-- Hạn mức nhà cung cấp AI dùng chung giữa mọi hàm serverless: kiểm tra RPM, TPM (cửa sổ trượt 60 giây)
-- và RPD (theo ngày giờ Thái Bình Dương, như cách Gemini làm mới hạn mức ngày). Chỉ trừ khi cả ba còn chỗ;
-- hết chỗ thì trả ok=false và số giây nên chờ để AI Gateway chọn nhà cung cấp khác thay vì nhận 429.
create or replace function api.ai_reserve_capacity(p_provider public.ai_provider, p_tokens int)
returns jsonb language plpgsql security definer set search_path = '' as
$$
declare
  cfg   jsonb := coalesce((select value from public.app_config where key = 'ai.limits.' || p_provider::text), '{}');
  v_rpm int := coalesce((cfg->>'rpm')::int, 0);
  v_tpm int := coalesce((cfg->>'tpm')::int, 0);
  v_rpd int := coalesce((cfg->>'rpd')::int, 0);
  v_day timestamptz := (date_trunc('day', now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles';
  k     text := 'ai:' || p_provider::text;
  e_rpm real := 0; w_rpm timestamptz; e_tpm real := 0; w_tpm timestamptz; v_used int := 0;
begin
  if p_tokens is null or p_tokens < 0 or p_tokens > 2000000 then perform private.raise('PT400', 'Số token không hợp lệ'); end if;
  if v_rpd > 0 then
    insert into private.rate_limit as r (key, window_start, hits) values (k || ':rpd', v_day, 0)
    on conflict (key, window_start) do update set hits = r.hits returning hits into v_used;
    if v_used + 1 > v_rpd then
      return jsonb_build_object('ok', false, 'reason', 'rpd',
        'retryAfter', ceil(extract(epoch from v_day + interval '1 day' - now())));
    end if;
  end if;
  if v_rpm > 0 then select est, win_start into e_rpm, w_rpm from private.rl_estimate(k || ':rpm', 60); end if;
  if v_tpm > 0 then select est, win_start into e_tpm, w_tpm from private.rl_estimate(k || ':tpm', 60); end if;
  if (v_rpm > 0 and e_rpm + 1 > v_rpm) or (v_tpm > 0 and e_tpm + p_tokens > v_tpm) then
    return jsonb_build_object('ok', false, 'reason', case when v_rpm > 0 and e_rpm + 1 > v_rpm then 'rpm' else 'tpm' end,
                              'retryAfter', 60 - floor(extract(epoch from now())::numeric % 60));
  end if;
  if v_rpd > 0 then update private.rate_limit set hits = hits + 1 where key = k || ':rpd' and window_start = v_day; end if;
  if v_rpm > 0 then update private.rate_limit set hits = hits + 1 where key = k || ':rpm' and window_start = w_rpm; end if;
  if v_tpm > 0 then update private.rate_limit set hits = hits + p_tokens where key = k || ':tpm' and window_start = w_tpm; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Theo dõi hiệu quả tối ưu AI: token lấy từ cache ngầm của nhà cung cấp, thời gian tới byte đầu tiên
alter table public.ai_usage
  add column if not exists cached_tokens int not null default 0 check (cached_tokens >= 0),
  add column if not exists ttft_ms int check (ttft_ms >= 0);
comment on column public.ai_usage.cached_tokens is 'Số token đầu vào được tính từ cache của nhà cung cấp (nếu nhà cung cấp trả về)';
comment on column public.ai_usage.ttft_ms is 'Thời gian từ lúc gửi tới khi nhận phần đầu tiên của luồng trả về (ms)';

-- ---------------------------------------------------------------------
-- 6.5 Dấu vân tay SimHash 64 bit chống đăng trùng nội dung
--   Máy chủ tính SimHash (shingle 5 ký tự sau chuẩn hóa) bằng TypeScript rồi gọi api.set_chapter_fingerprint.
--   Chia 64 bit thành 4 dải 16 bit: hai dấu vân tay lệch <= 3 bit chắc chắn trùng ít nhất một dải
--   (nguyên lý chuồng bồ câu), nên chỉ cần tra 4 index B-tree rồi tính khoảng cách Hamming trên ứng viên.
-- ---------------------------------------------------------------------
create table if not exists private.chapter_fingerprints (
  chapter_id   uuid primary key references public.chapters(id) on delete cascade,
  novel_id     uuid not null references public.novels(id) on delete cascade,
  content_hash bytea not null,
  simhash      bigint not null,
  b0 int not null, b1 int not null, b2 int not null, b3 int not null,
  computed_at  timestamptz not null default now()
);
comment on table private.chapter_fingerprints is 'SimHash nội dung chương, chia 4 dải 16 bit để tra gần đúng';
create index if not exists chapter_fp_b0 on private.chapter_fingerprints(b0);
create index if not exists chapter_fp_b1 on private.chapter_fingerprints(b1);
create index if not exists chapter_fp_b2 on private.chapter_fingerprints(b2);
create index if not exists chapter_fp_b3 on private.chapter_fingerprints(b3);
create index if not exists chapter_fp_novel on private.chapter_fingerprints(novel_id);
create index if not exists chapter_fp_hash on private.chapter_fingerprints(content_hash);
revoke all on private.chapter_fingerprints from public, anon, authenticated;
grant all on private.chapter_fingerprints to service_role;

-- Trả các chương ở truyện của NGƯỜI KHÁC có nội dung trùng hoặc gần trùng (Hamming <= p_max_distance).
-- Kết quả chỉ dành cho máy chủ và kiểm duyệt viên: máy chủ ghi vào auto_result của mục hàng chờ
-- ({"duplicate": [...]}) để buộc người duyệt xem; không trả mã chương của người khác cho tác giả.
create or replace function api.set_chapter_fingerprint(p_actor uuid, p_chapter uuid, p_content_hash bytea,
  p_simhash bigint, p_max_distance int default 3) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare c public.chapters; v_owner uuid; v jsonb;
  m bigint := 65535;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into c from public.chapters where id = p_chapter;
  if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  select uploader_id into v_owner from public.novels where id = c.novel_id;
  if v_owner <> p_actor and not private.is_staff(p_actor) then perform private.raise('PT403', 'Không phải chương của bạn'); end if;
  if c.content_hash <> p_content_hash then perform private.raise('PT409', 'Nội dung chương đã thay đổi, hãy tính lại'); end if;
  insert into private.chapter_fingerprints (chapter_id, novel_id, content_hash, simhash, b0, b1, b2, b3)
  values (p_chapter, c.novel_id, p_content_hash, p_simhash,
          (p_simhash & m)::int, ((p_simhash >> 16) & m)::int, ((p_simhash >> 32) & m)::int, ((p_simhash >> 48) & m)::int)
  on conflict (chapter_id) do update set content_hash = excluded.content_hash, simhash = excluded.simhash,
     b0 = excluded.b0, b1 = excluded.b1, b2 = excluded.b2, b3 = excluded.b3, computed_at = now();

  select coalesce(jsonb_agg(jsonb_build_object('chapterId', x.chapter_id, 'novelId', x.novel_id, 'distance', x.d)
                            order by x.d), '[]') into v
  from (
    select f.chapter_id, f.novel_id,
           case when f.content_hash = p_content_hash then 0
                else bit_count((f.simhash # p_simhash)::bit(64))::int end d
      from private.chapter_fingerprints f
      join public.novels n on n.id = f.novel_id
     where f.chapter_id <> p_chapter
       and n.uploader_id <> v_owner and n.deleted_at is null
       and (f.content_hash = p_content_hash
            or f.b0 = (p_simhash & m)::int or f.b1 = ((p_simhash >> 16) & m)::int
            or f.b2 = ((p_simhash >> 32) & m)::int or f.b3 = ((p_simhash >> 48) & m)::int)
     order by 3 limit 50) x
  where x.d <= least(greatest(coalesce(p_max_distance, 3), 0), 3);
  return jsonb_build_object('matches', v);
end $$;

-- ---------------------------------------------------------------------
-- 6.6 Giải thích trạng thái nội dung (nền cho trang "Vì sao nội dung của tôi không hiển thị" và chatbot)
--   Chủ sở hữu, KD, QT: nhận mã lý do có cấu trúc + lý do quyết định gần nhất + có kháng nghị được không.
--   Người khác: chỉ biết "đang hiển thị" hoặc "không có sẵn" (không phân biệt nháp, bị gỡ, không tồn tại).
--   Không trả mã người duyệt, điểm AI, người báo cáo.
-- ---------------------------------------------------------------------
create or replace function api.explain_content_status(p_actor uuid, p_type public.target_type, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as
$$
declare
  v_owner uuid; v_staff boolean; v_reasons text[] := '{}'; v_status public.moderation_status;
  n public.novels; c public.chapters; cm public.comments; q public.moderation_queue; v_pending boolean;
  v_public boolean := false; v_novel uuid;
begin
  perform private.set_actor(p_actor);
  if p_actor is not null then
    perform private.assert_active(p_actor);
    perform private.enforce_rate_limit('explain:' || p_actor, private.config_int('rate.explain_per_minute', 30), 60);
  end if;
  if p_type not in ('novel', 'chapter', 'comment') then perform private.raise('PT400', 'Loại đối tượng không hỗ trợ'); end if;
  v_owner := private.target_owner(p_type, p_id);
  v_staff := p_actor is not null and private.is_staff(p_actor);

  if p_type = 'novel' then
    select * into n from public.novels where id = p_id;
    v_novel := p_id;
  elsif p_type = 'chapter' then
    select * into c from public.chapters where id = p_id;
    if found then select * into n from public.novels where id = c.novel_id; v_novel := c.novel_id; end if;
  else
    select * into cm from public.comments where id = p_id;
  end if;
  v_public := case p_type
    when 'novel'   then private.novel_public(p_id)
    when 'chapter' then c.id is not null and c.moderation_status = 'approved' and c.deleted_at is null and private.novel_public(c.novel_id)
    else cm.id is not null and cm.moderation_status = 'approved' and cm.deleted_at is null end;

  if p_actor is null or (v_owner is distinct from p_actor and not v_staff) then
    return jsonb_build_object('visible', v_public, 'reasons',
      case when v_public then '[]'::jsonb else '["NOT_AVAILABLE"]'::jsonb end);
  end if;

  if n.id is not null then
    if n.deleted_at is not null then v_reasons := array_append(v_reasons, 'NOVEL_DELETED'); end if;
    if n.author_hidden then v_reasons := array_append(v_reasons, 'NOVEL_HIDDEN_BY_AUTHOR'); end if;
    if n.moderation_status <> 'approved' then v_reasons := v_reasons || ('NOVEL_' || upper(n.moderation_status::text)); end if;
    if n.is_mature then v_reasons := array_append(v_reasons, 'MATURE_ONLY'); end if;
    if p_type = 'novel' and not exists (select 1 from public.chapters x where x.novel_id = n.id
                                         and x.moderation_status = 'approved' and x.deleted_at is null) then
      v_reasons := array_append(v_reasons, 'NO_PUBLIC_CHAPTER');
    end if;
    if exists (select 1 from public.novel_revisions r where r.novel_id = n.id and r.status = 'pending') then
      v_reasons := array_append(v_reasons, 'NOVEL_REVISION_PENDING');
    end if;
  end if;
  if p_type = 'chapter' and c.id is not null then
    if c.deleted_at is not null then v_reasons := array_append(v_reasons, 'CHAPTER_DELETED'); end if;
    if c.moderation_status <> 'approved' then v_reasons := v_reasons || ('CHAPTER_' || upper(c.moderation_status::text)); end if;
    if exists (select 1 from public.chapter_revisions r where r.chapter_id = c.id and r.status = 'pending') then
      v_reasons := array_append(v_reasons, 'CHAPTER_REVISION_PENDING');
    end if;
  end if;
  if p_type = 'comment' and cm.id is not null then
    if cm.deleted_at is not null then v_reasons := array_append(v_reasons, 'COMMENT_DELETED'); end if;
    if cm.moderation_status <> 'approved' then v_reasons := v_reasons || ('COMMENT_' || upper(cm.moderation_status::text)); end if;
  end if;

  select * into q from public.moderation_queue
   where target_type = p_type and target_id = p_id and status <> 'pending'
   order by decided_at desc nulls last, created_at desc limit 1;
  v_pending := exists (select 1 from public.moderation_queue where target_type = p_type and target_id = p_id and status = 'pending');

  return jsonb_build_object(
    'visible', v_public,
    'reasons', to_jsonb(v_reasons),
    'pendingReview', v_pending,
    'lastDecision', case when q.id is null then null else jsonb_build_object(
        'queueId', q.id, 'status', q.status, 'source', q.source, 'decidedAt', q.decided_at,
        'byHuman', q.reviewer_id is not null,
        'reason', q.decision_reason,
        'category', q.auto_result->>'category') end,
    'canAppeal', q.id is not null and q.status = 'rejected' and q.source <> 'appeal' and not v_pending
                 and not exists (select 1 from public.moderation_queue a where a.appeal_of = q.id));
end $$;

revoke all on all functions in schema api from public, anon, authenticated;
grant execute on all functions in schema api to service_role;
revoke all on function private.job_refresh_rankings(), private.job_compute_similar(),
  private.rl_estimate(text, int) from public, anon, authenticated;

-- Lịch chạy (chỉ khi có pg_cron). 'refresh-views-7d' giữ nguyên lịch, nay gọi job_refresh_rankings.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('compute-similar', '40 17 * * *', 'select private.job_compute_similar()');
  end if;
end $$;
