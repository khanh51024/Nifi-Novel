begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('notification-thread', 'author', 'Notification thread');
  perform pg_temp.make_novel('notification-draft', 'author', 'Draft novel', 'draft');
  perform pg_temp.make_chapter('notification-chapter', 'notification-thread', 1);
  perform pg_temp.make_chapter('notification-draft-chapter', 'notification-thread', 2, 'draft');
end $$;

insert into public.comments (id, novel_id, chapter_id, user_id, body, moderation_status) values
  (pg_temp.id('notification-root'), pg_temp.id('notification-thread'), pg_temp.id('notification-chapter'),
    pg_temp.id('reader'), 'Notification test root', 'approved'),
  (pg_temp.id('notification-hidden'), pg_temp.id('notification-thread'), null,
    pg_temp.id('author'), 'Hidden notification test comment', 'pending');

insert into public.notifications (user_id, type, novel_id, chapter_id, comment_id, data, read_at, created_at)
values
  (pg_temp.id('reader'), 'warning', null, null, null, '{"reason":"first"}', null, now()),
  (pg_temp.id('reader'), 'warning', null, null, null, '{"reason":"second"}', now(), now()),
  (pg_temp.id('moderator'), 'warning', null, null, null, '{"reason":"other"}', null, now()),
  (pg_temp.id('reader'), 'novel_comment', pg_temp.id('notification-draft'), null, null, '{"count":1}', now(), now()),
  (pg_temp.id('reader'), 'new_chapter', pg_temp.id('notification-thread'), pg_temp.id('notification-draft-chapter'),
    null, '{"count":1,"lastNumber":2}', now(), now()),
  (pg_temp.id('reader'), 'comment_reply', null, null, pg_temp.id('notification-hidden'), '{}', now(), now());

create function pg_temp.notification_page(p_user text, p_type public.notification_type default null,
  p_unread boolean default false, p_after_at timestamptz default null, p_after_id bigint default null,
  p_limit int default 20) returns jsonb language sql as $$
  select pg_temp.rpc(format('select api.list_notifications(%L,%L,%L,%L,%L,%L)',
    pg_temp.id(p_user), p_type, p_unread, p_after_at, p_after_id, p_limit))::jsonb
$$;

select is(jsonb_array_length(pg_temp.notification_page('reader')), 2,
  'list filters foreign rows and inaccessible novels, chapters, and comments');
select is(pg_temp.notification_page('reader')->0->'data'->>'reason', 'second', 'tied timestamps sort by descending ID');
select is(pg_temp.notification_page('reader', 'warning', true)->0->'data'->>'reason', 'first', 'supports type and unread filters');
with first_page as (select pg_temp.notification_page('reader', p_limit => 1)->0 as item)
select is(pg_temp.notification_page('reader', p_after_at => (item->>'createdAt')::timestamptz,
  p_after_id => (item->>'id')::bigint)->0->'data'->>'reason', 'first', 'cursor advances through tied timestamps') from first_page;

select ok(not has_function_privilege('anon', oid, 'EXECUTE')
  and not has_function_privilege('authenticated', oid, 'EXECUTE')
  and has_function_privilege('service_role', oid, 'EXECUTE'), proname || ' is service-only')
from pg_proc where pronamespace = 'api'::regnamespace
  and proname in ('list_notifications', 'count_unread_notifications', 'mark_notifications_read_checked');
select pg_temp.rpc_throws($$select api.list_notifications(pg_temp.id('banned'), null, false, null, null, 20)$$,
  'PT403', 'banned users cannot list notifications');
select pg_temp.rpc_throws($$select api.mark_notifications_read_checked(pg_temp.id('banned'), null)$$,
  'PT403', 'banned users cannot mark notifications read');
select pg_temp.rpc_is($$select api.count_unread_notifications(pg_temp.id('reader'))$$, '1', 'counts only own unread');
select pg_temp.rpc_is($$select api.mark_notifications_read_checked(pg_temp.id('reader'),
  array(select id from public.notifications where data->>'reason' in ('first','other')))$$,
  '1', 'marks only selected notifications belonging to the actor');
select pg_temp.rpc_is($$select api.count_unread_notifications(pg_temp.id('moderator'))$$, '1', 'other user remains unread');
select pg_temp.rpc_is($$select api.count_unread_notifications(pg_temp.id('reader'))$$, '0', 'marked notification leaves unread count');

select pg_temp.rpc_lives($$select api.create_comment(pg_temp.id('author'), pg_temp.id('notification-thread'),
  pg_temp.id('notification-chapter'), pg_temp.id('notification-root'), 'First reply', null, null, false, null)$$,
  'a real reply creates a notification');
select pg_temp.rpc_is($$select api.count_unread_notifications(pg_temp.id('reader'))$$, '1', 'reply raises unread count');
select ok(pg_temp.notification_page('reader', 'comment_reply', true)->0 @> jsonb_build_object(
  'actor', jsonb_build_object('id', pg_temp.id('author')), 'novel', jsonb_build_object('id', pg_temp.id('notification-thread')),
  'chapter', jsonb_build_object('id', pg_temp.id('notification-chapter')), 'data', '{}'::jsonb), 'reply projects visible references');
select ok(pg_temp.notification_page('reader', 'comment_reply', true)::text not like '%First reply%', 'reply body stays private');
select pg_temp.rpc_is($$select api.mark_notifications_read_checked(pg_temp.id('reader'), null)$$, '1', 'marks all own unread');
select pg_temp.rpc_is($$select api.mark_notifications_read_checked(pg_temp.id('reader'), null)$$, '0', 'repeated mark is a no-op');
select pg_temp.rpc_is($$select api.count_unread_notifications(pg_temp.id('reader'))$$, '0', 'mark-all returns unread count to zero');
select pg_temp.rpc_lives($$select api.update_settings(pg_temp.id('reader'), null, null, '{"comment_reply":false}', null)$$,
  'settings switch off reply notifications');
select pg_temp.rpc_lives($$select api.create_comment(pg_temp.id('author'), pg_temp.id('notification-thread'),
  pg_temp.id('notification-chapter'), pg_temp.id('notification-root'), 'Second reply', null, null, false, null)$$,
  'replies still work when notifications are off');
select pg_temp.rpc_is($$select api.count_unread_notifications(pg_temp.id('reader'))$$, '0', 'disabled reply does not raise unread count');
select is(jsonb_array_length(pg_temp.notification_page('reader', 'comment_reply')), 1, 'disabled reply creates no row');

insert into public.announcements (title, starts_at, ends_at) values
  ('p407-active', now() - interval '1 minute', now() + interval '1 minute'),
  ('p407-expired', now() - interval '2 minutes', now() - interval '1 minute'),
  ('p407-future', now() + interval '1 minute', null);
select is(pg_temp.query_as('anon', null, null,
  $$select string_agg(title, ',') from public.announcements where title like 'p407-%'$$),
  'p407-active', 'public announcement policy excludes expired and future banners');

create function pg_temp.unread_plan() returns json language plpgsql as $$
declare query_plan json;
begin
  execute 'explain (format json) select count(*) from public.notifications where user_id = $1 and read_at is null'
    into query_plan using pg_temp.id('reader');
  return query_plan;
end $$;
-- Give the planner a reader with a long read history and only one unread item.
insert into public.notifications (user_id, type, read_at)
select pg_temp.id('reader'), 'warning', now() from generate_series(1, 1024);
insert into public.notifications (user_id, type) values (pg_temp.id('reader'), 'warning');
analyze public.notifications;
select is(pg_temp.unread_plan()->0->'Plan'->'Plans'->0->>'Index Name', 'notifications_unread_idx',
  'unread count uses the existing partial index for a reader with a long read history');

select * from finish();
rollback;
