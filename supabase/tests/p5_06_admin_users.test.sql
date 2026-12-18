begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$ begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('featured', 'author', 'Featured fixture');
  perform api.request_author(pg_temp.id('reader'), 'I would like to contribute');
  perform api.request_author(pg_temp.id('moderator'), 'A second request');
end $$;
update auth.users set email = 'p103+50%real@example.test' where id = pg_temp.id('reader');
update public.profiles set username = 'p103_reader' where id = pg_temp.id('reader');
update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.id('admin');

select pg_temp.rpc_throws($$select api.list_admin_announcements(pg_temp.id('admin'), true)$$, 'PT403',
  'a banned admin cannot read admin data');
update auth.users set banned_until = null where id = pg_temp.id('admin');
select pg_temp.rpc_throws($$select api.list_admin_users(pg_temp.id('reader'), null, null, null, null, 20, true)$$,
  'PT403', 'reader cannot list users even with aal2');
select pg_temp.rpc_throws($$select api.list_admin_author_requests(pg_temp.id('moderator'), 'pending', null, null, 20, true)$$,
  'PT403', 'moderator cannot list author requests even with aal2');
select pg_temp.rpc_throws($$select api.set_role(pg_temp.id('moderator'), pg_temp.id('reader'), 'admin', true, true)$$,
  'PT403', 'moderator cannot assign admin roles');
select pg_temp.rpc_throws($$select api.list_admin_announcements(pg_temp.id('admin'))$$,
  'PT403', 'admin reads require the verified staff session');
select pg_temp.rpc_throws($$select api.create_announcement(pg_temp.id('admin'), 'P5-06 notice', null, 'info', now(), null)$$,
  'PT403', 'the old create call cannot bypass aal2');
select pg_temp.rpc_throws($$select api.set_role(pg_temp.id('admin'), pg_temp.id('reader'), 'admin', true)$$,
  'PT403', 'the old role call cannot bypass aal2');
select pg_temp.rpc_throws($$select api.decide_author_request(pg_temp.id('admin'), null, true, null)$$,
  'PT403', 'the old decision call cannot bypass aal2');
select pg_temp.rpc_throws($$select api.set_featured(pg_temp.id('admin'), pg_temp.id('featured'), now())$$,
  'PT403', 'the old featured call cannot bypass aal2');

-- Isolate the last-admin case from any local seed accounts. The test rolls back.
delete from public.user_roles where role = 'admin' and user_id <> pg_temp.id('admin');
select pg_temp.rpc_throws($$select api.set_role(pg_temp.id('admin'), pg_temp.id('admin'), 'admin', false, true)$$,
  'PT409', 'the last admin cannot be removed');
select pg_temp.rpc_is($$select ((api.set_role(pg_temp.id('admin'), pg_temp.id('moderator'), 'admin', true, true)->'roles') ? 'admin')::text$$,
  'true', 'the role response reflects the grant');
select pg_temp.rpc_throws($$select api.set_role(pg_temp.id('admin'), pg_temp.id('admin'), 'admin', false, true)$$,
  'PT403', 'an admin cannot remove their own admin role even with a second admin');
select pg_temp.rpc_lives($$select api.set_role(pg_temp.id('admin'), pg_temp.id('moderator'), 'admin', false, true)$$,
  'another admin can remove the role');
select pg_temp.rpc_throws($$select api.list_admin_announcements(pg_temp.id('moderator'), true)$$,
  'PT403', 'an admin role revocation applies immediately');

select pg_temp.rpc_is($$select api.list_admin_users(pg_temp.id('admin'), '50%REAL', 'reader', null, null, 20, true)
    ->0->>'email'$$, 'p103+50%real@example.test', 'search matches email case-insensitively with a literal percent');
select pg_temp.rpc_is($$select api.list_admin_users(pg_temp.id('admin'), '_reader', 'reader', null, null, 20, true)
    ->0->>'username'$$, 'p103_reader', 'search matches username with a literal underscore');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_admin_users(pg_temp.id('admin'), '%%', null, null, null, 20, true))$$,
  '0', 'wildcards are escaped');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_admin_users(pg_temp.id('admin'), '50%real', 'admin', null, null, 20, true))$$,
  '0', 'the role filter applies along with the search');
select pg_temp.rpc_throws($$select api.list_admin_users(pg_temp.id('admin'), 'x', null, null, null, 20, true)$$,
  'PT400', 'one-character search is rejected');
select pg_temp.rpc_is($$select api.set_trust_level(pg_temp.id('admin'), pg_temp.id('reader'), 3, true)->>'trustLevel'$$,
  '3', 'admin can set trust to level three');
select pg_temp.rpc_throws($$select api.set_trust_level(pg_temp.id('admin'), pg_temp.id('reader'), 4, true)$$,
  'PT400', 'trust is bounded at the RPC');

select pg_temp.rpc_is($$select jsonb_array_length(api.list_admin_author_requests(pg_temp.id('admin'), 'pending',
    null, null, 1, true))$$, '2', 'author requests return one extra row for keyset paging');
create temporary table p5_06_requests as
select id, user_id from public.author_requests where user_id in (pg_temp.id('reader'), pg_temp.id('moderator'));
grant select on p5_06_requests to service_role;
select pg_temp.rpc_throws($$select api.decide_author_request(pg_temp.id('admin'),
    (select id from p5_06_requests where user_id = pg_temp.id('moderator')), false, null, true)$$,
  'PT400', 'rejection requires an explanation');
select pg_temp.rpc_lives($$select api.decide_author_request(pg_temp.id('admin'),
    (select id from p5_06_requests where user_id = pg_temp.id('reader')), true, null, true)$$, 'admin approves a request');
select pg_temp.rpc_lives($$select api.decide_author_request(pg_temp.id('admin'),
    (select id from p5_06_requests where user_id = pg_temp.id('moderator')), false, 'Please add more detail', true)$$,
  'admin rejects a request with an explanation');
select pg_temp.rpc_throws($$select api.decide_author_request(pg_temp.id('admin'),
    (select id from p5_06_requests where user_id = pg_temp.id('reader')), true, null, true)$$,
  'PT409', 'a repeat decision cannot notify or grant the role again');
select pg_temp.rpc_is($$select api.list_admin_author_requests(pg_temp.id('admin'), 'approved', null, null, 1, true)
    ->0->'user'->>'id'$$, pg_temp.id('reader')::text, 'status filter returns the approved request and public user');
select ok(private.has_role(pg_temp.id('reader'), 'author'), 'approval grants author');
select ok(not private.has_role(pg_temp.id('moderator'), 'author'), 'rejection does not grant author');
select is((select count(*) from public.notifications
  where user_id = pg_temp.id('reader') and type = 'author_request_result' and data->>'approved' = 'true'),
  1::bigint, 'approval emits exactly one author_request_result');

select pg_temp.rpc_lives($$select api.create_announcement(pg_temp.id('admin'), 'P5-06 notice', 'Text', 'warning',
    now() - interval '1 day', null, true)$$, 'admin creates an announcement');
select pg_temp.rpc_is($$select api.update_announcement(pg_temp.id('admin'),
    (select id from public.announcements where title = 'P5-06 notice'),
    jsonb_build_object('endsAt', now() - interval '1 hour', 'body', null), true)->>'title'$$,
  'P5-06 notice', 'admin ends a banner early, preserving fields omitted from the patch');
select ok((select body is null and ends_at < now() from public.announcements where title = 'P5-06 notice'),
  'banner is expired and body was explicitly cleared');
select pg_temp.rpc_throws($$select api.update_announcement(pg_temp.id('admin'),
    (select id from public.announcements where title = 'P5-06 notice'),
    jsonb_build_object('endsAt', now() - interval '2 days'), true)$$, '23514', 'patch validates the merged date interval');
select pg_temp.rpc_is($$select exists(select 1 from jsonb_array_elements(api.list_admin_announcements(pg_temp.id('admin'), true)) a
    where a->>'title' = 'P5-06 notice')::text$$, 'true', 'admin listing includes the expired banner');
select pg_temp.rpc_lives($$select api.set_featured(pg_temp.id('admin'), pg_temp.id('featured'), now() + interval '1 day', true)$$,
  'admin pins the novel');
select ok((select featured_until > now() from public.novels where id = pg_temp.id('featured')), 'featured deadline was saved');
select pg_temp.rpc_lives($$select api.set_featured(pg_temp.id('admin'), pg_temp.id('featured'), null, true)$$, 'admin unpins the novel');
select is((select featured_until from public.novels where id = pg_temp.id('featured')), null::timestamptz, 'deadline was cleared');

select is((select count(*) from private.audit_log
    where actor_id = pg_temp.id('admin') and action = 'UPDATE' and table_name = 'profiles'
      and row_id = pg_temp.id('reader')::text and new_data->>'trust_level' = '3'),
  1::bigint, 'trust is audited under the verified actor');
select is((select count(*) from private.audit_log
    where actor_id = pg_temp.id('admin') and action in ('SET_ROLE', 'DECIDE_AUTHOR_REQUEST', 'CREATE_ANNOUNCEMENT',
      'UPDATE_ANNOUNCEMENT', 'SET_FEATURED')),
  8::bigint, 'each successful role, decision, banner and featured write is audited');

select ok(has_function_privilege('service_role', f.signature, 'EXECUTE')
    and not has_function_privilege('anon', f.signature, 'EXECUTE')
    and not has_function_privilege('authenticated', f.signature, 'EXECUTE'), f.signature || ' is service-only')
from (values
  ('api.list_admin_users(uuid,text,public.app_role,timestamptz,uuid,integer,boolean)'),
  ('api.set_role(uuid,uuid,public.app_role,boolean,boolean)'),
  ('api.set_trust_level(uuid,uuid,integer,boolean)'),
  ('api.list_admin_author_requests(uuid,public.request_status,timestamptz,uuid,integer,boolean)'),
  ('api.decide_author_request(uuid,uuid,boolean,text,boolean)'),
  ('api.list_admin_announcements(uuid,boolean)'),
  ('api.create_announcement(uuid,text,text,public.announcement_level,timestamptz,timestamptz,boolean)'),
  ('api.update_announcement(uuid,uuid,jsonb,boolean)'),
  ('api.set_featured(uuid,uuid,timestamptz,boolean)')
) f(signature);
select ok(not has_function_privilege('service_role', f.signature, 'EXECUTE'), f.signature || ' is internal only')
from (values
  ('private.set_role(uuid,uuid,public.app_role,boolean)'),
  ('private.decide_author_request(uuid,uuid,boolean,text)'),
  ('private.create_announcement(uuid,text,text,public.announcement_level,timestamptz,timestamptz)'),
  ('private.set_featured(uuid,uuid,timestamptz)')
) f(signature);

select * from finish();
rollback;
