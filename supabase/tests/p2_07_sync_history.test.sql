begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

create function pg_temp.history_entry(novel text, chapter text, paragraph int, ts timestamptz)
returns jsonb language sql as $$
  select jsonb_build_object('novelId', pg_temp.id(novel), 'chapterId', pg_temp.id(chapter),
    'paragraphIndex', paragraph, 'percent', 0.5, 'clientTs', ts)
$$;
grant execute on function pg_temp.history_entry(text, text, int, timestamptz) to service_role;

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('existing', 'author', 'Existing progress');
  perform pg_temp.make_novel('newer', 'author', 'Newer guest progress');
  perform pg_temp.make_novel('new-title', 'author', 'New title');
  perform pg_temp.make_novel('unavailable', 'author', 'Unavailable chapters');
  perform pg_temp.make_chapter('existing-chapter', 'existing', 1);
  perform pg_temp.make_chapter('earlier-chapter', 'newer', 1);
  perform pg_temp.make_chapter('later-chapter', 'newer', 2);
  perform pg_temp.make_chapter('new-chapter', 'new-title', 1);
  perform pg_temp.make_chapter('pending-chapter', 'unavailable', 1, 'pending');
  perform pg_temp.make_chapter('deleted-chapter', 'unavailable', 2);
  update public.chapters set deleted_at = now() where id = pg_temp.id('deleted-chapter');

  perform api.save_progress(pg_temp.id('reader'), pg_temp.id('existing-chapter'), 2, 0.5, now());
  perform api.save_progress(pg_temp.id('reader'), pg_temp.id('earlier-chapter'), 3, 0.5, now() - interval '1 hour');
end $$;

select ok(not has_function_privilege(role_name, 'api.sync_history(uuid,jsonb)', 'EXECUTE'),
  role_name || ' cannot call the history sync RPC')
from (values ('anon'::name), ('authenticated'::name)) as roles(role_name);
select ok(has_function_privilege('service_role', 'api.sync_history(uuid,jsonb)', 'EXECUTE'),
  'service role can call the history sync RPC');
select pg_temp.rpc_throws($$select api.sync_history(null, '[]')$$, 'PT401', 'an actor is required');
select pg_temp.rpc_throws($$select api.sync_history(pg_temp.id('missing'), '[]')$$,
  'PT401', 'an unknown actor is rejected');
select pg_temp.rpc_throws($$select api.sync_history(pg_temp.id('banned'), '[]')$$,
  'PT403', 'a banned actor cannot sync');
select pg_temp.rpc_throws($$select api.sync_history(pg_temp.id('reader'), '{}')$$,
  'PT400', 'the batch must be an array');
select pg_temp.rpc_throws($$select api.sync_history(pg_temp.id('reader'),
  (select jsonb_agg(pg_temp.history_entry('new-title', 'new-chapter', 4, now()))
    from generate_series(1, 201)))$$, 'PT400', 'more than 200 items are rejected before any writes');
select is((select count(*) from public.reading_progress where user_id = pg_temp.id('reader')),
  2::bigint, 'the oversized batch writes no progress');

select pg_temp.rpc_is($$select api.sync_history(pg_temp.id('reader'), jsonb_build_array(
  pg_temp.history_entry('existing', 'existing-chapter', 99, now() - interval '1 hour'),
  pg_temp.history_entry('newer', 'later-chapter', 4, now()),
  pg_temp.history_entry('new-title', 'new-chapter', 5, now() + interval '1 day'),
  pg_temp.history_entry('existing', 'later-chapter', 99, now() + interval '1 minute'),
  pg_temp.history_entry('unavailable', 'pending-chapter', 99, now()),
  pg_temp.history_entry('unavailable', 'deleted-chapter', 99, now()),
  pg_temp.history_entry('unavailable', 'missing', 99, now()),
  pg_temp.history_entry('existing', 'existing-chapter', 99, now()) || '{"clientTs":"invalid"}'::jsonb,
  'null'::jsonb
))$$, '2', 'batch counts only valid inserts and strictly newer updates');

select ok((select paragraph_index = 2 and client_ts = now() from public.reading_progress
  where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('existing')), 'older progress is ignored');
select ok((select chapter_id = pg_temp.id('later-chapter') and paragraph_index = 4 and percent = 0.5
  from public.reading_progress where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('newer')),
  'newer progress replaces the chapter and position');
select ok((select paragraph_index = 5 and client_ts = now() + interval '1 minute' and updated_at = now()
  from public.reading_progress where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('new-title')),
  'future progress is capped and updated_at uses server time');
select is((select count(*) from public.reading_progress where user_id = pg_temp.id('reader')),
  3::bigint, 'unavailable chapters leave no history row');

select pg_temp.rpc_is($$select api.sync_history(pg_temp.id('reader'),
  (select jsonb_agg(pg_temp.history_entry('newer', 'later-chapter', 99, now()))
    from generate_series(1, 200)))$$, '0', '200 items are accepted and equal timestamps are ignored');
select is((select paragraph_index from public.reading_progress
  where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('newer')), 4,
  'a retry at the same timestamp preserves progress');

do $$
begin
  for request in 1..10 loop
    perform pg_temp.rpc($rpc$select api.sync_history(pg_temp.id('author'), '[]')$rpc$);
  end loop;
end $$;
select pg_temp.rpc_throws($$select api.sync_history(pg_temp.id('author'), '[]')$$,
  'PT429', 'the eleventh batch in the hour is rate limited');
select pg_temp.rpc_is($$select api.sync_history(pg_temp.id('reader'), '[]')$$,
  '0', 'rate limit is per actor and an empty batch writes nothing');

select * from finish();
rollback;
