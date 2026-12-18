-- §8.12 #12, #22–24 (R17), #34 (R9). Client EXECUTE denials are tested in 00_catalog.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('system');
  perform pg_temp.make_user('departing', 'moderator');
  perform pg_temp.make_user('removing', 'author');
  perform pg_temp.make_novel('transfer', 'departing', 'Transferred Novel');
  perform pg_temp.make_novel('remove', 'removing', 'Removed Novel');
end $$;

select pg_temp.rpc_throws($$select api.update_profile(pg_temp.id('banned'), 'New name', null, null, false)$$,
                          'PT403', 'banned account cannot edit its profile through service_role');
select pg_temp.rpc_lives($$select api.update_profile(pg_temp.id('reader'), '  New name  ', 'Bio', null, true)$$,
                         'active reader updates profile');
select is((select display_name from public.profiles where id = pg_temp.id('reader')), 'New name', 'display name is trimmed');
select pg_temp.rpc_lives($$select api.change_username(pg_temp.id('reader'), 'p103_renamed')$$, 'first username change succeeds');
select pg_temp.rpc_throws($$select api.change_username(pg_temp.id('reader'), 'p103_too_soon')$$,
                          'PT429', 'username cannot change again inside 30 days');
select pg_temp.rpc_throws($$select api.update_settings(pg_temp.id('reader'), null, null, null, true, false)$$,
                          'PT400', '18+ requires confirmation');
select pg_temp.rpc_lives($$select api.update_settings(pg_temp.id('reader'), '{"fontSize":20}', null, null, true, true)$$,
                         'reader saves preferences and confirms 18+');
select ok((select show_mature and reader = '{"fontSize":20}' from public.user_settings where user_id = pg_temp.id('reader')),
          'preferences and mature opt-in are persisted');

select pg_temp.rpc_lives($$select api.request_author(pg_temp.id('reader'), 'I would like to contribute')$$, 'reader requests author role');
select pg_temp.rpc_throws($$select api.request_author(pg_temp.id('reader'), 'Duplicate')$$, 'PT409', 'duplicate request is declined');
select pg_temp.rpc_throws($$select api.decide_author_request(pg_temp.id('moderator'),
  (select id from public.author_requests where user_id = pg_temp.id('reader')), true, 'Approved', true)$$,
  'PT403', 'moderator cannot grant author role through request');
select pg_temp.rpc_lives($$select api.decide_author_request(pg_temp.id('admin'),
  (select id from public.author_requests where user_id = pg_temp.id('reader')), true, 'Approved', true)$$, 'admin approves author request');
select ok(exists(select from public.user_roles where user_id = pg_temp.id('reader') and role = 'author'), 'author role is granted');

select pg_temp.rpc_throws($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('admin'), now() + interval '1 day', 'Reason')$$,
                          'PT403', 'moderator cannot ban an admin');
select pg_temp.rpc_throws($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('reader'), now() + interval '8 days', 'Reason')$$,
                          'PT403', 'moderator cannot ban for more than seven days');
select pg_temp.rpc_lives($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('reader'), now() + interval '7 days', 'Reason')$$,
                         'moderator can ban for seven days');
select pg_temp.rpc_throws($$select api.update_settings(pg_temp.id('reader'), '{}', null, null, null)$$, 'PT403',
                          'new sanction applies to RPCs immediately');
select pg_temp.rpc_lives($$select api.unban_user(pg_temp.id('moderator'), pg_temp.id('reader'))$$, 'moderator lifts a short ban');
select pg_temp.rpc_lives($$select api.ban_user(pg_temp.id('admin'), pg_temp.id('reader'), null, 'Reason')$$, 'admin applies unlimited ban');
select pg_temp.rpc_throws($$select api.unban_user(pg_temp.id('moderator'), pg_temp.id('reader'))$$, 'PT403',
                          'moderator cannot lift unlimited ban');
select pg_temp.rpc_lives($$select api.unban_user(pg_temp.id('admin'), pg_temp.id('reader'))$$, 'admin lifts unlimited ban');
select pg_temp.rpc_throws($$select api.mute_user(pg_temp.id('moderator'), pg_temp.id('admin'), now() + interval '1 day', 'Reason')$$,
                          'PT403', 'moderator cannot mute staff');
select pg_temp.rpc_throws($$select api.mute_user(pg_temp.id('moderator'), pg_temp.id('reader'), now() + interval '31 days', 'Reason')$$,
                          'PT403', 'moderator cannot mute for more than thirty days');
select pg_temp.rpc_lives($$select api.mute_user(pg_temp.id('moderator'), pg_temp.id('reader'), now() + interval '30 days', 'Reason')$$,
                         'moderator applies a thirty-day mute');
select pg_temp.rpc_lives($$select api.warn_user(pg_temp.id('moderator'), pg_temp.id('reader'), 'Sample warning')$$,
                         'moderator issues a warning');
select is((select data->>'message' from public.notifications
           where user_id = pg_temp.id('reader') and data->>'event' = 'warning'), 'Sample warning', 'warning is delivered');

select pg_temp.rpc_throws($$select api.create_announcement(pg_temp.id('moderator'), 'Notice', 'Body', 'info', now(), null, true)$$,
                          'PT403', 'moderator cannot publish system announcement');
select pg_temp.rpc_lives($$select api.create_announcement(pg_temp.id('admin'), 'P103 Notice', 'Body', 'info', now(), null, true)$$,
                         'admin publishes an announcement');
select pg_temp.rpc_lives($$select api.set_config(pg_temp.id('admin'), 'rank.genre_pool_size', '42', false, true)$$, 'admin writes configuration');
select is((select value from public.app_config where key = 'rank.genre_pool_size'), '42'::jsonb, 'configuration is persisted');
select pg_temp.rpc_lives($$select api.set_featured(pg_temp.id('admin'), pg_temp.id('transfer'), now() + interval '1 day', true)$$,
                         'admin features novel');
select ok((select featured_until > now() from public.novels where id = pg_temp.id('transfer')), 'novel is featured');
select pg_temp.rpc_throws($$select api.set_role(pg_temp.id('admin'), pg_temp.id('reader'), 'reader', false, true)$$,
                          'PT400', 'default reader role cannot be removed');
select pg_temp.rpc_lives($$select api.set_role(pg_temp.id('admin'), pg_temp.id('reader'), 'moderator', true, true)$$, 'admin grants role');
select ok(exists(select from public.user_roles where user_id = pg_temp.id('reader') and role = 'moderator'), 'moderator role is persisted');

update public.profiles set is_system = false where is_system;
select pg_temp.rpc_throws($$select api.prepare_account_deletion(pg_temp.id('departing'), 'transfer')$$,
                          'PT409', 'no transfer is possible before a system account is configured');
update public.profiles set is_system = true where id = pg_temp.id('system');
select pg_temp.rpc_is($$select (api.prepare_account_deletion(pg_temp.id('departing'), 'transfer')->'avatars')::text$$,
                      '[]', 'returns an empty avatar manifest for this account');
select is((select uploader_id from public.novels where id = pg_temp.id('transfer')), pg_temp.id('system'), 'novel is transferred');
delete from auth.users where id = pg_temp.id('departing');
select ok(not exists(select from public.profiles where id = pg_temp.id('departing')), 'Auth can delete a former moderator');

update public.novels set cover_path = id::text || '/0123456789abcdef.webp' where id = pg_temp.id('remove');
select pg_temp.rpc_is($$select api.prepare_account_deletion(pg_temp.id('removing'), 'remove')->'covers'->>0$$,
                      pg_temp.id('remove')::text || '/0123456789abcdef.webp', 'removal returns the cover cleanup path');
select ok((select deleted_at is not null and cover_path is null and uploader_id = pg_temp.id('system')
           from public.novels where id = pg_temp.id('remove')), 'removal unpublishes novel and detaches cover');

select * from finish();
rollback;
