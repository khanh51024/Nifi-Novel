begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select plan(14);

select pg_temp.make_user('author', 'author');
select pg_temp.make_novel('p701', 'author', 'P7 storage');
select pg_temp.make_chapter('p701-canonical-chapter', 'p701', 1);
select pg_temp.make_chapter('p701-no-canonical-chapter', 'p701', 2);

delete from public.app_config where key = 'db.translation_retention_days';

insert into public.chapter_translations
  (id, chapter_id, source_hash, status, total_paragraphs, is_canonical, created_at, updated_at, lease_until)
select pg_temp.id('p701-' || fixture.label), c.id, c.content_hash, fixture.status::public.translation_status,
  1, fixture.canonical, now() - interval '60 days', now() - make_interval(days => fixture.age),
  now() + make_interval(days => fixture.lease)
from (values
  ('canonical',           'canonical',    'done',       true,  31, null),
  ('superseded',          'canonical',    'superseded', false, 31, null),
  ('expired-lease',       'canonical',    'superseded', false, 31, -1),
  ('closed-feedback',     'canonical',    'superseded', false, 31, null),
  ('open-feedback',       'canonical',    'superseded', false, 31, null),
  ('active-lease',        'canonical',    'superseded', false, 31, 1),
  ('recent',              'canonical',    'superseded', false, 29, null),
  ('exact-cutoff',        'canonical',    'superseded', false, 30, null),
  ('failed',              'canonical',    'failed',     false, 31, null),
  ('failed-open',         'canonical',    'failed',     false, 31, null),
  ('failed-leased',       'canonical',    'failed',     false, 31, 1),
  ('failed-no-canonical', 'no-canonical', 'failed',     false, 31, null),
  ('processing',          'canonical',    'processing', false, 31, null)
) as fixture(label, chapter, status, canonical, age, lease)
join public.chapters c on c.id = pg_temp.id('p701-' || fixture.chapter || '-chapter');

insert into public.translation_feedback (translation_id, paragraph_index, message, status)
values
  (pg_temp.id('p701-closed-feedback'), 0, 'Resolved', 'resolved'),
  (pg_temp.id('p701-closed-feedback'), 0, 'Dismissed', 'dismissed'),
  (pg_temp.id('p701-open-feedback'), 0, 'Resolved', 'resolved'),
  (pg_temp.id('p701-open-feedback'), 0, 'Open', 'open'),
  (pg_temp.id('p701-failed-open'), 0, 'Open', 'open');

select lives_ok('select private.job_cleanup()', 'cleanup runs with default retention');
select is((select count(*) from public.chapter_translations where id in (
  pg_temp.id('p701-superseded'), pg_temp.id('p701-expired-lease'),
  pg_temp.id('p701-closed-feedback'), pg_temp.id('p701-failed'))), 0::bigint,
  'old superseded and failed translations eligible for cleanup are deleted');
select is((select count(*) from public.translation_feedback
  where translation_id = pg_temp.id('p701-closed-feedback')), 0::bigint,
  'handled feedback is removed by cascade');
select is((select count(*) from public.chapter_translations where id in (
  pg_temp.id('p701-canonical'), pg_temp.id('p701-open-feedback'), pg_temp.id('p701-active-lease'),
  pg_temp.id('p701-recent'), pg_temp.id('p701-exact-cutoff'), pg_temp.id('p701-failed-open'),
  pg_temp.id('p701-failed-leased'), pg_temp.id('p701-failed-no-canonical'), pg_temp.id('p701-processing'))), 9::bigint,
  'cleanup keeps canonical, recent, cutoff, leased, processing and open-feedback rows, and failures without a canonical');
select is((select count(*) from public.translation_feedback
  where translation_id in (pg_temp.id('p701-open-feedback'), pg_temp.id('p701-failed-open'))), 3::bigint,
  'a translation with open feedback keeps all its feedback');

insert into public.chapter_translations (id, chapter_id, source_hash, status, total_paragraphs, updated_at)
select pg_temp.id('p701-batch-' || n), c.id, c.content_hash,
  case when n % 2 = 0 then 'failed'::public.translation_status else 'superseded'::public.translation_status end,
  1, now() - interval '60 days' + n * interval '1 second'
from public.chapters c cross join generate_series(1, 501) n
where c.id = pg_temp.id('p701-canonical-chapter');

select lives_ok('select private.job_cleanup()', 'cleanup runs over a mixed batch');
select results_eq(
  $$select id from public.chapter_translations
    where chapter_id = pg_temp.id('p701-canonical-chapter') and updated_at < now() - interval '59 days'$$,
  $$select pg_temp.id('p701-batch-501')$$,
  'both statuses share the 500-row limit and the oldest rows are removed first');
select lives_ok('select private.job_cleanup()', 'cleanup can run again');
select ok(not exists (select 1 from public.chapter_translations where id = pg_temp.id('p701-batch-501')),
  'the next run removes the remainder');

insert into public.app_config (key, value, is_public)
values ('db.translation_retention_days', '45', false);
insert into public.chapter_translations (id, chapter_id, source_hash, status, total_paragraphs, updated_at)
select pg_temp.id('p701-retention-' || age), c.id, c.content_hash, 'superseded', 1, now() - make_interval(days => age)
from public.chapters c cross join (values (6), (8), (31), (46)) ages(age)
where c.id = pg_temp.id('p701-canonical-chapter');

select private.job_cleanup();
select ok(exists (select 1 from public.chapter_translations where id = pg_temp.id('p701-retention-31'))
  and not exists (select 1 from public.chapter_translations where id = pg_temp.id('p701-retention-46')),
  'cleanup honors configured retention');
update public.app_config set value = '1' where key = 'db.translation_retention_days';
select private.job_cleanup();
select ok(exists (select 1 from public.chapter_translations where id = pg_temp.id('p701-retention-6'))
  and not exists (select 1 from public.chapter_translations where id = pg_temp.id('p701-retention-8')),
  'cleanup clamps retention to at least seven days');

select pg_temp.rpc_lives(
  $$select api.propose_term(pg_temp.id('author'), pg_temp.id('p701'), 'Seed', 'Mẫu',
    'other', null, null, '{}', 50, false)$$, 'owner bootstraps the glossary');

select pg_temp.rpc_is($$
  select api.import_terms(pg_temp.id('author'),
    (select id from public.glossaries where novel_id = pg_temp.id('p701')),
    (select jsonb_agg(jsonb_build_object('sourceTerm', 'Term ' || n, 'targetTerm', 'Dịch'))
      from generate_series(1, 2000) n), false)->>'inserted'
$$, '2000', 'import accepts 2000 distinct rows');

select pg_temp.rpc_throws($$
  select api.import_terms(pg_temp.id('author'),
    (select id from public.glossaries where novel_id = pg_temp.id('p701')),
    (select jsonb_agg(jsonb_build_object('sourceTerm', 'Extra ' || n, 'targetTerm', 'Dịch'))
      from generate_series(1, 2001) n), false)
$$, 'PT400', 'import rejects 2001 rows');

select * from finish();
rollback;
