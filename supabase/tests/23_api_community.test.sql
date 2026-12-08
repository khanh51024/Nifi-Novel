-- §8.12 #10, #13, #21, #24, #30–31 (R5/R6), #37 (R7); R22 bookmarks.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('published', 'author', 'Published Novel');
  perform pg_temp.make_novel('draft', 'author', 'Draft Novel', 'draft');
  perform pg_temp.make_chapter('chapter', 'published', 1);
  perform pg_temp.make_chapter('hidden-chapter', 'published', 2, 'draft');
end $$;

select pg_temp.rpc_is($$select api.save_progress(pg_temp.id('reader'), pg_temp.id('chapter'), 2, 0.6, now() + interval '1 day')::text$$,
                      'true', 'reader saves progress with a future client timestamp');
select ok((select client_ts = now() + interval '1 minute' and paragraph_index = 2
           from public.reading_progress where user_id = pg_temp.id('reader')), 'future time is clamped to one minute');
select pg_temp.rpc_is($$select api.save_progress(pg_temp.id('reader'), pg_temp.id('chapter'), 0, 0.1, now())::text$$,
                      'false', 'older progress does not overwrite');
select pg_temp.rpc_lives($$select api.delete_progress(pg_temp.id('reader'), pg_temp.id('published'))$$, 'reader deletes progress');
select ok(not exists(select from public.reading_progress where user_id = pg_temp.id('reader')), 'progress is removed');

select pg_temp.rpc_throws($$select api.set_favorite(pg_temp.id('reader'), pg_temp.id('draft'), true)$$,
                          'PT404', 'draft novel cannot be favorited');
select pg_temp.rpc_lives($$select api.set_favorite(pg_temp.id('reader'), pg_temp.id('published'), true)$$, 'reader favorites public novel');
select pg_temp.rpc_lives($$select api.set_favorite(pg_temp.id('reader'), pg_temp.id('published'), true)$$, 'repeat favorite succeeds');
select is((select favorite_count from public.novel_stats where novel_id = pg_temp.id('published')), 1, 'repeat does not inflate count');
select pg_temp.rpc_throws($$select api.add_bookmark(pg_temp.id('reader'), pg_temp.id('hidden-chapter'), 0, 'Sample', null)$$,
                          'PT404', 'reader cannot bookmark draft chapter');
select pg_temp.rpc_lives($$select api.add_bookmark(pg_temp.id('reader'), pg_temp.id('chapter'), 0, repeat('x',100), 'Note')$$,
                         'reader marks published chapter');
select is((select length(excerpt) from public.bookmarks where user_id = pg_temp.id('reader')), 80, 'excerpt is truncated');
select pg_temp.rpc_lives($$select api.delete_bookmark(pg_temp.id('author'),
  (select id from public.bookmarks where user_id = pg_temp.id('reader')))$$, 'non-owner delete is a no-op');
select ok(exists(select from public.bookmarks where user_id = pg_temp.id('reader')), 'other user cannot erase a bookmark');
select pg_temp.rpc_lives($$select api.delete_bookmark(pg_temp.id('reader'),
  (select id from public.bookmarks where user_id = pg_temp.id('reader')))$$, 'reader deletes own bookmark');
select ok(not exists(select from public.bookmarks where user_id = pg_temp.id('reader')), 'bookmark is removed');

select pg_temp.rpc_is($$select api.record_view(pg_temp.id('published'), 'p103-viewer')::text$$, 'true', 'first reader view is counted');
select pg_temp.rpc_is($$select api.record_view(pg_temp.id('published'), 'p103-viewer')::text$$, 'false', 'duplicate viewer is ignored');
select is((select views from public.novel_daily_stats where novel_id = pg_temp.id('published')), 1, 'daily view count is one');

select pg_temp.rpc_throws($$select api.rate_novel(pg_temp.id('author'), pg_temp.id('published'), 5, null)$$,
                          'PT403', 'owner cannot rate own novel');
select pg_temp.rpc_lives($$select api.rate_novel(pg_temp.id('reader'), pg_temp.id('published'), 5, 'Sample review')$$,
                         'reader rates public novel');
update public.novel_ratings set moderation_status = 'rejected' where user_id = pg_temp.id('reader');
select pg_temp.rpc_lives($$select api.rate_novel(pg_temp.id('reader'), pg_temp.id('published'), 4, 'Revised review')$$,
                         'reader resubmits a rejected review');
select is((select moderation_status::text from public.novel_ratings where user_id = pg_temp.id('reader')),
          'pending', 'resubmitted rating waits for review');
select pg_temp.rpc_lives($$select api.delete_rating(pg_temp.id('reader'), pg_temp.id('published'))$$, 'reader deletes rating');
select ok(not exists(select from public.novel_ratings where user_id = pg_temp.id('reader')), 'rating is removed');

insert into private.banned_terms (term, match_type, severity)
values ('p103blocked', 'word', 'block'), ('p103review', 'word', 'review');
select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('published'),
  null, null, 'p103blocked', null, null, false, null)$$, 'PT422', 'banned term blocks comment creation');
select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('published'),
  null, null, 'https://example.test', null, null, false, null)$$, 'PT422', 'new user cannot send links');
select pg_temp.rpc_is($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('published'),
  null, null, 'p103review', null, null, false, null)->>'moderationStatus'$$, 'pending', 'review word creates pending comment');
select ok(exists(select from public.moderation_queue q join public.comments c on q.target_id = c.id
                 where c.body = 'p103review' and q.source = 'ai_flag' and q.status = 'pending'), 'comment waits for review');
select pg_temp.rpc_is($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('published'),
  null, null, 'Novel comment', null, null, false, 'p103-token')->>'moderationStatus'$$, 'approved', 'novel-level comment succeeds');
select pg_temp.rpc_is($$select ((api.create_comment(pg_temp.id('reader'), pg_temp.id('published'),
  null, null, 'Retried request', null, null, false, 'p103-token')->>'id') =
  (select id::text from public.comments where body = 'Novel comment'))::text$$, 'true', 'idempotent retry reuses original response');
select ok(not exists(select from public.comments where body = 'Retried request'), 'idempotent retry did not add another comment');
select pg_temp.rpc_throws($$select api.edit_comment(pg_temp.id('reader'),
  (select id from public.comments where body = 'Novel comment'), 'https://example.test')$$, 'PT422', 'edit reruns link filter');
select pg_temp.rpc_is($$select api.edit_comment(pg_temp.id('reader'),
  (select id from public.comments where body = 'Novel comment'), 'Updated comment')->>'moderationStatus'$$, 'approved',
  'owner edits comment inside the edit window');

select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('author'), pg_temp.id('published'), pg_temp.id('chapter'),
  (select id from public.comments where body = 'Updated comment'), 'Wrong target', null, null, false, null)$$,
  'PT400', 'reply must target the same chapter or the same novel-level thread');
select pg_temp.rpc_lives($$select api.create_comment(pg_temp.id('author'), pg_temp.id('published'), null,
  (select id from public.comments where body = 'Updated comment'), 'Reply to reader', null, null, false, null)$$,
  'author replies to the reader');
select ok(exists(select from public.notifications where user_id = pg_temp.id('reader') and type = 'comment_reply'),
          'reply notifies parent author');
select pg_temp.rpc_lives($$select api.set_reaction(pg_temp.id('reader'),
  (select id from public.comments where body = 'Reply to reader'), 'like')$$, 'reader reacts to the visible reply');
select pg_temp.rpc_lives($$select api.set_reaction(pg_temp.id('moderator'),
  (select id from public.comments where body = 'Reply to reader'), 'love')$$, 'moderator reacts to the same reply');
select is((select count(*) from public.notifications where user_id = pg_temp.id('author') and type = 'comment_reaction'),
          1::bigint, 'reactions merge into one notification');

select pg_temp.rpc_lives($$select api.set_comment_visibility(pg_temp.id('moderator'),
  (select id from public.comments where body = 'Reply to reader'), false, 'Reason')$$, 'moderator hides reply');
select ok(not exists(select from public.notifications where type in ('comment_reply','comment_reaction')
                     and comment_id = (select id from public.comments where body = 'Reply to reader'))
          and exists(select from public.notifications where type = 'comment_hidden' and user_id = pg_temp.id('author')),
          'hide removes incoming notifications and informs the commenter');
select pg_temp.rpc_throws($$select api.set_reaction(pg_temp.id('reader'),
  (select id from public.comments where body = 'Reply to reader'), 'love')$$, 'PT404', 'hidden reply cannot receive reactions');

select pg_temp.rpc_lives($$select api.delete_comment(pg_temp.id('author'),
  (select id from public.comments where body = 'Reply to reader'))$$, 'reply without children is deleted');
select ok(not exists(select from public.comments where body = 'Reply to reader'), 'reply is hard-deleted');
select pg_temp.rpc_is($$select api.record_auto_moderation_target('comment',
  (select id from public.comments where body = 'Updated comment'), 'reject', '{"score":0.9}')$$, 'rejected',
  'AI can hide an approved comment with no queue entry');
select is((select moderation_status::text from public.comments where body = 'Updated comment'), 'rejected', 'AI rejection is persisted');

update public.profiles set muted_until = now() + interval '1 day' where id = pg_temp.id('reader');
select pg_temp.rpc_throws($$select api.edit_comment(pg_temp.id('reader'),
  (select id from public.comments where body = 'Updated comment'), 'Edited while muted')$$, 'PT403', 'mute blocks edits');
select pg_temp.rpc_throws($$select api.rate_novel(pg_temp.id('reader'), pg_temp.id('published'), 4, 'New review')$$,
                          'PT403', 'mute blocks written reviews');

insert into public.notifications (user_id, type, data)
values (pg_temp.id('reader'), 'warning', '{"fixture":"p103-read"}'), (pg_temp.id('author'), 'warning', '{"fixture":"p103-read"}');
select pg_temp.rpc_is($$select api.mark_notifications_read(pg_temp.id('reader'),
  array(select id from public.notifications where data->>'fixture' = 'p103-read'))$$, '1', 'reader can mark only own notification');
select ok((select read_at is null from public.notifications
           where data->>'fixture' = 'p103-read' and user_id = pg_temp.id('author')), 'other notification remains unread');

select * from finish();
rollback;
