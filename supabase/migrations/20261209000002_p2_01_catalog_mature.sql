-- Keep the public read RPCs under RLS and filter age-restricted rows before pagination.
drop function public.search_novels(text, smallint[], public.novel_status, public.lang, boolean, int, text, text,
  double precision, uuid, int);
drop function public.get_similar_novels(uuid, int);

create function public.search_novels(
  p_q text default null, p_genres smallint[] default null, p_status public.novel_status default null,
  p_lang public.lang default null, p_vi_only boolean default false, p_min_chapters int default 0,
  p_author text default null, p_sort text default 'updated',
  p_after_value double precision default null, p_after_id uuid default null, p_limit int default 20,
  p_include_mature boolean default false)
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
           -- float8 -> numeric keeps 15 significant digits (DBL_DIG), the same rounding jsonb/PostgREST apply to the
           -- cursor; normalising here makes the cursor round-trip exactly (epoch with microseconds has 16 digits).
           (case
             when p_sort = 'new'       then extract(epoch from n.published_at)::double precision
             when p_sort = 'favorites' then s.favorite_count::double precision
             when p_sort = 'views'     then s.views_7d::double precision
             when p_sort = 'trending'  then s.trend_score::double precision
             when p_sort = 'rating'    then s.rating_score::double precision
             when p_sort = 'relevance' and t.norm is not null then
                  round((0.6 * ts_rank_cd(n.search_vector, t.tsq, 32)
                       + 0.3 * extensions.word_similarity(t.norm, coalesce(n.title_search, ''))
                       + 0.1 * least(ln(1 + s.favorite_count) / ln(10001), 1))::numeric, 6)::double precision
             else extract(epoch from coalesce(s.latest_chapter_at, n.published_at))::double precision
           end)::numeric::double precision as sort_value
    from t, public.novels n join public.novel_stats s on s.novel_id = n.id
    where (t.norm is null
           or n.search_vector @@ t.tsq
           or t.norm operator(extensions.<%) n.title_search
           or n.title_original operator(extensions.%) t.raw)
      and (p_genres is null or exists (select 1 from public.novel_genres g where g.novel_id = n.id and g.genre_id = any (p_genres)))
      and (p_include_mature is true or not n.is_mature)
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

create function public.get_similar_novels(p_novel uuid, p_limit int default 12,
  p_include_mature boolean default false)
returns table (id uuid, slug text, title text, cover_path text, score real)
language sql stable security invoker set search_path = '' as
$$
  select n.id, n.slug, n.title, n.cover_path, ns.score
    from public.novel_similar ns join public.novels n on n.id = ns.similar_id
   where ns.novel_id = p_novel
     and (p_include_mature is true or not n.is_mature)
     and n.moderation_status = 'approved' and n.deleted_at is null and not n.author_hidden
   order by ns.score desc, n.id
   limit least(greatest(coalesce(p_limit, 12), 1), 24)
$$;

revoke all on function
  public.search_novels(text, smallint[], public.novel_status, public.lang, boolean, int, text, text,
    double precision, uuid, int, boolean),
  public.get_similar_novels(uuid, int, boolean)
  from public, anon, authenticated;
grant execute on function
  public.search_novels(text, smallint[], public.novel_status, public.lang, boolean, int, text, text,
    double precision, uuid, int, boolean),
  public.get_similar_novels(uuid, int, boolean)
  to anon, authenticated, service_role;

-- The age gate only needs to know whether an exact slug or alias is age-restricted.
create function api.has_mature_novel(p_slug text)
returns boolean language sql stable security definer set search_path = '' as
$$
  select exists (
    select 1 from public.novels n
    where n.is_mature and private.novel_public(n.id)
      and (n.slug = p_slug or n.id = (
        select h.novel_id from public.novel_slug_history h where h.old_slug = p_slug))
  )
$$;

revoke all on function api.has_mature_novel(text) from public, anon, authenticated;
grant execute on function api.has_mature_novel(text) to service_role;
