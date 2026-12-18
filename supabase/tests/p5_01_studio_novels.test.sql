begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('studio_other', 'author');
  perform pg_temp.make_user('studio_create', 'author');
  perform pg_temp.make_user('studio_banned', 'author', true);
  perform pg_temp.make_novel('studio-draft', 'author', 'Draft title', 'draft', 'vi');
  perform pg_temp.make_novel('studio-public', 'author', 'Published title', 'approved', 'en');
  perform pg_temp.make_novel('studio-other', 'studio_other', 'Other title', 'draft', 'vi');
  perform pg_temp.make_novel('studio-seed', 'studio_create', 'Seeded title', 'draft', 'vi');
  perform pg_temp.make_chapter('studio-chapter', 'studio-public', 1, 'draft');
  perform pg_temp.make_chapter('studio-removed-chapter', 'studio-public', 2, 'draft');
end $$;

insert into public.genres (slug, name) values ('p501-active', 'Studio test'), ('p501-other', 'Alternate genre');
insert into public.novel_genres (novel_id, genre_id)
select pg_temp.id('studio-draft'), id from public.genres where slug = 'p501-active';
update public.chapters set deleted_at = now() where id = pg_temp.id('studio-removed-chapter');
update public.novels set cover_path = id::text || '/0123456789abcdef.webp' where id = pg_temp.id('studio-public');

select pg_temp.rpc_throws($$select api.update_novel(pg_temp.id('studio_other'), pg_temp.id('studio-public'), '{"title":"Other"}')$$,
  'PT403', 'other authors cannot update');
select pg_temp.rpc_throws($$select api.submit_novel(pg_temp.id('studio_other'), pg_temp.id('studio-draft'))$$,
  'PT403', 'other authors cannot submit');
select pg_temp.rpc_throws($$select api.set_novel_hidden(pg_temp.id('studio_other'), pg_temp.id('studio-public'), true)$$,
  'PT403', 'other authors cannot hide');
select pg_temp.rpc_throws($$select api.delete_novel(pg_temp.id('studio_other'), pg_temp.id('studio-public'))$$,
  'PT403', 'other authors cannot delete');
select pg_temp.rpc_throws($$select api.resolve_studio_novel(pg_temp.id('reader'), null, 'p103-studio-public')$$,
  'PT403', 'reader cannot resolve an editable novel');
select pg_temp.rpc_throws($$select api.resolve_studio_novel(pg_temp.id('studio_banned'), pg_temp.id('studio-public'), null)$$,
  'PT403', 'banned author cannot resolve a target');
select pg_temp.rpc_throws($$select api.list_studio_novels(pg_temp.id('studio_banned'), null, null, null, 20)$$,
  'PT403', 'banned author cannot list studio novels');
select pg_temp.rpc_is($$select api.resolve_studio_novel(pg_temp.id('author'), null, 'p103-studio-public')->>'id'$$,
  pg_temp.id('studio-public')::text, 'resolves an authorized slug');
select pg_temp.rpc_is($$select api.resolve_studio_novel(pg_temp.id('admin'), pg_temp.id('studio-public'), null)->>'slug'$$,
  'p103-studio-public', 'admin may resolve another author’s UUID');

select pg_temp.rpc_throws($$select api.submit_novel(pg_temp.id('author'), pg_temp.id('studio-draft'))$$,
  'PT400', 'submission requires description and cover');
select pg_temp.rpc_throws($$select api.update_novel(pg_temp.id('author'), pg_temp.id('studio-draft'),
  jsonb_build_object('cover_path', pg_temp.id('studio_other') || '/0123456789abcdef.webp'))$$,
  'PT400', 'RPC rejects a cover from another novel directory');
select throws_ok($$update public.novels set cover_path = pg_temp.id('studio_other') || '/0123456789abcdef.webp'
  where id = pg_temp.id('studio-draft')$$, '23514', null, 'novels reject another directory at table level');
select throws_ok($$insert into public.novel_revisions (novel_id, title, cover_path)
  values (pg_temp.id('studio-public'), 'Revision', pg_temp.id('studio_other') || '/0123456789abcdef.webp')$$,
  '23514', null, 'revisions reject another directory at table level');

select pg_temp.rpc_is($$select api.update_novel(pg_temp.id('author'), pg_temp.id('studio-draft'),
  jsonb_build_object('cover_path', pg_temp.id('studio-draft') || '/0123456789abcdef.webp',
    'description', 'Studio draft description', 'source_lang', 'zh'))->>'mode'$$,
  'direct', 'draft edit saves metadata and cover');
select is((select source_lang::text from public.glossaries where novel_id = pg_temp.id('studio-draft')), 'zh',
  'source language change provisions the novel glossary');
select pg_temp.rpc_lives($$select api.submit_novel(pg_temp.id('author'), pg_temp.id('studio-draft'))$$,
  'complete draft enters moderation');
select pg_temp.rpc_throws($$select api.update_novel(pg_temp.id('author'), pg_temp.id('studio-draft'), '{"status":"hiatus"}')$$,
  'PT409', 'pending novel cannot be edited');
select pg_temp.rpc_is($$select api.withdraw_studio_submission(pg_temp.id('author'), 'novel', pg_temp.id('studio-draft'))$$,
  'submission', 'withdrawal identifies a submission');
select is((select moderation_status::text from public.novels where id = pg_temp.id('studio-draft')), 'draft',
  'withdrawal restores draft');

select pg_temp.rpc_is($$select api.update_novel(pg_temp.id('author'), pg_temp.id('studio-public'),
  jsonb_build_object('cover_path', pg_temp.id('studio-public') || '/fedcba9876543210.webp', 'title', 'Revised title',
    'source_lang', 'vi', 'origin_lang', 'zh', 'genre_slugs', jsonb_build_array('p501-other'), 'status', 'completed'))->>'mode'$$,
  'revision', 'published novel metadata creates a queued revision');
select ok((select title = 'Published title' and source_lang = 'en' and cover_path like '%/0123456789abcdef.webp'
  and status = 'completed' from public.novels where id = pg_temp.id('studio-public')),
  'published content is preserved and progress changes immediately');
select is((select g.slug from public.novel_genres ng join public.genres g on g.id = ng.genre_id
  where ng.novel_id = pg_temp.id('studio-public')), 'p501-other', 'genre applies immediately');
select pg_temp.rpc_throws($$select api.update_novel(pg_temp.id('author'), pg_temp.id('studio-public'), '{"title":"Second"}')$$,
  'PT409', 'there can only be one pending revision');

select pg_temp.rpc_is($$select api.list_studio_novels(pg_temp.id('author'), 'approved', null, null, 20)
  #>> '{0,chapterCounts,draft}'$$, '1', 'counts only undeleted chapters');
select pg_temp.rpc_is($$select api.list_studio_novels(pg_temp.id('author'), 'approved', null, null, 20)
  #>> '{0,coverPreviewPath}'$$, pg_temp.id('studio-public') || '/fedcba9876543210.webp', 'studio sees the queued cover');
select pg_temp.rpc_is($$select api.get_studio_novel(pg_temp.id('author'), pg_temp.id('studio-public'))->>'title'$$,
  'Published title', 'owner sees the applied title while the revision is pending');
select pg_temp.rpc_is($$select api.get_studio_novel(pg_temp.id('admin'), pg_temp.id('studio-public'))->>'sourceLang'$$,
  'en', 'admin sees the applied source language');
select pg_temp.rpc_is($$select api.get_studio_novel(pg_temp.id('author'), pg_temp.id('studio-public'))->>'coverPreviewPath'$$,
  pg_temp.id('studio-public') || '/fedcba9876543210.webp', 'detail includes the queued cover preview');
select pg_temp.rpc_throws($$select api.get_studio_novel(pg_temp.id('reader'), pg_temp.id('studio-public'))$$,
  'PT404', 'detail hides the novel from readers even when it is approved');
select pg_temp.rpc_throws($$select api.get_studio_novel(pg_temp.id('studio_other'), pg_temp.id('studio-public'))$$,
  'PT404', 'detail hides the novel from other authors');
select pg_temp.rpc_throws($$select api.get_studio_novel(pg_temp.id('admin'), pg_temp.id('studio-missing'))$$,
  'PT404', 'detail reports a missing novel even for an admin');
select pg_temp.rpc_throws($$select api.get_studio_novel(pg_temp.id('studio_banned'), pg_temp.id('studio-public'))$$,
  'PT403', 'detail rejects banned accounts');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_studio_novels(pg_temp.id('admin'), null, null, null, 20))$$,
  '0', 'admin studio never lists other authors’ novels');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_studio_novels(pg_temp.id('author'), null, null, null, 20))$$,
  '2', 'studio lists only novels owned by the actor');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_studio_novels(pg_temp.id('author'), null,
  (select created_at from public.novels where id = pg_temp.id('studio-public')),
  pg_temp.id('studio-public'), 20))$$, (select count(*)::text from public.novels n
    where n.uploader_id = pg_temp.id('author') and (n.created_at, n.id) <
      (select created_at, id from public.novels where id = pg_temp.id('studio-public'))),
  'cursor breaks equal-timestamp ties by UUID');

insert into public.novel_daily_stats (novel_id, day, views) values (pg_temp.id('studio-public'), '2026-12-15', 7);
select pg_temp.rpc_is($$select api.get_studio_novel_stats(pg_temp.id('author'), pg_temp.id('studio-public'),
  '2026-12-15', '2026-12-16') -> 'days' -> 1 ->> 'views'$$, '0', 'stats fill missing days with zero');
select pg_temp.rpc_is($$select api.get_studio_novel_stats(pg_temp.id('author'), pg_temp.id('studio-public'),
  '2026-12-15', '2026-12-16') ->> 'total'$$, '7', 'stats sum only the requested range');
select pg_temp.rpc_throws($$select api.get_studio_novel_stats(pg_temp.id('admin'), pg_temp.id('studio-public'),
  '2026-12-15', '2026-12-16')$$, 'PT404', 'stats are private to the author');

select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, false, %L, %L, true)',
  pg_temp.id('moderator'), q.id, 'Review reason', encode(q.content_hash, 'hex')), 'moderator rejects novel revision')
from public.moderation_queue q where q.target_id = pg_temp.id('studio-public') and q.source = 'revision';
select pg_temp.rpc_is($$select api.list_studio_novels(pg_temp.id('author'), 'approved', null, null, 20)
  #>> '{0,lastDecision,canAppeal}'$$, 'true', 'a rejected decision can be appealed once');
select pg_temp.rpc_lives(format('select api.appeal(%L, %L, %L)', pg_temp.id('author'), q.id, 'Please reconsider'),
  'owner appeals the rejected revision')
from public.moderation_queue q where q.target_id = pg_temp.id('studio-public') and q.source = 'revision';
select pg_temp.rpc_is($$select api.list_studio_novels(pg_temp.id('author'), 'approved', null, null, 20)
  #>> '{0,lastDecision,canAppeal}'$$, 'false', 'studio removes the appeal action after use');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, true, null, %L, true)',
  pg_temp.id('admin'), q.id, encode(q.content_hash, 'hex')), 'another reviewer approves the appeal')
from public.moderation_queue q where q.target_id = pg_temp.id('studio-public') and q.source = 'appeal';
select ok((select title = 'Revised title' and source_lang = 'vi' and origin_lang = 'zh'
  from public.novels where id = pg_temp.id('studio-public')), 'approval applies the revised languages');
select pg_temp.rpc_lives($$select api.update_novel(pg_temp.id('author'), pg_temp.id('studio-public'),
  '{"title":"Withdraw this"}')$$, 'author starts another revision');
select pg_temp.rpc_is($$select api.withdraw_studio_submission(pg_temp.id('author'), 'novel', pg_temp.id('studio-public'))$$,
  'revision', 'withdrawal identifies a revision');
select ok(exists (select 1 from public.novel_revisions where novel_id = pg_temp.id('studio-public')
  and title = 'Withdraw this' and status = 'withdrawn'), 'withdrawal leaves the revision history');
select pg_temp.rpc_lives($$select api.submit_chapters(pg_temp.id('author'), array[pg_temp.id('studio-chapter')])$$,
  'chapter enters moderation');
select pg_temp.rpc_is($$select api.withdraw_studio_submission(pg_temp.id('author'), 'chapter', pg_temp.id('studio-chapter'))$$,
  'submission', 'owner withdraws a chapter');
select pg_temp.rpc_throws($$select api.withdraw_studio_submission(pg_temp.id('author'), 'chapter', pg_temp.id('studio-chapter'))$$,
  'PT409', 'already withdrawn chapter has no active submission');

select pg_temp.rpc_lives($$select api.create_novel(pg_temp.id('studio_create'),
  jsonb_build_object('title', 'Limited daily novel', 'source_lang', 'vi', 'rights_confirmed', true,
    'genre_slugs', jsonb_build_array('p501-active')))$$, format('creation %s of 5 succeeds', i))
from generate_series(1, 5) i;
select pg_temp.rpc_throws($$select api.create_novel(pg_temp.id('studio_create'),
  '{"title":"Sixth novel","source_lang":"vi","rights_confirmed":true,"genre_slugs":["p501-active"]}')$$,
  'PT429', 'sixth creation exceeds the daily limit');
select is((select window_start from private.rate_limit where key = 'novel_create:' || pg_temp.id('studio_create')),
  private.vn_today()::timestamp at time zone 'Asia/Ho_Chi_Minh', 'creation limit resets at midnight in Vietnam');
select is((select count(distinct slug)::int from public.novels
  where uploader_id = pg_temp.id('studio_create') and title = 'Limited daily novel'),
  5, 'same-title creates have unique slugs and the seed does not count against quota');

select pg_temp.rpc_lives($$select api.submit_novel(pg_temp.id('author'), pg_temp.id('studio-draft'))$$,
  'author resubmits after withdrawal');
select pg_temp.rpc_lives($$select api.withdraw_submission(pg_temp.id('author'), 'novel', pg_temp.id('studio-draft'))$$,
  'original withdrawal RPC still works');
do $$
begin
  for i in 1..2 loop
    perform api.submit_novel(pg_temp.id('author'), pg_temp.id('studio-draft'));
    perform api.withdraw_submission(pg_temp.id('author'), 'novel', pg_temp.id('studio-draft'));
  end loop;
end $$;
select pg_temp.rpc_throws($$select api.submit_novel(pg_temp.id('author'), pg_temp.id('studio-draft'))$$,
  'PT429', 'chapter and novel submissions share the five-per-hour limit');
select pg_temp.rpc_lives($$select api.set_novel_hidden(pg_temp.id('author'), pg_temp.id('studio-public'), true)$$,
  'owner can hide a published novel');
select pg_temp.rpc_lives($$select api.delete_novel(pg_temp.id('author'), pg_temp.id('studio-public'))$$,
  'owner can delete a published novel');
select ok((select author_hidden and deleted_at is not null from public.novels where id = pg_temp.id('studio-public')),
  'the row survives soft deletion');
select pg_temp.rpc_throws($$select api.get_studio_novel(pg_temp.id('author'), pg_temp.id('studio-public'))$$,
  'PT404', 'detail hides a soft-deleted novel from its owner');

select ok(not has_function_privilege(r.name, f.signature, 'execute'), r.name || ' cannot execute ' || f.signature)
from (values ('anon'), ('authenticated')) r(name)
cross join (values ('api.resolve_studio_novel(uuid, uuid, text)'),
  ('api.withdraw_studio_submission(uuid, public.target_type, uuid)'),
  ('api.list_studio_novels(uuid, public.moderation_status, timestamptz, uuid, integer)'),
  ('api.get_studio_novel(uuid, uuid)'),
  ('api.get_studio_novel_stats(uuid, uuid, date, date)')) f(signature);
select ok(not exists (select 1 from storage.buckets where id = 'covers-draft' and public), 'draft covers remain private');
select ok(not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and cmd in ('ALL', 'INSERT', 'UPDATE', 'DELETE') and roles && array['anon', 'authenticated', 'public']::name[]
  and concat_ws(' ', qual, with_check) like '%covers-draft%'), 'no public storage policy writes covers-draft');

select * from finish();
rollback;
