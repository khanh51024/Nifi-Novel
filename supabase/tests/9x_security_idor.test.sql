begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('other_author', 'author');
  perform pg_temp.make_novel('idor-public', 'author', 'Public story');
  perform pg_temp.make_novel('idor-draft', 'author', 'Private draft', 'draft');
  perform pg_temp.make_chapter('idor-public-chapter', 'idor-public', 1);
  perform pg_temp.make_chapter('idor-draft-chapter', 'idor-draft', 1, 'draft');
end $$;

insert into public.comments (id, novel_id, user_id, body, moderation_status) values
  (pg_temp.id('idor-comment'), pg_temp.id('idor-public'), pg_temp.id('reader'), 'Private pending comment', 'pending');
insert into public.novel_ratings (user_id, novel_id, score, review, moderation_status) values
  (pg_temp.id('reader'), pg_temp.id('idor-public'), 4, 'Private pending review', 'pending');
insert into public.favorites (user_id, novel_id) values (pg_temp.id('reader'), pg_temp.id('idor-public'));
update public.profiles set public_favorites = false where id = pg_temp.id('reader');
insert into public.bookmarks (id, user_id, novel_id, chapter_id, paragraph_index, excerpt, note) values
  (pg_temp.id('idor-bookmark'), pg_temp.id('reader'), pg_temp.id('idor-public'), pg_temp.id('idor-public-chapter'), 0,
   'A paragraph', 'Private bookmark');
insert into public.reading_progress (user_id, novel_id, chapter_id, paragraph_index, client_ts) values
  (pg_temp.id('reader'), pg_temp.id('idor-public'), pg_temp.id('idor-public-chapter'), 2, now() - interval '1 hour');
insert into public.notifications (user_id, type, data) values
  (pg_temp.id('reader'), 'warning', '{"reason":"Private notification"}');
insert into public.author_requests (id, user_id, message) values
  (pg_temp.id('idor-author-request'), pg_temp.id('reader'), 'Private author request');
insert into public.moderation_queue (id, target_type, target_id, source, status, appeal_message) values
  (pg_temp.id('idor-rejection'), 'novel', pg_temp.id('idor-draft'), 'submit', 'rejected', null),
  (pg_temp.id('idor-appeal'), 'novel', pg_temp.id('idor-draft'), 'appeal', 'pending', 'Private appeal');
insert into public.glossaries (scope, novel_id, source_lang) values
  ('novel', pg_temp.id('idor-public'), 'en')
on conflict (novel_id) where scope = 'novel' do nothing;
insert into public.glossary_terms (id, glossary_id, source_term, target_term, proposed_by)
select pg_temp.id('idor-term'), id, 'Word', 'Từ', pg_temp.id('reader')
from public.glossaries where novel_id = pg_temp.id('idor-public');
insert into public.chapter_translations (id, chapter_id, source_hash, status, paragraphs, total_paragraphs, is_canonical)
select pg_temp.id('idor-translation'), id, content_hash, 'done', '{"0":"Bản dịch."}', 1, true
from public.chapters where id = pg_temp.id('idor-public-chapter');
insert into public.translation_feedback (id, translation_id, user_id, paragraph_index, message) values
  (pg_temp.id('idor-feedback'), pg_temp.id('idor-translation'), pg_temp.id('reader'), 0, 'Private feedback');

-- Private Data API rows must exist for the owner and be filtered for another member.
-- Resolve fixture IDs before query_as switches to the browser role.
select is(pg_temp.query_as('authenticated', owner_name, 'aal1', statement), '1', label || ' is readable by its owner')
from (values
  ('favorite', 'reader', format('select count(*) from public.favorites where user_id = %L', pg_temp.id('reader'))),
  ('bookmark', 'reader', format('select count(*) from public.bookmarks where id = %L', pg_temp.id('idor-bookmark'))),
  ('history', 'reader', format('select count(*) from public.reading_progress where user_id = %L', pg_temp.id('reader'))),
  ('notification', 'reader', format('select count(*) from public.notifications where user_id = %L', pg_temp.id('reader'))),
  ('author request', 'reader', format('select count(*) from public.author_requests where id = %L', pg_temp.id('idor-author-request'))),
  ('draft chapter', 'author', format('select count(*) from public.chapters where id = %L', pg_temp.id('idor-draft-chapter')))
) as cases(label, owner_name, statement);
select is(pg_temp.query_as('authenticated', 'other_author', 'aal1', statement), '0', label || ' is hidden from another member')
from (values
  ('favorite', format('select count(*) from public.favorites where user_id = %L', pg_temp.id('reader'))),
  ('bookmark', format('select count(*) from public.bookmarks where id = %L', pg_temp.id('idor-bookmark'))),
  ('history', format('select count(*) from public.reading_progress where user_id = %L', pg_temp.id('reader'))),
  ('notification', format('select count(*) from public.notifications where user_id = %L', pg_temp.id('reader'))),
  ('author request', format('select count(*) from public.author_requests where id = %L', pg_temp.id('idor-author-request'))),
  ('draft chapter', format('select count(*) from public.chapters where id = %L', pg_temp.id('idor-draft-chapter')))
) as cases(label, statement);

select pg_temp.rpc_throws(statement, sqlstate, label)
from (values
  ('edit_comment rejects a non-owner', 'PT404', $$select api.edit_comment(pg_temp.id('other_author'), pg_temp.id('idor-comment'), 'Changed')$$),
  ('delete_comment rejects a non-owner', 'PT403', $$select api.delete_comment(pg_temp.id('other_author'), pg_temp.id('idor-comment'))$$),
  ('set_reaction cannot access a pending comment', 'PT404', $$select api.set_reaction(pg_temp.id('other_author'), pg_temp.id('idor-comment'), 'like', true)$$),
  ('update_bookmark_note hides another member bookmark', 'PT404', $$select api.update_bookmark_note(pg_temp.id('other_author'), pg_temp.id('idor-bookmark'), 'Changed')$$),
  ('delete_bookmark hides another member bookmark', 'PT404', $$select api.delete_bookmark(pg_temp.id('other_author'), pg_temp.id('idor-bookmark'), true)$$),
  ('save_progress cannot access a private chapter', 'PT404', $$select api.save_progress(pg_temp.id('other_author'), pg_temp.id('idor-draft'), pg_temp.id('idor-draft-chapter'), 4, 0.5, now())$$),
  ('add_bookmark cannot access a private chapter', 'PT404', $$select api.add_bookmark(pg_temp.id('other_author'), pg_temp.id('idor-draft-chapter'), 0, 'A paragraph', null)$$),
  ('resolve_studio_novel rejects another author before a cover upload', 'PT403', $$select api.resolve_studio_novel(pg_temp.id('other_author'), null, 'p103-idor-draft')$$),
  ('update_novel rejects another author changing a cover', 'PT403', $$select api.update_novel(pg_temp.id('other_author'), pg_temp.id('idor-draft'), jsonb_build_object('cover_path', pg_temp.id('idor-draft') || '/0123456789abcdef.webp'))$$),
  ('get_studio_novel hides the draft and cover details', 'PT404', $$select api.get_studio_novel(pg_temp.id('other_author'), pg_temp.id('idor-draft'))$$),
  ('get_studio_novel_stats hides another author stats', 'PT404', $$select api.get_studio_novel_stats(pg_temp.id('other_author'), pg_temp.id('idor-draft'), current_date, current_date)$$),
  ('list_studio_chapters denies another author', 'PT403', $$select api.list_studio_chapters(pg_temp.id('other_author'), pg_temp.id('idor-draft'), null, null, 20)$$),
  ('get_studio_chapter hides another author draft', 'PT404', $$select api.get_studio_chapter(pg_temp.id('other_author'), pg_temp.id('idor-draft-chapter'), false)$$),
  ('delete_studio_chapter rejects another author', 'PT403', $$select api.delete_studio_chapter(pg_temp.id('other_author'), pg_temp.id('idor-draft-chapter'))$$),
  ('submit_chapters rejects another author', 'PT403', $$select api.submit_chapters(pg_temp.id('other_author'), pg_temp.id('idor-draft'), array[pg_temp.id('idor-draft-chapter')])$$),
  ('limit_studio_chapter_import rejects another author', 'PT403', $$select api.limit_studio_chapter_import(pg_temp.id('other_author'), pg_temp.id('idor-draft'))$$),
  ('withdraw_studio_submission rejects another author', 'PT403', $$select api.withdraw_studio_submission(pg_temp.id('other_author'), 'novel', pg_temp.id('idor-draft'))$$),
  ('appeal rejects another author', 'PT403', $$select api.appeal(pg_temp.id('other_author'), pg_temp.id('idor-rejection'), 'Changed')$$),
  ('decide_author_request rejects a moderator even with aal2', 'PT403', $$select api.decide_author_request(pg_temp.id('moderator'), pg_temp.id('idor-author-request'), true, null, true)$$),
  ('submit_author_request rejects an already authorized author', 'PT409', $$select api.submit_author_request(pg_temp.id('other_author'), 'Another author request')$$),
  ('delete_term rejects another member deleting the proposal', 'PT403', $$select api.delete_term(pg_temp.id('other_author'), pg_temp.id('idor-term'), false)$$),
  ('decide_term rejects another member deciding the proposal', 'PT403', $$select api.decide_term(pg_temp.id('other_author'), pg_temp.id('idor-term'), true, null, false)$$),
  ('legacy delete_term cannot infer staff aal2', 'PT403', $$select api.delete_term(pg_temp.id('moderator'), pg_temp.id('idor-term'))$$),
  ('legacy decide_term cannot infer staff aal2', 'PT403', $$select api.decide_term(pg_temp.id('moderator'), pg_temp.id('idor-term'), true)$$),
  ('legacy resolve_translation_feedback cannot infer staff aal2', 'PT403', $$select api.resolve_translation_feedback(pg_temp.id('moderator'), pg_temp.id('idor-feedback'), 'resolved')$$),
  ('legacy edit_translation_paragraph cannot infer staff aal2', 'PT403', $$select api.edit_translation_paragraph(pg_temp.id('moderator'), pg_temp.id('idor-translation'), 0, 'Bản khác.')$$),
  ('delete_comment rejects staff override at aal1', 'PT403', $$select api.delete_comment(pg_temp.id('moderator'), pg_temp.id('idor-comment'), false)$$),
  ('legacy delete_comment cannot infer staff aal2', 'PT403', $$select api.delete_comment(pg_temp.id('moderator'), pg_temp.id('idor-comment'))$$),
  ('delete_comment rejects a non-staff override even with aal2', 'PT403', $$select api.delete_comment(pg_temp.id('other_author'), pg_temp.id('idor-comment'), true)$$),
  ('set_comment_visibility rejects an aal1 moderator', 'PT403', $$select api.set_comment_visibility(pg_temp.id('moderator'), pg_temp.id('idor-comment'), false, 'Fixture', false)$$)
) as cases(label, sqlstate, statement);

select pg_temp.rpc_is(statement, expected, label)
from (values
  ('list_comments hides a pending comment from another reader', '[]', $$select api.list_comments(pg_temp.id('other_author'), pg_temp.id('idor-public'), null, null, 'newest', null, null, null, 20)::text$$),
  ('list_novel_ratings omits the other member pending review', '[]', $$select (api.list_novel_ratings(pg_temp.id('other_author'), 'p103-idor-public', null, null, 20)->'items')::text$$),
  ('get_my_author_request cannot return another member request', 'true', $$select (api.get_my_author_request(pg_temp.id('other_author')) is null)::text$$),
  ('list_studio_novels excludes another author draft', '[]', $$select api.list_studio_novels(pg_temp.id('other_author'), 'draft', null, null, 20)::text$$),
  ('list_notifications excludes another member warning', '[]', $$select api.list_notifications(pg_temp.id('other_author'), 'warning', false, null, null, 20)::text$$),
  ('count_unread_notifications excludes another member warning', '0', $$select api.count_unread_notifications(pg_temp.id('other_author'))::text$$),
  ('mark_notifications_read_checked ignores another member notification ID', '0', $$select api.mark_notifications_read_checked(pg_temp.id('other_author'), array(select id from public.notifications where user_id = pg_temp.id('reader')))::text$$)
) as cases(label, expected, statement);

select pg_temp.rpc_lives($$select api.save_novel_rating(pg_temp.id('other_author'), pg_temp.id('idor-public'), null, 3, null)$$,
  'saving a rating on the same novel succeeds on the caller row');
select pg_temp.rpc_lives($$select api.remove_novel_rating(pg_temp.id('other_author'), pg_temp.id('idor-public'), null)$$,
  'removing a rating on the same novel succeeds on the caller row');
select pg_temp.rpc_lives($$select api.set_favorite(pg_temp.id('other_author'), pg_temp.id('idor-public'), false)$$,
  'unfavoriting the same novel succeeds on the caller row');
select pg_temp.rpc_is($$select api.sync_history(pg_temp.id('other_author'), jsonb_build_array(jsonb_build_object(
    'novelId', pg_temp.id('idor-public'), 'chapterId', pg_temp.id('idor-public-chapter'), 'paragraphIndex', 4,
    'percent', 0.5, 'clientTs', now(), 'userId', pg_temp.id('reader'))))::text$$,
  '1', 'sync can only write the caller history even with a foreign userId field');
select pg_temp.rpc_lives($$select api.delete_progress(pg_temp.id('other_author'), pg_temp.id('idor-public'))$$,
  'deleting history for the same novel succeeds on the caller row');

select pg_temp.rpc_is(format($$select api.list_novel_terms(pg_temp.id('other_author'), %L, null, null, null, 20, false)::text$$, id),
  '[]', 'list_novel_terms hides the foreign proposal')
from public.glossaries where novel_id = pg_temp.id('idor-public');
select pg_temp.rpc_lives(format($$select api.propose_term(pg_temp.id('moderator'), %L, 'New word', 'Từ mới', 'other', null, null)$$, id),
  'legacy propose_term lets a moderator submit as a reader')
from public.glossaries where novel_id = pg_temp.id('idor-public');
select is((select status::text from public.glossary_terms where proposed_by = pg_temp.id('moderator') and source_term = 'New word'),
  'proposed', 'legacy propose_term cannot auto-approve as staff without verified aal2');

select is((select score::int from public.novel_ratings where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public')),
  4, 'foreign rating retains its score');
select ok(exists(select from public.favorites where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public')),
  'foreign favorite survives unfavorite');
select is((select paragraph_index from public.reading_progress where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public')),
  2, 'foreign progress survives sync and deletion');
select ok((select read_at is null from public.notifications where user_id = pg_temp.id('reader')),
  'foreign notification remains unread');
select is(pg_temp.query_as('authenticated', 'moderator', 'aal1',
  format('select count(*) from public.moderation_queue where id = %L', pg_temp.id('idor-appeal'))),
  '0', 'aal1 staff cannot read an appeal');
select is(pg_temp.query_as('authenticated', 'moderator', 'aal2',
  format('select count(*) from public.moderation_queue where id = %L', pg_temp.id('idor-appeal'))),
  '1', 'aal2 staff can read an appeal');
select pg_temp.rpc_lives($$select api.delete_comment(pg_temp.id('moderator'), pg_temp.id('idor-comment'), true)$$,
  'aal2 staff retains the comment deletion permission');
select ok(not exists(select from public.comments where id = pg_temp.id('idor-comment')), 'authorized deletion removes the comment');

update public.novel_ratings set moderation_status = 'approved'
where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public');
select pg_temp.rpc_is(format($$select api.record_auto_moderation_target('rating', %L, 'error', %L)$$,
  r.id, jsonb_build_object('bodyHash', repeat('0', 64), 'updatedAt', r.updated_at)), 'skipped',
  'a stale moderation error cannot hide someone’s newer review')
from public.novel_ratings r where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public');
select pg_temp.rpc_is(format($$select api.record_auto_moderation_target('rating', %L, 'error', %L)$$,
  r.id, jsonb_build_object('bodyHash', encode(private.content_hash(r.review), 'hex'), 'updatedAt', r.updated_at)), 'manual',
  'a failed verdict for the current review goes to manual moderation')
from public.novel_ratings r where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public');
select is((select moderation_status::text from public.novel_ratings
  where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('idor-public')), 'pending',
  'the failed review is withheld from the public rating list');

-- Profile writes are available as a service-role RPC and the avatar field is a storage path.
select pg_temp.rpc_lives($$select api.update_profile(pg_temp.id('reader'), '<script>/* fixture */</script>',
  '<img src=fixture onerror=''/* fixture */''> javascript:void(0)', null, null)$$, 'profile update accepts literal markup');
select is((select display_name from public.profiles where id = pg_temp.id('reader')),
  '<script>/* fixture */</script>', 'profile display name keeps markup as text');
select is((select bio from public.profiles where id = pg_temp.id('reader')),
  '<img src=fixture onerror=''/* fixture */''> javascript:void(0)', 'profile bio keeps markup as text');
select pg_temp.rpc_throws(format('select api.update_profile(%L, %L, null, %L, null)', pg_temp.id('reader'), 'Reader', path),
  'PT400', label)
from (values ('javascript:void(0)', 'avatar path rejects javascript:'), ('data:text/plain,fixture', 'avatar path rejects data:'),
  (pg_temp.id('other_author') || '/0123456789abcdef.webp', 'avatar path rejects another member namespace')) as cases(path, label);

select * from finish();
rollback;
