begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('public', 'author', 'Public novel');
  perform pg_temp.make_novel('draft', 'author', 'Draft novel', 'draft');
  perform pg_temp.make_chapter('chapter', 'public', 1, 'approved', E'First.\n\nSecond.');
  perform pg_temp.make_chapter('draft-chapter', 'draft', 1, 'draft');
  perform pg_temp.make_chapter('global-cap', 'public', 2);
end $$;

create function pg_temp.start_chapter(chapter text, actor text, paragraphs int, translation uuid default null)
returns jsonb language sql as $$
  select api.start_translation(pg_temp.id(actor), pg_temp.id(chapter), paragraphs, false,
    (api.translation_source(pg_temp.id(actor), pg_temp.id(chapter), false)->>'sourceHash')::bytea,
    translation, false)
$$;

create temporary table attempts (key text primary key, an jsonb);
insert into attempts values ('first', pg_temp.start_chapter('chapter','reader',2));
select is((select an->>'status' from attempts where key = 'first'), 'started', 'pipeline claims a new lease');
select is(pg_temp.start_chapter('chapter','author',2)->>'translationId',
  (select an->>'translationId' from attempts where key = 'first'), 'concurrent polling receives the busy translation id');
select is(pg_temp.start_chapter('chapter','author',2)->>'status', 'busy', 'live lease excludes a second writer');

select is((select api.save_translation_chunk(pg_temp.id('reader'), (an->>'translationId')::uuid,
  '{"0":"Đoạn đầu"}', 'Tên chương', 'mock', 'mock', (an->>'leaseToken')::uuid, false, null)->>'nextIndex'
  from attempts where key = 'first'), '1', 'first block records the title and next paragraph');
select is((select api.save_translation_chunk(pg_temp.id('reader'), (an->>'translationId')::uuid,
  '{}', null, 'mock', 'mock', (an->>'leaseToken')::uuid, false, '{"1":["Câu đầu."]}')->>'nextIndex'
  from attempts where key = 'first'), '1', 'sentence checkpoint does not advance the paragraph index');
select api.release_translation_lease(pg_temp.id('reader'), (an->>'translationId')::uuid, (an->>'leaseToken')::uuid)
  from attempts where key = 'first';
insert into attempts select 'second', pg_temp.start_chapter('chapter','author',2,(an->>'translationId')::uuid)
  from attempts where key = 'first';
select is((select an->>'status' from attempts where key = 'second'), 'resumed', 'partial work resumes immediately');
select is((select an->>'nextIndex' from attempts where key = 'second'), '1', 'resumed lease starts at the first gap');
select is((select an->'fragments'->'1'->>0 from attempts where key = 'second'), 'Câu đầu.', 'the new worker receives the private checkpoint');
select ok(not (select api.translation_state((an->>'translationId')::uuid, null, false) ? 'fragments'
  from attempts where key = 'second'), 'polling never exposes sentence checkpoints');
select is((select count(*) from private.ai_quota_charges where chapter_id = pg_temp.id('chapter')), 1::bigint,
  'resume does not charge for the chapter again');

select throws_ok($$select api.save_translation_chunk(pg_temp.id('reader'), (an->>'translationId')::uuid,
  '{"1":"Đoạn thứ hai"}', null, 'mock', 'mock', (an->>'leaseToken')::uuid, false, null) from attempts where key = 'first'$$,
  'PT409', null, 'old worker cannot save to a new lease');
select api.fail_translation(pg_temp.id('reader'), (an->>'translationId')::uuid, (an->>'leaseToken')::uuid)
  from attempts where key = 'first';
select is((select api.translation_state((an->>'translationId')::uuid, null, false)->>'status' from attempts where key = 'first'),
  'processing', 'old worker cannot fail a new lease');

select is((select api.save_translation_chunk(pg_temp.id('author'), (an->>'translationId')::uuid,
  '{"1":"Đoạn thứ hai"}', null, 'mock', 'mock', (an->>'leaseToken')::uuid, false, null)->>'status'
  from attempts where key = 'second'), 'done', 'the live lease publishes the translation');
select is((select pending_segments from public.chapter_translations where chapter_id = pg_temp.id('chapter')),
  '{}'::jsonb, 'publishing the full paragraph removes its checkpoint');
select is(pg_temp.start_chapter('chapter','reader',2)->'state'->'paragraphs',
  '{"0":"Đoạn đầu","1":"Đoạn thứ hai"}'::jsonb, 'cached state includes all paragraphs');

insert into attempts values ('draft', pg_temp.start_chapter('draft-chapter','author',1));
select is((select api.translation_state((an->>'translationId')::uuid, null, false) from attempts where key = 'draft'),
  null::jsonb, 'anonymous lookup cannot reveal a draft translation');
select is((select api.translation_state((an->>'translationId')::uuid, pg_temp.id('moderator'), false)
  from attempts where key = 'draft'), null::jsonb, 'staff privileges require aal2');
select is((select api.translation_state((an->>'translationId')::uuid, pg_temp.id('author'), false)->>'status'
  from attempts where key = 'draft'), 'processing', 'the owner can read a draft translation');
select is((select api.translation_state((an->>'translationId')::uuid, pg_temp.id('moderator'), true)->>'status'
  from attempts where key = 'draft'), 'processing', 'aal2 staff can read a draft translation');
select pg_temp.rpc_throws(
  $$select api.start_translation(pg_temp.id('moderator'), pg_temp.id('draft-chapter'), 1, false)$$,
  'PT404', 'the legacy wrapper cannot reveal a draft chapter or its translation to staff');
select pg_temp.rpc_throws(
  $$select api.start_translation(pg_temp.id('moderator'), pg_temp.id('chapter'), 2, true)$$,
  'PT403', 'the legacy wrapper cannot grant staff force permissions');
select is((select api.translation_freshness((an->>'translationId')::uuid) from attempts where key = 'draft'),
  null::jsonb, 'catalog freshness returns null for a draft translation');
select is(api.translation_freshness(pg_temp.id('missing-translation')), null::jsonb,
  'catalog freshness returns null for a missing translation');
select ok(not has_function_privilege('authenticated', 'api.translation_state(uuid,uuid,boolean)', 'execute'),
  'authenticated cannot call the state RPC with a caller-chosen actor');
select ok(not has_function_privilege('anon', 'api.translation_glossary(uuid,uuid,boolean,text)', 'execute'),
  'anonymous requests cannot bypass route validation for glossary reads');

insert into public.glossary_terms (glossary_id, source_term, target_term, term_type, status)
select id, 'First', 'Đầu tiên', 'other', 'approved' from public.glossaries where novel_id = pg_temp.id('public');
select is(api.translation_glossary(pg_temp.id('public'), pg_temp.id('reader'), false, null)->'terms'->0->>'target',
  'Đầu tiên', 'the glossary snapshot contains approved book terms');
select is(api.translation_glossary(pg_temp.id('public'), pg_temp.id('reader'), false,
  private.glossary_fingerprint(pg_temp.id('public')))->'terms', 'null'::jsonb, 'unchanged snapshot avoids resending terms');
select is(pg_temp.start_chapter('chapter','reader',2)->'state'->>'isStale', 'true', 'old canonical is marked stale after glossary change');
select ok((select api.translation_state((an->>'translationId')::uuid, null, false)
    @> '{"isSourceOutdated":false,"isStale":true}'::jsonb from attempts where key = 'first'),
  'a glossary-only change is stale with a current source');
select is((select api.translation_freshness((an->>'translationId')::uuid) from attempts where key = 'first'),
  '{"isSourceOutdated":false,"isStale":true}'::jsonb, 'catalog freshness distinguishes a glossary-only change');

update public.chapter_translations
  set glossary_fingerprint = private.glossary_fingerprint(pg_temp.id('public'))
  where chapter_id = pg_temp.id('chapter');
update public.chapters set content = E'Updated first paragraph.\n\nSecond.' where id = pg_temp.id('chapter');
select ok((select api.translation_state((an->>'translationId')::uuid, null, false)
    @> '{"isSourceOutdated":true,"isStale":true}'::jsonb from attempts where key = 'first'),
  'a source-only change sets both flags');
select is((select api.translation_freshness((an->>'translationId')::uuid) from attempts where key = 'first'),
  '{"isSourceOutdated":true,"isStale":true}'::jsonb, 'catalog freshness sets both flags after a source-only change');

update public.app_config set value = '0' where key = 'ai.daily_budget_chars';
do $$
declare reason text;
begin
  perform pg_temp.start_chapter('global-cap', 'reader', 1);
exception when sqlstate 'PT429' then
  get stacked diagnostics reason = pg_exception_detail;
  perform set_config('test.p3_02_quota_reason', reason, true);
end $$;
select is(current_setting('test.p3_02_quota_reason', true), 'AI_DAILY_BUDGET', 'global budget has a distinct error reason');
select ok(not exists(select from public.chapter_translations where chapter_id = pg_temp.id('global-cap')),
  'global budget rejection rolls back the new lease');

update public.app_config set value = '{"rpm":4,"tpm":100,"rpd":10}' where key = 'ai.limits.gemini';
select is((api.ai_reserve_capacity('gemini', 50)->>'minuteRemaining')::numeric, 0.5::numeric,
  'capacity reports the tighter of the remaining RPM and TPM fractions');

select * from finish();
rollback;
