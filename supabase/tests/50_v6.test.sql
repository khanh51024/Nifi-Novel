-- §8.12 #25, #41 (R13), #43–46 (W1–W4), #49–50 (W7–W8).
-- W5 and W6 run in 40_rate_limit_quota.test.sql.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('other_author', 'author');
  perform pg_temp.make_novel('exact', 'author', 'Bí Mật Lưu Ly');
  perform pg_temp.make_novel('fuzzy', 'other_author', 'Bí Mật Lưu Li', 'approved', 'vi');
  perform pg_temp.make_novel('draft', 'author', 'Bí Mật Lưu Ly', 'draft');
  perform pg_temp.make_novel('genre', 'author', 'Genre Match');
  perform pg_temp.make_novel('old', 'author', 'Old Views');
  perform pg_temp.make_novel('rejected', 'author', 'Rejected Novel', 'rejected');
  perform pg_temp.make_chapter('exact-one', 'exact', 1, 'approved', 'Exact source text');
  perform pg_temp.make_chapter('exact-draft', 'exact', 2, 'draft', 'Draft text');
  perform pg_temp.make_chapter('exact-three', 'exact', 3, 'approved', 'Later text');
  perform pg_temp.make_chapter('fuzzy-one', 'fuzzy', 1, 'approved', 'Other source text');
  perform pg_temp.make_chapter('fuzzy-two', 'fuzzy', 2, 'approved', 'More source text');
end $$;
update public.novels set author_name = 'Pen%_Name' where id = pg_temp.id('exact');
update public.novels set author_name = 'PenXYName', title_original = 'Crystal Chronicle' where id = pg_temp.id('fuzzy');

select is(pg_temp.query_as('anon', null, null,
  $$select slug from public.search_novels('bi mat luu ly', p_sort => 'relevance') limit 1$$),
  'p103-exact', 'W1 exact normalized title ranks above a similar title');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.search_novels('bi mat luu lyy') where slug = 'p103-exact'$$),
  '1', 'W1 small typo matches published title');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.search_novels('bi mat luu ly') where slug = 'p103-draft'$$),
  '0', 'W1 draft title never appears to guests');
select is(pg_temp.query_as('anon', null, null,
  $$select slug from public.search_novels('Crystal Chronicl', p_vi_only => true) where slug = 'p103-fuzzy'$$),
  'p103-fuzzy', 'guest searches by original title and finds Vietnamese source');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.search_novels('bi mat luu ly', p_vi_only => true) where slug = 'p103-exact'$$),
  '0', 'Vietnamese-readable filter excludes untranslated English novel');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.search_novels(rpad('bi mat luu ly', 200) || 'unmatched') where slug = 'p103-exact'$$),
  '1', 'search ignores text after the first 200 characters');
select is(pg_temp.query_as('anon', null, null,
  $$select string_agg(slug, ',' order by slug) from public.search_novels(p_author => 'Pen%_Name')
     where slug in ('p103-exact', 'p103-fuzzy')$$),
  'p103-exact', 'author filter treats percent and underscore as literal characters');
select is(pg_temp.query_as('anon', null, null,
  $$select public.get_chapter_with_nav('p103-exact', 1)->>'next'$$), '3', 'guest navigation skips the draft chapter');
select is(pg_temp.query_as('anon', null, null,
  $$select public.get_chapter_with_nav('p103-exact', 2)$$), null::text, 'chapter RPC applies the chapter read policy');

-- W2: seed aggregates directly. The third novel supplies lower ratings for the global prior.
update public.novel_stats set rating_sum = 940, rating_count = 200 where novel_id = pg_temp.id('exact');
update public.novel_stats set rating_sum = 15, rating_count = 3 where novel_id = pg_temp.id('fuzzy');
update public.novel_stats set rating_sum = 1500, rating_count = 500 where novel_id = pg_temp.id('old');
insert into public.novel_daily_stats (novel_id, day, views)
values (pg_temp.id('exact'), private.vn_today(), 32),
       (pg_temp.id('fuzzy'), private.vn_today() - 10, 32),
       (pg_temp.id('old'), private.vn_today() - 15, 10000);
select lives_ok('select private.job_refresh_rankings()', 'W2 ranking job runs');
select is(pg_temp.query_as('anon', null, null,
  $$select slug from public.search_novels(p_sort => 'rating', p_limit => 100)
    where slug in ('p103-exact', 'p103-fuzzy') order by sort_value desc limit 1$$),
  'p103-exact', 'W2 Bayesian rating favors 4.7 over 200 votes over 5.0 over 3 votes');
select is(pg_temp.query_as('anon', null, null,
  $$select slug from public.search_novels(p_sort => 'trending', p_limit => 100)
    where slug in ('p103-exact', 'p103-fuzzy', 'p103-old') order by sort_value desc limit 1$$),
  'p103-exact', 'W2 recent views carry more trending weight');
select is((select trend_score from public.novel_stats where novel_id = pg_temp.id('old')), 0::real,
          'W2 views older than 14 days contribute nothing');

-- W3/W4: three co-readers create a stronger pair than the shared genre alone.
insert into public.genres (slug, name) values ('p103-related-genre', 'Shared');
insert into public.novel_genres (novel_id, genre_id)
select pg_temp.id(novel), id from public.genres cross join (values ('exact'), ('genre'), ('draft')) v(novel)
where slug = 'p103-related-genre';
insert into public.favorites (user_id, novel_id)
select pg_temp.id(reader), pg_temp.id(novel)
from (values ('reader'), ('moderator'), ('admin')) r(reader)
cross join (values ('exact'), ('fuzzy')) n(novel);
select lives_ok('select private.job_compute_similar()', 'W3 similarity job runs');
select is(pg_temp.query_as('anon', null, null, format(
  'select slug from public.get_similar_novels(%L) limit 1', pg_temp.id('exact'))),
  'p103-fuzzy', 'W3 co-read ranks above shared genre');
select ok(exists(select from public.novel_similar where novel_id = pg_temp.id('exact') and similar_id = pg_temp.id('genre')
                 and coread = 0 and genre_jac > 0), 'W3 genre contributes a pair without co-reading');
select ok(not exists(select from public.novel_similar where similar_id = pg_temp.id('draft')), 'W3 draft never enters the recommendation table');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  $$select string_agg(slug, ',' order by slug) from public.recommend_for_me()
    where slug in ('p103-exact', 'p103-fuzzy', 'p103-genre')$$),
  'p103-genre', 'W4 uses favorites as seeds and excludes both already-favorited novels');
select is(pg_temp.query_as('authenticated', 'author', 'aal1', 'select count(*) from public.recommend_for_me()'),
          '0', 'W4 users without seeds get no personalized results');
select throws_ok($$select pg_temp.query_as('anon', null, null, 'select count(*) from public.recommend_for_me()')$$,
                 '42501', null, 'W4 guest cannot call personalized RPC');
update public.novels set author_hidden = true where id = pg_temp.id('fuzzy');
select is(pg_temp.query_as('anon', null, null, format(
  'select count(*) from public.get_similar_novels(%L) where slug = ''p103-fuzzy''', pg_temp.id('exact'))),
  '0', 'W3 hidden novel disappears even before the next recomputation');

select pg_temp.rpc_lives($$select api.set_chapter_fingerprint(pg_temp.id('other_author'), id, content_hash, 3)
  from public.chapters where id = pg_temp.id('fuzzy-one')$$, 'W7 record two-bit comparison candidate');
select pg_temp.rpc_lives($$select api.set_chapter_fingerprint(pg_temp.id('other_author'), id, content_hash, 15)
  from public.chapters where id = pg_temp.id('fuzzy-two')$$, 'W7 record four-bit comparison candidate');
select pg_temp.rpc_is($$select (api.set_chapter_fingerprint(pg_temp.id('author'), id, content_hash, 0)->'matches' =
  jsonb_build_array(jsonb_build_object('chapterId', pg_temp.id('fuzzy-one'),
                   'novelId', pg_temp.id('fuzzy'), 'distance', 2)))::text
  from public.chapters where id = pg_temp.id('exact-one')$$, 'true', 'W7 two-bit difference matches and four-bit difference does not');
select pg_temp.rpc_throws($$select api.set_chapter_fingerprint(pg_temp.id('reader'), id, content_hash, 0)
  from public.chapters where id = pg_temp.id('exact-one')$$, 'PT403', 'W7 non-owner cannot register fingerprint');
select pg_temp.rpc_throws($$select api.set_chapter_fingerprint(pg_temp.id('author'), pg_temp.id('exact-one'), decode('dead', 'hex'), 0)$$,
                          'PT409', 'W7 stale content hash is rejected');

insert into public.moderation_queue (id, target_type, target_id, source, status, decided_at, reviewer_id, decision_reason, auto_result)
values (pg_temp.id('decision'), 'novel', pg_temp.id('rejected'), 'submit', 'rejected', now(), pg_temp.id('moderator'),
        'Sample rejection reason', '{"score":0.97,"category":"sample"}');
select pg_temp.rpc_is($$select ((j->'reasons' @> '["NOVEL_REJECTED"]') and (j->>'canAppeal')::boolean
  and j#>>'{lastDecision,reason}' = 'Sample rejection reason')::text
  from api.explain_content_status(pg_temp.id('author'), 'novel', pg_temp.id('rejected')) j$$,
  'true', 'W8 owner gets reason code, decision reason, and appeal eligibility');
select pg_temp.rpc_is($$select (not (j->'lastDecision' ?| array['reviewerId','reviewer_id','autoResult','score']))::text
  from api.explain_content_status(pg_temp.id('author'), 'novel', pg_temp.id('rejected')) j$$,
  'true', 'W8 owner response omits reviewer ID and AI score');
select pg_temp.rpc_is($$select (api.explain_content_status(pg_temp.id('reader'), 'novel', pg_temp.id('rejected')) =
  '{"visible":false,"reasons":["NOT_AVAILABLE"]}'::jsonb)::text$$, 'true', 'W8 other reader only sees NOT_AVAILABLE');
select pg_temp.rpc_is($$select (api.explain_content_status(null, 'novel', pg_temp.id('rejected')) =
  '{"visible":false,"reasons":["NOT_AVAILABLE"]}'::jsonb)::text$$, 'true', 'W8 guest only sees NOT_AVAILABLE');
select pg_temp.rpc_lives($$select api.appeal(pg_temp.id('author'), pg_temp.id('decision'), 'Please reconsider')$$,
                         'W8 owner appeals using decision ID');
select pg_temp.rpc_is($$select api.explain_content_status(pg_temp.id('author'), 'novel', pg_temp.id('rejected'))->>'canAppeal'$$,
                      'false', 'W8 pending appeal removes eligibility for another');

select * from finish();
rollback;
