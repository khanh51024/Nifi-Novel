begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('p703', 'author', 'Personal translations');
  perform pg_temp.make_chapter('p703-one', 'p703', 1);
  perform pg_temp.make_chapter('p703-two', 'p703', 2);
  perform pg_temp.make_chapter('p703-three', 'p703', 3);
end $$;

create function pg_temp.p703_start(p_user text, p_chapter text, p_copy uuid default null, p_force boolean default false)
returns jsonb language plpgsql as $$
declare v_args text;
begin
  select format('select api.start_private_translation(%L, %L, 2, %L, %L, %L, false, %L)',
    pg_temp.id(p_user), id, p_force, content_hash, p_copy, title) into v_args
  from public.chapters where id = pg_temp.id(p_chapter);
  return pg_temp.rpc(v_args)::jsonb;
end $$;

select throws_ok($$select pg_temp.p703_start('reader', 'p703-one')$$,
  'PT403', null, 'start requires an enabled profile');
select throws_ok($$select pg_temp.p703_start('banned', 'p703-one')$$,
  'PT403', null, 'start rejects a banned reader');

select pg_temp.rpc_lives($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p703'), false,
    0, 'Văn phong cổ', true, false, '[{"source":"source","target":"Nguyên tác"}]')
$$, 'reader saves a personal profile');

insert into public.chapter_translations (id, chapter_id, source_hash, status, is_canonical, title, paragraphs, total_paragraphs)
select pg_temp.id('p703-shared'), id, content_hash, 'done', true, 'Bản chung', '{"0":"Đoạn chung"}', 1
from public.chapters where id = pg_temp.id('p703-one');
create temp table p703_shared_before as
select to_jsonb(t) as snapshot from public.chapter_translations t where id = pg_temp.id('p703-shared');

select pg_temp.rpc_lives($$select api.set_config(pg_temp.id('admin'), 'feature.private_translation', 'false', false, true)$$,
  'an aal2 admin can disable private translation');
select throws_ok($$select pg_temp.p703_start('reader', 'p703-one')$$,
  'PT403', null, 'the feature flag blocks start');
select pg_temp.rpc_lives($$select api.set_config(pg_temp.id('admin'), 'feature.private_translation', 'true', false, true)$$,
  'an aal2 admin can re-enable private translation');

update public.app_config set value = '0' where key = 'quota.translate_chars.reader';
select throws_ok($$select pg_temp.p703_start('reader', 'p703-one')$$,
  'PT429', null, 'the reader character quota blocks a new private job');
update public.app_config set value = '300000' where key = 'quota.translate_chars.reader';
update public.app_config set value = '0' where key = 'ai.daily_budget_chars';
select throws_ok($$select pg_temp.p703_start('reader', 'p703-one')$$,
  'PT429', null, 'the shared AI budget blocks a new private job');
update public.app_config set value = '20000000' where key = 'ai.daily_budget_chars';
update public.app_config set value = '1' where key = 'private_translation.max_chapters_per_day';
create temp table p703_budget_before as
select coalesce((select units from private.ai_budget_daily where day = private.vn_today() and feature = 'translate'), 0) as units;

create temp table p703_job as select pg_temp.p703_start('reader', 'p703-one') as payload;
grant select on p703_job to service_role;
select is((select payload->>'status' from p703_job), 'started', 'starts an owner job even with a shared translation');
select is((select payload#>>'{profile,terms,0,target}' from p703_job), 'Nguyên tác', 'returns the profile snapshot for the worker');
select is(pg_temp.p703_start('reader', 'p703-one')->>'status', 'busy', 'a concurrent request sees the existing lease');
select throws_ok($$select pg_temp.p703_start('reader', 'p703-two')$$,
  'PT429', null, 'the configured chapter cap blocks new work');

select pg_temp.rpc_is($$
  select api.save_private_translation_chunk(pg_temp.id('reader'),
    (payload#>>'{state,id}')::uuid, (payload->>'leaseToken')::uuid, false, '{"0":"Đoạn riêng"}',
    '{"1":["Phần đầu"]}', 'Bản riêng')->>'nextIndex' from p703_job
$$, '1', 'saves a completed paragraph and checkpoints unfinished fragments');
select pg_temp.rpc_lives($$
  select api.close_private_translation_lease(pg_temp.id('reader'),
    (payload#>>'{state,id}')::uuid, (payload->>'leaseToken')::uuid, false) from p703_job
$$, 'releases a disconnected stream');

create temp table p703_resumed as select pg_temp.p703_start('reader', 'p703-one',
  (select (payload#>>'{state,id}')::uuid from p703_job)) as payload;
grant select on p703_resumed to service_role;
select is((select payload->>'status' from p703_resumed), 'resumed', 'resume succeeds at the chapter limit');
select is((select payload#>>'{fragments,1,0}' from p703_resumed), 'Phần đầu', 'resume receives committed fragments');
select is((select chapters from private.private_translation_daily where user_id = pg_temp.id('reader')
  and day = private.vn_today()), 1, 'start and resume count as one daily job');
select is((select used from private.ai_quota_daily where user_id = pg_temp.id('reader')
  and day = private.vn_today() and feature = 'translate'),
  (select char_count from public.chapters where id = pg_temp.id('p703-one')), 'resume does not debit characters again');
select is((select units from private.ai_budget_daily where day = private.vn_today() and feature = 'translate')
    - (select units from p703_budget_before),
  (select char_count::bigint from public.chapters where id = pg_temp.id('p703-one')), 'resume does not debit the shared budget again');
select pg_temp.rpc_throws($$
  select api.save_private_translation_chunk(pg_temp.id('reader'),
    (payload#>>'{state,id}')::uuid, (payload->>'leaseToken')::uuid, false, '{"1":"Khóa cũ"}', null, null) from p703_job
$$, 'PT409', 'resume fences the old worker');
select pg_temp.rpc_throws($$
  select api.save_private_translation_chunk(pg_temp.id('admin'),
    (payload#>>'{state,id}')::uuid, (payload->>'leaseToken')::uuid, true, '{"1":"Tài khoản khác"}', null, null) from p703_resumed
$$, 'PT404', 'staff cannot write another reader''s private copy');
select pg_temp.rpc_is($$
  select api.save_private_translation_chunk(pg_temp.id('reader'),
    (payload#>>'{state,id}')::uuid, (payload->>'leaseToken')::uuid, false, '{"1":"Đoạn cuối"}', null, null)->>'status'
  from p703_resumed
$$, 'done', 'commits the resumed job');
select is((select to_jsonb(t) from public.chapter_translations t where id = pg_temp.id('p703-shared')),
  (select snapshot from p703_shared_before), 'completing a private job leaves the shared row intact');
select is(pg_temp.query_as('anon', null, null,
  $$select public.get_chapter_with_nav('p103-p703', 1)#>>'{translation,title}'$$),
  'Bản chung', 'the public chapter RPC returns the shared translation');

select is(pg_temp.query_as('authenticated', 'reader', 'aal1', 'select title from public.private_translations'),
  'Bản riêng', 'owner can read through RLS');
select is(pg_temp.query_as('authenticated', 'admin', 'aal2', 'select count(id) from public.private_translations'),
  '0', 'aal2 admin cannot read private translations of others');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1', 'select lease_token from public.private_translations')$$,
  '42501', null, 'owner cannot read worker credentials through Data API');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1', 'delete from public.private_translations')$$,
  '42501', null, 'owner cannot delete through Data API');
select pg_temp.rpc_is($$select api.get_private_translation(pg_temp.id('author'), pg_temp.id('p703-one'), false) is null$$,
  'true', 'read RPC cannot find a translation belonging to another user');
select pg_temp.rpc_throws($$select api.delete_private_translation(pg_temp.id('author'), pg_temp.id('p703-one'))$$,
  'PT404', 'delete RPC cannot remove another user''s copy');
select pg_temp.rpc_throws($$select api.get_private_translation(pg_temp.id('banned'), pg_temp.id('p703-one'), false)$$,
  'PT403', 'read RPC rejects a banned user');
select pg_temp.rpc_throws($$select api.delete_private_translation(pg_temp.id('banned'), pg_temp.id('p703-one'))$$,
  'PT403', 'delete RPC rejects a banned user');

update public.app_config set value = '4' where key = 'private_translation.retention_days';
select pg_temp.rpc_is($$
  select (api.get_private_translation(pg_temp.id('reader'), pg_temp.id('p703-one'), false)->>'expiresAt')::timestamptz
    = now() + interval '4 days'
$$, 'true', 'reading refreshes the configured retention period');
select pg_temp.rpc_lives($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p703'), false,
    (payload#>>'{profile,version}')::int, 'Văn phong mới', true, true, '[]') from p703_job
$$, 'owner edits the profile');
select pg_temp.rpc_is($$select api.get_private_translation(pg_temp.id('reader'), pg_temp.id('p703-one'), false)->>'isStale'$$,
  'true', 'profile edit marks the prior translation stale');
select is(pg_temp.p703_start('reader', 'p703-one')->>'status', 'cached',
  'an ordinary request preserves a stale copy and never translates it automatically');
update public.chapters set content = 'A changed source paragraph.' where id = pg_temp.id('p703-one');
select pg_temp.rpc_is($$select api.get_private_translation(pg_temp.id('reader'), pg_temp.id('p703-one'), false)->>'isSourceOutdated'$$,
  'true', 'an edit marks the original source outdated');

select throws_ok($$
  select pg_temp.p703_start('reader', 'p703-one', (select (payload#>>'{state,id}')::uuid from p703_job), true)
$$, 'PT429', null, 'an explicit retranslation still checks the daily cap');
update public.app_config set value = '4' where key = 'private_translation.max_chapters_per_day';
create temp table p703_replacement as
select pg_temp.p703_start('reader', 'p703-one', (select (payload#>>'{state,id}')::uuid from p703_job), true) as payload;
select ok((select payload->>'status' = 'started' and payload#>'{state,paragraphs}' = '{}'::jsonb from p703_replacement)
  and (select payload#>>'{state,id}' from p703_replacement) <> (select payload#>>'{state,id}' from p703_job),
  'explicit retranslation starts a new job with an empty copy and a new ID');

update public.app_config set value = '2' where key = 'private_translation.max_per_user';
update public.private_translations set created_at = now() - interval '1 day' where chapter_id = pg_temp.id('p703-one');
create temp table p703_only_private as select pg_temp.p703_start('reader', 'p703-two') as payload;
grant select on p703_only_private to service_role;
select is((select payload->>'status' from p703_only_private), 'started', 'starts private work without a shared translation');
select pg_temp.rpc_is($$
  select api.save_private_translation_chunk(pg_temp.id('reader'),
    (payload#>>'{state,id}')::uuid, (payload->>'leaseToken')::uuid, false, '{"0":"Đoạn riêng","1":"Đoạn cuối"}',
    null, 'Chỉ có bản riêng')->>'status' from p703_only_private
$$, 'done', 'completes a private job without creating a shared translation');
select is(pg_temp.query_as('anon', null, null,
  $$select (public.get_chapter_with_nav('p103-p703', 2)->'translation' = 'null'::jsonb)::text$$),
  'true', 'the public chapter has no translation payload when only a completed private translation exists');
select is(pg_temp.p703_start('reader', 'p703-three')->>'status', 'started', 'a new job beyond storage cap evicts the oldest');
select ok(not exists (select 1 from public.private_translations where chapter_id = pg_temp.id('p703-one')),
  'eviction removes the oldest copy');

update public.chapters set deleted_at = now() where id = pg_temp.id('p703-two');
select throws_ok($$select pg_temp.p703_start('reader', 'p703-two')$$, 'PT404', null, 'start rejects a removed chapter');
select pg_temp.rpc_throws($$select api.get_private_translation(pg_temp.id('reader'), pg_temp.id('p703-two'), false)$$,
  'PT404', 'private reads recheck chapter visibility');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1',
  'select count(id) from public.private_translations'), '1', 'RLS also hides a removed chapter');
select pg_temp.rpc_lives($$select api.delete_private_translation(pg_temp.id('reader'), pg_temp.id('p703-two'))$$,
  'owner can delete their copy of a removed chapter');
update public.private_translations set expires_at = now() - interval '1 second';
select pg_temp.rpc_is($$select api.get_private_translation(pg_temp.id('reader'), pg_temp.id('p703-three'), false) is null$$,
  'true', 'expired copies cannot be renewed by a read');
select lives_ok('select private.job_cleanup()', 'cleanup runs with the private retention rules');
select is((select count(*) from public.private_translations where user_id = pg_temp.id('reader')), 0::bigint,
  'cleanup deletes expired copies');

select * from finish();
rollback;
