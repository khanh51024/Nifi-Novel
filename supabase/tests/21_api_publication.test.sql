-- §8.12 #3–5 (DB-T4), #15, #23, #26 (R4), #28 (R1), #40 (R23).
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('draft', 'author', 'Draft For Approval', 'draft');
  perform pg_temp.make_chapter('first', 'draft', 1, 'draft');
  perform pg_temp.make_chapter('second', 'draft', 2, 'draft');
end $$;
insert into public.genres (slug, name) values ('p103-genre', 'Fixture genre');
insert into public.novel_genres (novel_id, genre_id)
select pg_temp.id('draft'), id from public.genres where slug = 'p103-genre';
update public.novels
set description = 'Original description', cover_path = id::text || '/0123456789abcdef.webp'
where id = pg_temp.id('draft');

select pg_temp.rpc_throws($$select api.create_novel(pg_temp.id('reader'), '{"rights_confirmed":true}')$$,
                          'PT403', 'reader cannot create a novel');
select pg_temp.rpc_lives($$select api.create_novel(pg_temp.id('author'), jsonb_build_object(
  'title', 'P103 New Novel', 'source_lang', 'vi', 'rights_confirmed', true,
  'genre_ids', jsonb_build_array((select id from public.genres where slug = 'p103-genre'))))$$, 'author creates draft');
select is((select moderation_status::text from public.novels where slug = 'p103-new-novel'), 'draft', 'created novel stays private');
select pg_temp.rpc_throws($$select api.update_novel(pg_temp.id('author'), pg_temp.id('draft'),
  jsonb_build_object('cover_path', pg_temp.id('reader')::text || '/0123456789abcdef.webp'))$$,
  'PT400', 'cover must use this novel ID');
select pg_temp.rpc_is($$select api.update_novel(pg_temp.id('author'), pg_temp.id('draft'), '{"description":"Draft description"}')->>'mode'$$,
                      'direct', 'draft edits apply immediately');
select pg_temp.rpc_lives($$select api.submit_novel(pg_temp.id('author'), pg_temp.id('draft'))$$, 'owner queues the novel');
select pg_temp.rpc_is($$select api.record_auto_moderation(
  (select id from public.moderation_queue where target_id = pg_temp.id('draft') and source = 'submit'),
  'approve', '{"score":0.1}')$$, 'manual', 'low-trust draft requires a human even with AI approval');
select is((select moderation_status::text from public.novels where id = pg_temp.id('draft')), 'pending', 'novel is still pending');
select pg_temp.rpc_throws($$select api.decide_moderation(pg_temp.id('moderator'),
  (select id from public.moderation_queue where target_id = pg_temp.id('draft') and source = 'submit'),
  true, 'Approved', 'wrong-hash')$$, 'PT409', 'review rejects a stale content hash');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, true, %L, %L)',
  pg_temp.id('moderator'), q.id, 'Approved', encode(private.queue_target_hash(q), 'hex')), 'moderator publishes novel')
from public.moderation_queue q where q.target_id = pg_temp.id('draft') and q.source = 'submit';
select ok((select moderation_status = 'approved' and published_at is not null
           from public.novels where id = pg_temp.id('draft')), 'approval sets published_at');

select pg_temp.rpc_lives($$select api.create_chapters(pg_temp.id('author'), pg_temp.id('draft'),
  '[{"number":3,"title":"Third","content":"Third body","volume":2},{"number":4,"title":"Fourth","content":"Fourth body"}]')$$,
  'owner creates several chapters in one request');
select is((select volume from public.chapters where novel_id = pg_temp.id('draft') and number = 3), 2::smallint, 'volume is saved');
select pg_temp.rpc_is($$select api.submit_chapters(pg_temp.id('author'), array[pg_temp.id('first'), pg_temp.id('second')])$$,
                      '2', 'one request submits both chapters');
select pg_temp.rpc_throws($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('first'), 'Changed', null)$$,
                          'PT409', 'pending chapter cannot be edited');
select pg_temp.rpc_lives($$select api.withdraw_submission(pg_temp.id('author'), 'chapter', pg_temp.id('second'))$$,
                         'owner withdraws a pending chapter');
select is((select moderation_status::text from public.chapters where id = pg_temp.id('second')), 'draft', 'withdrawal restores draft');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, true, %L, %L)',
  pg_temp.id('moderator'), q.id, 'Approved', encode(private.queue_target_hash(q), 'hex')), 'moderator approves submitted chapter')
from public.moderation_queue q where q.target_id = pg_temp.id('first') and q.source = 'submit';
select is((select chapter_count from public.novel_stats where novel_id = pg_temp.id('draft')), 1, 'only approved chapter is counted');
select pg_temp.rpc_is($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('first'),
  'Revised title', 'Revised body', 'Opening', 3::smallint)->>'mode'$$,
  'revision', 'publishing keeps the public text while the chapter revision waits');
select ok((select title = 'first' and moderation_status = 'approved' and label = 'Opening' and volume = 3
           from public.chapters where id = pg_temp.id('first')), 'public chapter stays approved and ordering metadata updates');
select pg_temp.rpc_lives($$select api.reorder_chapters(pg_temp.id('author'), pg_temp.id('draft'),
  array[(select id from public.chapters where novel_id = pg_temp.id('draft') and number = 4),
        pg_temp.id('first'), pg_temp.id('second'),
        (select id from public.chapters where novel_id = pg_temp.id('draft') and number = 3)])$$, 'owner reorders four chapters');
set constraints public.chapters_novel_number_key immediate;
select is((select number from public.chapters where id = pg_temp.id('first')), 2, 'new order is applied');
select pg_temp.rpc_lives($$select api.delete_chapter(pg_temp.id('author'), pg_temp.id('first'))$$, 'owner soft-deletes a chapter');
select is((select chapter_count from public.novel_stats where novel_id = pg_temp.id('draft')), 0, 'soft deletion updates count');

select pg_temp.rpc_is($$select api.update_novel(pg_temp.id('author'), pg_temp.id('draft'), '{"title":"Revised novel"}')->>'mode'$$,
                      'revision', 'published novel edits create a reviewable revision');
insert into public.moderation_queue (target_type, target_id, source)
values ('novel', pg_temp.id('draft'), 'report');
select is((select count(*) from public.moderation_queue where target_id = pg_temp.id('draft') and status = 'pending'),
          2::bigint, 'report and revision have separate queue entries');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, true, %L, %L)',
  pg_temp.id('moderator'), q.id, 'Approved', encode(private.queue_target_hash(q), 'hex')), 'moderator approves novel revision')
from public.moderation_queue q where q.target_id = pg_temp.id('draft') and q.source = 'revision';
select is((select title from public.novels where id = pg_temp.id('draft')), 'Revised novel', 'approval applies revision');
select pg_temp.rpc_lives($$select api.set_novel_hidden(pg_temp.id('author'), pg_temp.id('draft'), true)$$, 'owner hides novel');
select is(pg_temp.query_as('anon', null, null, 'select count(*) from public.novels where slug = ''p103-draft'''), '0',
          'author-hidden novel disappears from Data API');
select pg_temp.rpc_throws($$select api.delete_novel(pg_temp.id('reader'), pg_temp.id('draft'))$$, 'PT403', 'non-owner cannot delete');
select pg_temp.rpc_lives($$select api.delete_novel(pg_temp.id('author'), pg_temp.id('draft'))$$, 'owner deletes novel');
select ok((select deleted_at is not null from public.novels where id = pg_temp.id('draft')), 'deletion preserves novel row');

select * from finish();
rollback;
