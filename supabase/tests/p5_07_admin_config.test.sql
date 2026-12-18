begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$ begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('p5-07', 'author', 'P5-07 example');
  perform pg_temp.make_chapter('p5-07-chapter', 'p5-07', 1);
end $$;

select pg_temp.rpc_throws($$select api.list_admin_config(pg_temp.id('moderator'), true)$$,
  'PT403', 'moderator cannot read administrative configuration');
select pg_temp.rpc_throws($$select api.set_config(pg_temp.id('admin'), 'feature.maintenance', 'true', true)$$,
  'PT403', 'legacy call cannot write configuration without aal2');
select pg_temp.rpc_throws($$select api.set_config(pg_temp.id('admin'), 'ai.gemini.api_key', '"example"', false, true)$$,
  'PT400', 'the configuration allowlist rejects credentials and unknown keys');
select pg_temp.rpc_throws($$select api.set_config(pg_temp.id('admin'), 'feature.maintenance', '"true"', true, true)$$,
  'PT400', 'a feature flag must be a JSON boolean');
select pg_temp.rpc_is($$select api.set_config(pg_temp.id('admin'), 'feature.maintenance', 'true', true, true)->>'value'$$,
  'true', 'admin with aal2 can enable maintenance');
select pg_temp.rpc_is($$select api.set_config(pg_temp.id('admin'), 'feature.maintenance', 'false', true, true)->>'value'$$,
  'false', 'admin with aal2 can disable maintenance');
select pg_temp.rpc_lives($$select api.set_config(pg_temp.id('admin'), 'feature.giphy', 'false', true, true)$$,
  'admin with aal2 can toggle GIPHY');
select pg_temp.rpc_is($$select (e->>'value') from jsonb_array_elements(
    api.list_admin_config(pg_temp.id('admin'), true)->'entries') e where e->>'key' = 'feature.giphy'$$,
  'false', 'admin config reads return the persisted value');
select ok(exists (select 1 from private.audit_log where actor_id = pg_temp.id('admin')
  and table_name = 'app_config' and row_id = 'feature.maintenance' and new_data->'value' = 'true'::jsonb),
  'audit trigger attributes the config update to the admin');

select pg_temp.rpc_is($$select api.save_admin_genre(pg_temp.id('admin'), null,
  '{"slug":"p5-07-used","name":"Used genre","description":null,"sortOrder":0}', true)->>'slug'$$,
  'p5-07-used', 'admin can create a genre');
select pg_temp.rpc_is($$select api.save_admin_genre(pg_temp.id('admin'),
  (select id from public.genres where slug = 'p5-07-used'), '{"name":"New name"}', true)->>'name'$$,
  'New name', 'admin can patch only the name');
insert into public.novel_genres (novel_id, genre_id)
select pg_temp.id('p5-07'), id from public.genres where slug = 'p5-07-used';
select pg_temp.rpc_throws($$select api.delete_admin_genre(pg_temp.id('admin'),
  (select id from public.genres where slug = 'p5-07-used'), true)$$,
  'PT409', 'deleting a genre used by a novel returns a conflict');
delete from public.novel_genres where novel_id = pg_temp.id('p5-07');
select pg_temp.rpc_lives($$select api.delete_admin_genre(pg_temp.id('admin'),
  (select id from public.genres where slug = 'p5-07-used'), true)$$,
  'an unused genre can be deleted');

select pg_temp.rpc_throws($$select api.create_admin_sticker(pg_temp.id('admin'),
  'p5-07', 'Used', 'p5-07/' || repeat('1', 64) || '.webp', true)$$,
  'PT400', 'a sticker requires a corresponding Storage object');
-- Metadata fixture only. The upload and encoded bytes are tested in Vitest.
insert into storage.objects (bucket_id, name) values ('stickers', 'p5-07/' || repeat('1', 64) || '.webp');
select pg_temp.rpc_is($$select api.create_admin_sticker(pg_temp.id('admin'),
  'p5-07', 'Used', 'p5-07/' || repeat('1', 64) || '.webp', true)->>'name'$$,
  'Used', 'admin can create a sticker linked to Storage');
select pg_temp.rpc_is($$select api.update_admin_sticker(pg_temp.id('admin'),
  (select id from public.stickers where pack = 'p5-07'), '{"pack":"p5-07-renamed"}', true)->>'url'$$,
  'p5-07/' || repeat('1', 64) || '.webp', 'renaming the pack preserves the image URL');
insert into public.comments (id, novel_id, user_id, sticker_id)
select pg_temp.id('p5-07-comment'), pg_temp.id('p5-07'), pg_temp.id('reader'), id
from public.stickers where pack = 'p5-07-renamed';
select pg_temp.rpc_lives($$select api.delete_admin_sticker(pg_temp.id('admin'),
  (select id from public.stickers where pack = 'p5-07-renamed'), true)$$, 'a used sticker can be hidden');
select is((select s.is_active from public.stickers s join public.comments c on c.sticker_id = s.id
  where c.id = pg_temp.id('p5-07-comment')), false, 'soft delete preserves the comment reference');
select pg_temp.rpc_lives($$select api.create_admin_sticker(pg_temp.id('admin'),
  'p5-07', 'Unused', 'p5-07/' || repeat('1', 64) || '.webp', true)$$, 'two stickers can share the same image');
select pg_temp.rpc_lives($$select api.delete_admin_sticker(pg_temp.id('admin'),
  (select id from public.stickers where pack = 'p5-07'), true)$$, 'an unused sticker can be deleted');
select is((select count(*) from public.stickers where pack = 'p5-07'), 0::bigint, 'unused sticker row is removed');

select pg_temp.rpc_throws($$select api.save_admin_banned_term(pg_temp.id('admin'),
    null, '[', 'block', 'regex', true)$$, '2201B', 'existing trigger rejects invalid regex');
select pg_temp.rpc_is($$select api.save_admin_banned_term(pg_temp.id('admin'),
    null, '^p5-07-filter$', 'block', 'regex', true)->>'matchType'$$, 'regex', 'admin can add a regex');
select pg_temp.rpc_is($$select api.save_admin_banned_term(pg_temp.id('admin'),
    (select id from private.banned_terms where term = '^p5-07-filter$'), '^p5-07-review$', 'review', null, true)->>'matchType'$$,
  'regex', 'patch without a match type preserves existing matching behavior');
select is(private.check_banned_terms('p5-07-review'), 'review', 'updated regex participates in content validation');
select pg_temp.rpc_lives($$select api.delete_admin_banned_term(pg_temp.id('admin'),
  (select id from private.banned_terms where term = '^p5-07-review$'), true)$$, 'admin can remove a banned term');

-- 17:00 UTC is midnight on the following day in Vietnam.
update public.novels set created_at = '2005-10-01 17:00:00+00' where id = pg_temp.id('p5-07');
update public.chapters set created_at = '2005-10-01 17:00:00+00' where id = pg_temp.id('p5-07-chapter');
insert into public.chapter_translations (chapter_id, source_hash, total_paragraphs, status, completed_at)
values (pg_temp.id('p5-07-chapter'), decode('00', 'hex'), 1, 'done', '2005-10-01 17:00:00+00');
insert into public.ai_usage (feature, provider, model, status, created_at)
values ('translate', 'gemini', 'test-model', 'ok', '2005-10-01 17:00:00+00');
insert into private.ai_budget_daily (day, feature, units) values ('2005-10-02', 'translate', 53);

select pg_temp.rpc_throws($$select api.get_admin_stats(pg_temp.id('reader'), '2005-10-01', '2005-10-02', true)$$,
  'PT403', 'non-admin cannot query stats');
select pg_temp.rpc_throws($$select api.get_admin_stats(pg_temp.id('admin'), '2005-10-01', '2005-12-30', true)$$,
  'PT400', 'SQL rejects over 90 inclusive days');
select pg_temp.rpc_lives($$select api.authorize_admin_stats(pg_temp.id('admin'), true)$$, 'admin stats access is audited');
select is((pg_temp.rpc($$select api.get_admin_stats(pg_temp.id('admin'), '2005-10-01', '2005-10-02', true)$$)::jsonb
    ->'days'), '[{"date":"2005-10-01","novels":0,"chapters":0,"translations":0,"aiCalls":0,"aiChars":0},
       {"date":"2005-10-02","novels":1,"chapters":1,"translations":1,"aiCalls":1,"aiChars":53}]'::jsonb,
  'daily stats use local dates, zero-fill empty days, and use recorded AI usage');
select pg_temp.rpc_is($$select ((api.get_admin_stats(pg_temp.id('admin'), '2005-10-01', '2005-10-01', true)
    ->'db'->>'sizeBytes')::bigint > 0)::text$$, 'true', 'returns measured database size');
select pg_temp.rpc_is($$select api.get_admin_stats(pg_temp.id('admin'), '2005-10-01', '2005-10-01', true)
    ->'db'->>'limitBytes'$$, (select value #>> '{}' from public.app_config where key = 'db.limit_bytes'),
  'returns the configured database limit next to the measured size');

create temporary table p5_07_queue_before as
select api.get_admin_stats(pg_temp.id('admin'), '2005-10-01', '2005-10-01', true)->'queue' as queue;
insert into public.moderation_queue (target_type, target_id, source) values
  ('novel', pg_temp.id('p5-07'), 'submit'),
  ('comment', pg_temp.id('p5-07-comment'), 'report');
with current_queue as (
  select api.get_admin_stats(pg_temp.id('admin'), '2005-10-01', '2005-10-01', true)->'queue' as queue
)
select is(jsonb_build_object('pending', (c.queue->>'pending')::int - (b.queue->>'pending')::int,
    'manual', (c.queue->>'manual')::int - (b.queue->>'manual')::int),
  '{"pending":2,"manual":1}'::jsonb, 'manual is the subset of pending items requiring manual review')
from current_queue c cross join p5_07_queue_before b;

select ok(not has_function_privilege('anon', f.oid, 'EXECUTE')
          and not has_function_privilege('authenticated', f.oid, 'EXECUTE')
          and has_function_privilege('service_role', f.oid, 'EXECUTE')
          and f.prosecdef, format('RPC %s is restricted to service_role', f.proname))
from pg_proc f
where f.pronamespace = 'api'::regnamespace and f.proname in (
  'list_admin_config', 'set_config', 'list_admin_genres', 'save_admin_genre', 'delete_admin_genre',
  'list_admin_stickers', 'authorize_admin_sticker_upload', 'create_admin_sticker', 'update_admin_sticker',
  'delete_admin_sticker', 'list_admin_banned_terms', 'save_admin_banned_term', 'delete_admin_banned_term',
  'authorize_admin_stats', 'get_admin_stats'
) order by f.proname;
select ok(not has_function_privilege('service_role', 'private.set_config(uuid,text,jsonb,boolean)', 'EXECUTE'),
  'legacy helper is inaccessible to service_role');

select * from finish();
rollback;
