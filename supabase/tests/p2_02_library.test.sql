begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('published', 'author', 'Library public novel');
  perform pg_temp.make_novel('another', 'author', 'Library second novel');
  perform pg_temp.make_novel('draft', 'author', 'Library draft', 'draft');
  perform pg_temp.make_chapter('chapter', 'published', 1);
  perform pg_temp.make_chapter('another-chapter', 'another', 1);
  insert into public.bookmarks (id, user_id, novel_id, chapter_id, paragraph_index, excerpt)
    values (pg_temp.id('bookmark'), pg_temp.id('reader'), pg_temp.id('published'), pg_temp.id('chapter'), 0, 'Sample');
end $$;

select ok(not has_function_privilege(role_name, 'api.update_bookmark_note(uuid,uuid,text)', 'EXECUTE'),
  role_name || ' cannot edit bookmarks through RPC')
from (values ('anon'::name), ('authenticated'::name)) as roles(role_name);
select ok(has_function_privilege('service_role', 'api.update_bookmark_note(uuid,uuid,text)', 'EXECUTE'),
  'service role can call the note RPC');

select pg_temp.rpc_throws(
  $$select api.update_bookmark_note(null, pg_temp.id('bookmark'), 'Changed')$$,
  'PT401', 'note update requires an actor');
select pg_temp.rpc_throws(
  $$select api.update_bookmark_note(pg_temp.id('banned'), pg_temp.id('bookmark'), 'Changed')$$,
  'PT403', 'banned actor cannot update notes');
select pg_temp.rpc_throws(
  $$select api.update_bookmark_note(pg_temp.id('author'), pg_temp.id('bookmark'), 'Changed')$$,
  'PT404', 'another member cannot edit the note');
select pg_temp.rpc_throws(
  $$select api.update_bookmark_note(pg_temp.id('author'), pg_temp.id('missing'), 'Changed')$$,
  'PT404', 'missing and foreign bookmarks give the same status');
select pg_temp.rpc_throws(
  $$select api.delete_bookmark(pg_temp.id('author'), pg_temp.id('bookmark'), true)$$,
  'PT404', 'strict delete does not disclose a foreign bookmark');
select pg_temp.rpc_lives(
  $$select api.update_bookmark_note(pg_temp.id('reader'), pg_temp.id('bookmark'), 'Changed')$$,
  'owner edits the note');
select is((select note from public.bookmarks where id = pg_temp.id('bookmark')), 'Changed', 'note stored');
select pg_temp.rpc_lives(
  $$select api.update_bookmark_note(pg_temp.id('reader'), pg_temp.id('bookmark'), null)$$,
  'owner clears note');
select is((select note from public.bookmarks where id = pg_temp.id('bookmark')), null::text, 'note cleared');
select pg_temp.rpc_lives(
  $$select api.delete_bookmark(pg_temp.id('reader'), pg_temp.id('bookmark'), true)$$,
  'owner can delete the bookmark');
select ok(not exists(select from public.bookmarks where id = pg_temp.id('bookmark')), 'bookmark deleted');

select pg_temp.rpc_throws(
  $$select api.save_progress(pg_temp.id('reader'), pg_temp.id('another'), pg_temp.id('chapter'), 0, 0.1, now())$$,
  'PT404', 'chapter must belong to the route novel');
select pg_temp.rpc_is(
  $$select api.save_progress(pg_temp.id('reader'), pg_temp.id('published'),
    pg_temp.id('chapter'), 2, 0.6, now() + interval '1 day')::text$$,
  'true', 'valid progress is written');
select pg_temp.rpc_is(
  $$select api.save_progress(pg_temp.id('reader'), pg_temp.id('published'),
    pg_temp.id('chapter'), 0, 0.1, now())::text$$,
  'false', 'out-of-order progress is ignored');
select ok((select paragraph_index = 2 and client_ts = now() + interval '1 minute'
  from public.reading_progress where user_id = pg_temp.id('reader')), 'new progress survives and time is clamped');

select pg_temp.rpc_lives(
  $$select api.save_progress(pg_temp.id('reader'), pg_temp.id('another'),
    pg_temp.id('another-chapter'), 0, 0.1, now())$$, 'reader adds another title to history');
select pg_temp.rpc_lives(
  $$select api.save_progress(pg_temp.id('author'), pg_temp.id('published'),
    pg_temp.id('chapter'), 0, 0.1, now())$$, 'other member also has history');
select pg_temp.rpc_lives(
  $$select api.delete_progress(pg_temp.id('reader'), pg_temp.id('published'))$$, 'reader deletes one title');
select is((select count(*) from public.reading_progress where user_id = pg_temp.id('reader')),
  1::bigint, 'single delete retains other titles');
select pg_temp.rpc_lives(
  $$select api.delete_progress(pg_temp.id('reader'), null)$$, 'reader clears their history');
select is((select count(*) from public.reading_progress where user_id = pg_temp.id('reader')),
  0::bigint, 'reader history is empty');
select is((select count(*) from public.reading_progress where user_id = pg_temp.id('author')),
  1::bigint, 'other member history remains');

select pg_temp.rpc_lives(
  $$select api.set_favorite(pg_temp.id('reader'), pg_temp.id('published'), true, false)$$,
  'reader adds a favorite with notifications off');
select pg_temp.rpc_lives(
  $$select api.set_favorite(pg_temp.id('reader'), pg_temp.id('published'), true, null)$$,
  'repeat favorite without a notification preference succeeds');
select is((select notify_new_chapter from public.favorites where user_id = pg_temp.id('reader')), false,
  'omitted notification preference preserves the existing value');

delete from public.user_settings where user_id = pg_temp.id('reader');
select pg_temp.rpc_lives(
  $$select api.update_settings(pg_temp.id('reader'), '{"fontSize":20}', null, null, null)$$,
  'partial settings create a missing settings row');
select pg_temp.rpc_lives(
  $$select api.update_settings(pg_temp.id('reader'), null, '{"rate":1.2}', null, null)$$,
  'second partial settings update succeeds');
select ok((select reader = '{"fontSize":20}' and voice = '{"rate":1.2}' and not show_mature
  from public.user_settings where user_id = pg_temp.id('reader')), 'omitted settings are preserved');

insert into private.rate_limit (key, window_start, hits)
values ('view:' || pg_temp.id('published') || ':user:' || pg_temp.id('reader'),
  (private.vn_today() - 1)::timestamp at time zone 'Asia/Ho_Chi_Minh', 1);
select pg_temp.rpc_is(
  $$select api.record_view(pg_temp.id('published'), 'user:' || pg_temp.id('reader'))::text$$,
  'true', 'viewer can count again on the next Vietnamese day');
select pg_temp.rpc_is(
  $$select api.record_view(pg_temp.id('published'), 'user:' || pg_temp.id('reader'))::text$$,
  'false', 'same-day repeat does not increment views');
select is((select views from public.novel_daily_stats where novel_id = pg_temp.id('published')
  and day = private.vn_today()), 1, 'one view recorded in the local-day aggregate');
select pg_temp.rpc_throws(
  $$select api.record_view(pg_temp.id('draft'), 'user:' || pg_temp.id('reader'))$$,
  'PT404', 'draft views cannot be counted');

select is(pg_temp.query_as('anon', null, null,
  $$select count(*) from public.chapters c join public.novels n on n.id = c.novel_id
    where n.slug = 'p202-long-toc'$$), '250', 'all 250 seeded chapters are visible');
select is(pg_temp.query_as('anon', null, null,
  $$select n.slug from public.novel_slug_history h join public.novels n on n.id = h.novel_id
    where h.old_slug = 'p202-old-slug'$$), 'p202-renamed', 'seeded slug history resolves publicly');
select pg_temp.rpc_is($$select api.novel_gone('p202-gone')::text$$, 'true', 'seeded removed novel has a tombstone');
select ok((select is_mature from public.novels where slug = 'p110-winter'), 'P1-10 mature fixture remains mature');
select pg_temp.rpc_is(
  $$select api.translation_is_stale(t.id)::text from public.chapter_translations t
    join public.chapters c on c.id = t.chapter_id join public.novels n on n.id = c.novel_id
    where n.slug = 'p202-long-toc' and c.number = 1 and t.status = 'done' and t.is_canonical$$,
  'false', 'chapter 1 has a fresh completed translation');
select pg_temp.rpc_is(
  $$select api.translation_is_stale(t.id)::text from public.chapter_translations t
    join public.chapters c on c.id = t.chapter_id join public.novels n on n.id = c.novel_id
    where n.slug = 'p202-long-toc' and c.number = 2 and t.status = 'done' and t.is_canonical$$,
  'true', 'chapter 2 has a stale completed translation');

select * from finish();
rollback;
