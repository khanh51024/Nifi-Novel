begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('chapter_other', 'author');
  perform pg_temp.make_user('chapter_quota', 'author');
  perform pg_temp.make_novel('chapter-studio', 'author', 'Studio', 'approved', 'vi');
  perform pg_temp.make_novel('chapter-draft', 'author', 'Draft novel', 'draft', 'vi');
  perform pg_temp.make_novel('chapter-copy', 'chapter_other', 'Copy source', 'approved', 'vi');
  perform pg_temp.make_novel('chapter-quota', 'chapter_quota', 'Quota novel', 'approved', 'vi');
  perform pg_temp.make_chapter('chapter-public', 'chapter-studio', 1, 'approved', 'Published original');
  perform pg_temp.make_chapter('chapter-work', 'chapter-studio', 2, 'draft', 'Draft chapter');
  perform pg_temp.make_chapter('chapter-near', 'chapter-studio', 3, 'draft', 'Sample near content');
  perform pg_temp.make_chapter('chapter-guest', 'chapter-copy', 1, 'approved', 'Seeded duplicate passage');
  perform pg_temp.make_chapter('chapter-fuzzy', 'chapter-copy', 2, 'approved', 'Similar, not exact');
  perform pg_temp.make_chapter('chapter-unsent', 'chapter-draft', 1, 'draft', 'Unsubmitted novel');
end $$;

select pg_temp.rpc_throws($$select api.create_chapters(pg_temp.id('chapter_other'), pg_temp.id('chapter-studio'),
  '[{"number":9,"content":"Other user"}]')$$, 'PT403', 'non-owner cannot create chapters');
select pg_temp.rpc_throws($$select api.update_chapter(pg_temp.id('chapter_other'), pg_temp.id('chapter-work'),
  '{"title":"Other user"}')$$, 'PT403', 'non-owner cannot change chapter metadata');
insert into private.banned_terms (term, match_type, severity) values ('p502-block', 'substring', 'block');
select pg_temp.rpc_throws($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('chapter-public'),
  '{"title":"p502-block"}')$$, 'PT422', 'immediate title edits still run the banned-term filter');
select pg_temp.rpc_throws($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('chapter-public'),
  '{"label":"p502-block"}')$$, 'PT422', 'immediate label edits still run the banned-term filter');
select pg_temp.rpc_throws($$select api.reorder_chapters(pg_temp.id('chapter_other'), pg_temp.id('chapter-studio'),
  array[pg_temp.id('chapter-work')])$$, 'PT403', 'non-owner cannot reorder chapters');

select pg_temp.rpc_lives($$select api.create_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  jsonb_build_array(
    jsonb_build_object('title', null, 'content', 'Seeded duplicate passage', 'simhash', '0',
      'content_hash', encode(sha256(convert_to('Seeded duplicate passage', 'UTF8')), 'hex')),
    jsonb_build_object('number', 4, 'title', '', 'content', 'Another passage')))$$,
  'a batch accepts omitted numbers and empty titles');
select is((select string_agg(title, ',' order by number) from public.chapters
  where novel_id = pg_temp.id('chapter-studio') and number >= 4), 'Chương 4,Chương 5',
  'defaults use the numbers assigned in the transaction');
select pg_temp.rpc_is($$select api.list_studio_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  'draft', 4, 1) #>> '{0,duplicateWarning,kind}'$$, 'exact', 'a legacy chapter is found by exact hash');

select pg_temp.rpc_lives($$select api.set_chapter_fingerprint(pg_temp.id('chapter_other'), id, content_hash, 3)
  from public.chapters where id = pg_temp.id('chapter-fuzzy')$$, 'register a two-bit candidate');
select pg_temp.rpc_lives($$select api.set_chapter_fingerprint(pg_temp.id('author'), id, content_hash, 0)
  from public.chapters where id = pg_temp.id('chapter-near')$$, 'register the chapter fingerprint');
select pg_temp.rpc_is($$select api.get_studio_chapter(pg_temp.id('author'), pg_temp.id('chapter-near'), false)
  #>> '{duplicateWarning,distance}'$$, '2', 'near match exposes the distance without the candidate ID');
select pg_temp.rpc_throws($$select api.get_studio_chapter(pg_temp.id('reader'), pg_temp.id('chapter-work'), false)$$,
  'PT404', 'reader cannot preview a studio chapter');
select pg_temp.rpc_throws($$select api.get_studio_chapter(pg_temp.id('moderator'), pg_temp.id('chapter-work'), false)$$,
  'PT404', 'moderator preview requires a verified second factor');
select pg_temp.rpc_is($$select api.get_studio_chapter(pg_temp.id('moderator'), pg_temp.id('chapter-work'), true)
  ->>'content'$$, 'Draft chapter', 'moderator can preview with a verified second factor');

select pg_temp.rpc_throws($$select api.reorder_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  array[pg_temp.id('chapter-work')])$$, 'PT400', 'reorder must include all live chapters');
select pg_temp.rpc_throws($$select api.reorder_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  (select array_agg(id) from public.chapters where novel_id = pg_temp.id('chapter-studio')) || pg_temp.id('chapter-guest'))$$,
  'PT400', 'reorder rejects excess and foreign chapter IDs');
select pg_temp.rpc_throws($$select api.reorder_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  array_fill(pg_temp.id('chapter-work'), array[5]))$$, 'PT400', 'reorder rejects duplicates even at the correct length');
select pg_temp.rpc_lives($$select api.reorder_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  (select array_agg(id order by number desc) from public.chapters where novel_id = pg_temp.id('chapter-studio')))$$,
  'owner can reverse the full order');
select is((select number from public.chapters where id = pg_temp.id('chapter-public')), 5, 'reorder updates the chapter number');

select pg_temp.rpc_throws($$select api.submit_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  array[pg_temp.id('chapter-unsent')])$$, 'PT400', 'cannot submit chapters from a different novel');
select pg_temp.rpc_throws($$select api.submit_chapters(pg_temp.id('author'), pg_temp.id('chapter-draft'),
  array[pg_temp.id('chapter-unsent')])$$, 'PT409', 'the parent novel needs a submission or approval');
select pg_temp.rpc_is($$select api.submit_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  array[pg_temp.id('chapter-work'), pg_temp.id('chapter-near')])$$, '2', 'two chapters are submitted in one turn');
select ok((select priority >= 6 and jsonb_array_length(auto_result->'duplicate') = 1
  from public.moderation_queue where target_id = pg_temp.id('chapter-near') and status = 'pending'),
  'near duplicate enters the high-priority queue');
select pg_temp.rpc_throws($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('chapter-work'),
  '{"title":"Pending"}')$$, 'PT409', 'pending chapter cannot be edited');
select pg_temp.rpc_is($$select api.withdraw_studio_submission(pg_temp.id('author'), 'chapter', pg_temp.id('chapter-work'))$$,
  'submission', 'withdraw the pending chapter before editing');
select pg_temp.rpc_is($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('chapter-work'),
  '{"title":"Draft edited","label":null,"volume":null}')->>'applied'$$, 'direct', 'withdrawn draft updates directly');

select pg_temp.rpc_is($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('chapter-public'),
  '{"title":"Metadata only","content":"Published original"}')->>'applied'$$, 'direct',
  'resending unchanged text with metadata does not create a revision');
select pg_temp.rpc_is($$select api.update_chapter(pg_temp.id('author'), pg_temp.id('chapter-public'),
  jsonb_build_object('title', 'Public metadata', 'label', 'Opening', 'volume', 2, 'content', 'Seeded duplicate passage',
    'content_hash', encode(sha256(convert_to('Seeded duplicate passage', 'UTF8')), 'hex'), 'simhash', '42'))->>'applied'$$,
  'revision', 'editing published text creates a revision');
select ok((select title = 'Public metadata' and label = 'Opening' and volume = 2 and content = 'Published original'
  from public.chapters where id = pg_temp.id('chapter-public')), 'metadata applies while public text stays intact');
select pg_temp.rpc_is($$select api.get_studio_chapter(pg_temp.id('author'), pg_temp.id('chapter-public'), false)
  ->>'pendingRevisionContent'$$, 'Seeded duplicate passage', 'detail includes the proposed text');
select ok((select priority >= 6 from public.moderation_queue
  where target_id = pg_temp.id('chapter-public') and revision_id is not null and status = 'pending'),
  'duplicate revision is queued for staff');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, true, null, %L, true)',
  pg_temp.id('moderator'), q.id, encode(q.content_hash, 'hex')), 'moderator approves the public revision')
from public.moderation_queue q where target_id = pg_temp.id('chapter-public') and revision_id is not null and status = 'pending';
select is((select simhash from private.chapter_fingerprints where chapter_id = pg_temp.id('chapter-public')),
  42::bigint, 'approval promotes the revision fingerprint to the published chapter');
select pg_temp.rpc_lives($$select api.delete_studio_chapter(pg_temp.id('author'), pg_temp.id('chapter-work'))$$,
  'owner soft-deletes a chapter');
select pg_temp.rpc_throws($$select api.get_studio_chapter(pg_temp.id('author'), pg_temp.id('chapter-work'), false)$$,
  'PT404', 'soft-deleted chapter disappears from the studio');

insert into private.rate_limit (key, window_start, hits)
values ('chapter_drafts:' || pg_temp.id('chapter_quota'), date_trunc('day', now(), 'Asia/Ho_Chi_Minh'), 1999);
select pg_temp.rpc_throws($$select api.create_chapters(pg_temp.id('chapter_quota'), pg_temp.id('chapter-quota'),
  '[{"content":"First"},{"content":"Second"}]')$$, 'PT429', 'daily quota counts chapters, not requests');
select pg_temp.rpc_lives($$select api.create_chapters(pg_temp.id('chapter_quota'), pg_temp.id('chapter-quota'),
  '[{"content":"Last allowed chapter"}]')$$, 'a rejected batch leaves the remaining quota available');
select pg_temp.rpc_throws($$select api.create_chapters(pg_temp.id('chapter_quota'), pg_temp.id('chapter-quota'),
  '[{"content":"Over quota"}]')$$, 'PT429', 'chapter 2001 is rejected');

select pg_temp.rpc_lives($$select api.submit_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  array[pg_temp.id('chapter-near')])$$, format('submit turn %s is allowed within quota', i))
from generate_series(2, 5) i;
select pg_temp.rpc_throws($$select api.submit_chapters(pg_temp.id('author'), pg_temp.id('chapter-studio'),
  array[pg_temp.id('chapter-near')])$$, 'PT429', 'sixth submission in one hour is rejected');

update public.novels set moderation_status = 'pending' where id = pg_temp.id('chapter-draft');
do $$ begin
  perform private.enqueue('novel', pg_temp.id('chapter-draft'), 'submit');
end $$;
delete from private.rate_limit where key = 'submit:' || pg_temp.id('author');
select pg_temp.rpc_is($$select api.submit_chapters(pg_temp.id('author'), pg_temp.id('chapter-draft'),
  array[pg_temp.id('chapter-unsent')])$$, '1', 'the first chapter can join a pending novel submission');

select pg_temp.rpc_lives($$select api.limit_studio_chapter_import(pg_temp.id('author'), pg_temp.id('chapter-studio'))$$,
  format('import %s is allowed within quota', i)) from generate_series(1, 20) i;
select pg_temp.rpc_throws($$select api.limit_studio_chapter_import(pg_temp.id('author'), pg_temp.id('chapter-studio'))$$,
  'PT429', 'twenty-first import in one hour is rejected');

select ok(not has_function_privilege(r, f, 'EXECUTE'), r || ' cannot execute ' || f)
from unnest(array['anon', 'authenticated']) r
cross join unnest(array[
  'api.get_studio_chapter(uuid,uuid,boolean)',
  'api.list_studio_chapters(uuid,uuid,public.moderation_status,integer,integer)',
  'api.update_chapter(uuid,uuid,jsonb)',
  'api.set_chapter_fingerprint(uuid,uuid,bytea,bigint,integer,uuid)',
  'api.submit_chapters(uuid,uuid,uuid[])',
  'api.delete_studio_chapter(uuid,uuid)',
  'api.limit_studio_chapter_import(uuid,uuid)'
]) f;

select * from finish();
rollback;
