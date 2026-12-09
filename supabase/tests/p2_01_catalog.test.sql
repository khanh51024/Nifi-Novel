begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

select ok(not has_function_privilege('anon', 'api.check_public_rate_limit(text,text,int,int)', 'EXECUTE'),
  'anon cannot modify the public rate counter');
select ok(not has_function_privilege('authenticated', 'api.check_public_rate_limit(text,text,int,int)', 'EXECUTE'),
  'authenticated cannot modify the public rate counter');
select pg_temp.rpc_throws(
  $$select api.check_public_rate_limit('search', '192.0.2.1', 1, 60)$$,
  'PT400', 'the rate RPC rejects an unhashed IP');
select pg_temp.rpc_is($$select api.check_public_rate_limit('search', repeat('a',64), 1, 60)::text$$,
  'true', 'first request is allowed');
select pg_temp.rpc_is($$select api.check_public_rate_limit('search', repeat('a',64), 1, 60)::text$$,
  'false', 'request beyond the limit is rejected');
select pg_temp.rpc_is($$select api.check_public_rate_limit('catalog', repeat('a',64), 1, 60)::text$$,
  'true', 'a second bucket is isolated');
select pg_temp.rpc_is($$select api.check_public_rate_limit('search', repeat('b',64), 1, 60)::text$$,
  'true', 'a second hash is isolated');

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('public', 'author', 'P2 public story');
  perform pg_temp.make_novel('another', 'author', 'P2 another story');
  perform pg_temp.make_novel('hidden', 'author', 'P2 author hidden');
  perform pg_temp.make_novel('deleted', 'author', 'P2 removed');
  perform pg_temp.make_novel('rejected', 'author', 'P2 rejected after publishing');
  perform pg_temp.make_novel('draft', 'author', 'P2 unpublished', 'draft');
  perform pg_temp.make_novel('mature', 'author', 'P2 mature');

  update public.novels set slug = 'p201-public-current' where id = pg_temp.id('public');
  update public.novels set author_hidden = true, slug = 'p201-hidden-current' where id = pg_temp.id('hidden');
  update public.novels set deleted_at = now() where id = pg_temp.id('deleted');
  update public.novels set moderation_status = 'rejected' where id = pg_temp.id('rejected');
  update public.novels set is_mature = true where id = pg_temp.id('mature');
  update public.novel_stats set favorite_count = 100 where novel_id = pg_temp.id('mature');
  update public.novel_stats set favorite_count = 50 where novel_id = pg_temp.id('public');

  perform pg_temp.make_chapter('visible-first', 'public', 1);
  perform pg_temp.make_chapter('pending-chapter', 'public', 2, 'pending');
  perform pg_temp.make_chapter('deleted-chapter', 'public', 3);
  perform pg_temp.make_chapter('visible-last', 'public', 5);
  perform pg_temp.make_chapter('hidden-parent', 'hidden', 1);
  perform pg_temp.make_chapter('mature-parent', 'mature', 1);
  update public.chapters set deleted_at = now() where id = pg_temp.id('deleted-chapter');

  insert into public.chapter_translations (id, chapter_id, source_hash, glossary_fingerprint,
    status, paragraphs, total_paragraphs, is_canonical)
    select pg_temp.id('translation'), id, content_hash, private.glossary_fingerprint(novel_id),
      'done', '{"0":"Đoạn văn."}', 1, true
      from public.chapters where id = pg_temp.id('visible-first');

  insert into public.novel_similar(novel_id, similar_id, score)
    select pg_temp.id('public'), pg_temp.id(label), score
    from (values ('hidden', 0.9), ('mature', 0.8), ('another', 0.7)) as pairs(label, score);
end $$;

select is(pg_temp.query_as('anon', null, null,
  $$select string_agg(slug, ',' order by slug)
    from public.search_novels(p_q => 'P2', p_sort => 'relevance', p_limit => 100)
    where slug in ('p201-public-current', 'p103-another', 'p201-hidden-current', 'p103-deleted',
                   'p103-rejected', 'p103-draft', 'p103-mature')$$),
  'p103-another,p201-public-current', 'public search hides hidden, deleted, rejected, draft and mature novels');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.search_novels(p_include_mature => true, p_limit => 100)
    where slug = 'p103-mature'$$), '0', 'explicit opt-in cannot bypass guest RLS');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  $$select count(*) from public.search_novels(p_include_mature => true, p_limit => 100)
    where slug = 'p103-mature'$$), '0', 'a member with maturity disabled is also restricted by RLS');

update public.user_settings set show_mature = true where user_id = pg_temp.id('reader');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  $$select slug from public.search_novels(p_q => 'P2', p_sort => 'favorites', p_limit => 1)$$),
  'p201-public-current', 'default search filters maturity before the limit, even for opted-in users');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  $$select slug from public.search_novels(p_q => 'P2', p_sort => 'favorites', p_limit => 1, p_include_mature => true)$$),
  'p103-mature', 'opt-in search includes the top-ranked mature result');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  format($q$select slug from public.search_novels(p_q => 'P2', p_sort => 'favorites', p_limit => 1,
    p_after_value => 100, p_after_id => %L, p_include_mature => true)$q$, pg_temp.id('mature'))),
  'p201-public-current', 'the next opted-in page resumes after the mature result');
select is(pg_temp.query_as('anon', null, null,
  $$select n.slug from public.novel_slug_history h join public.novels n on n.id = h.novel_id
    where h.old_slug = 'p103-public'$$),
  'p201-public-current', 'a published alias resolves through RLS');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.novel_slug_history where old_slug = 'p103-hidden'$$),
  '0', 'the hidden alias has no publicly visible row');

select pg_temp.rpc_is(format($q$select api.novel_gone(%L)::text$q$, slug), expected, label)
  from (values
    ('p201-hidden-current', 'true', 'hidden published novel is gone'),
    ('p103-hidden', 'true', 'alias of a hidden published novel is gone'),
    ('p103-deleted', 'true', 'deleted published novel is gone'),
    ('p103-rejected', 'true', 'withdrawn published novel is gone'),
    ('p103-draft', 'false', 'a never-published draft is indistinguishable from a missing novel'),
    ('p103-missing', 'false', 'missing slug is not a tombstone'),
    ('p103-mature', 'false', 'mature novel does not expose a public tombstone')
  ) as cases(slug, expected, label);

select pg_temp.rpc_is($$select api.has_mature_novel('p103-mature')::text$$,
  'true', 'the server can detect an age gate without reading the chapter');
select pg_temp.rpc_is($$select api.has_mature_novel('p201-public-current')::text$$,
  'false', 'a general-audience novel does not need an age gate');
select is(pg_temp.query_as('anon', null, null,
  $$select public.get_chapter_with_nav('p103-mature', 1)$$),
  null::text, 'the chapter RPC hides the mature chapter from guests');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  $$select public.get_chapter_with_nav('p103-mature', 1) #>> '{novel,isMature}'$$),
  'true', 'the chapter RPC gives an opted-in member the mature chapter');

select is(pg_temp.query_as('anon', null, null,
  format($q$select string_agg(number::text, ',' order by number) from public.chapters where novel_id = %L$q$,
    pg_temp.id('public'))), '1,5', 'TOC exposes only approved, non-deleted chapters');
select is(pg_temp.query_as('anon', null, null,
  $$select public.get_chapter_with_nav('p201-public-current', 1) ->> 'next'$$),
  '5', 'next skips pending and deleted chapters');
select is(pg_temp.query_as('anon', null, null,
  $$select public.get_chapter_with_nav('p201-public-current', 5) ->> 'prev'$$),
  '1', 'previous skips pending and deleted chapters');
select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from (values
    (public.get_chapter_with_nav('p201-public-current', 2)),
    (public.get_chapter_with_nav('p201-public-current', 3)),
    (public.get_chapter_with_nav('p201-hidden-current', 1))) as payloads(payload)
    where payload is not null$$),
  '0', 'chapter RPC returns no payload for pending, deleted or author-hidden content');
select is(pg_temp.query_as('anon', null, null,
  $$select (public.get_chapter_with_nav('p201-public-current', 1) -> 'translation' ? 'isStale')::text$$),
  'false', 'public chapter data omits the server-computed staleness flag');
select pg_temp.rpc_is($$select api.translation_is_stale(pg_temp.id('translation'))::text$$,
  'false', 'matching content and glossary produce a current translation');
update public.chapter_translations set glossary_fingerprint = 'old' where id = pg_temp.id('translation');
select pg_temp.rpc_is($$select api.translation_is_stale(pg_temp.id('translation'))::text$$,
  'true', 'a glossary change marks the translation stale');
update public.chapter_translations
  set glossary_fingerprint = private.glossary_fingerprint(pg_temp.id('public'))
  where id = pg_temp.id('translation');
update public.chapters set content = 'Updated source paragraph.' where id = pg_temp.id('visible-first');
select pg_temp.rpc_is($$select api.translation_is_stale(pg_temp.id('translation'))::text$$,
  'true', 'a changed source hash also marks the translation stale');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  format($q$select slug from public.get_similar_novels(%L, 1)$q$, pg_temp.id('public'))),
  'p103-another', 'default similarity filter fills the limit with an eligible novel');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  format($q$select slug from public.get_similar_novels(%L, 1, true)$q$, pg_temp.id('public'))),
  'p103-mature', 'opt-in similarity includes the mature match and excludes the higher-scoring hidden match');
select is(pg_temp.query_as('anon', null, null,
  format($q$select slug from public.get_similar_novels(%L, 1, true)$q$, pg_temp.id('public'))),
  'p103-another', 'similarity still applies guest RLS with the opt-in flag');

insert into public.novels (id, slug, title, author_name, uploader_id, source_lang, moderation_status, published_at)
select pg_temp.id(label), 'p201-' || label, 'Keyset fixture', 'P201 Keyset Author', pg_temp.id('author'),
  'en', 'approved', '2026-12-09 10:00:00.284912+00'
from (values ('keyset-one'), ('keyset-two'), ('keyset-three')) as fixtures(label);

update public.novel_stats set latest_chapter_at = '2026-12-09 11:00:00.284912+00'
where novel_id in (pg_temp.id('keyset-one'), pg_temp.id('keyset-two'), pg_temp.id('keyset-three'));

-- Round-trip the sort value and ID through JSON between pages, as the API cursor does.
select is(pg_temp.query_as('anon', null, null, format($q$
  with recursive pages(page_number, page_cursor) as (
    select 1, jsonb_build_object('v', sort_value, 'i', id)
    from public.search_novels(p_author => 'P201 Keyset Author', p_sort => %1$L, p_limit => 1)
    union all
    select pages.page_number + 1, jsonb_build_object('v', next_page.sort_value, 'i', next_page.id)
    from pages
    cross join lateral public.search_novels(p_author => 'P201 Keyset Author', p_sort => %1$L, p_limit => 1,
      p_after_value => (pages.page_cursor ->> 'v')::double precision,
      p_after_id => (pages.page_cursor ->> 'i')::uuid) as next_page
    where pages.page_number < 4
  )
  select string_agg(page_cursor ->> 'i', ',' order by page_number) from pages$q$, sort_mode)),
  (select string_agg(pg_temp.id(label)::text, ',' order by pg_temp.id(label) desc)
   from (values ('keyset-one'), ('keyset-two'), ('keyset-three')) as fixtures(label)),
  format('search sorted by %s visits each of three tied novels once', sort_mode))
from (values ('new'), ('updated')) as sorts(sort_mode);

select * from finish();
rollback;
