-- P5-04: Background snapshot checks, batch bounds, cover staging and F20 privacy.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
declare i int;
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('draft', 'author', 'Submission Fixture', 'pending');
  perform pg_temp.make_novel('trust', 'reader', 'Trusted Submission', 'pending');
  for i in 1..12 loop
    perform pg_temp.make_chapter('batch-' || i, 'draft', i, 'draft');
  end loop;
  update public.novels set cover_path = id::text || '/0123456789abcdef.webp'
    where id = pg_temp.id('draft');
  update public.profiles set trust_level = 2 where id = pg_temp.id('reader');
  perform private.enqueue('novel', pg_temp.id('draft'), 'submit');
  perform private.enqueue('novel', pg_temp.id('trust'), 'submit');
  perform api.submit_chapters(pg_temp.id('author'), pg_temp.id('draft'),
    array(select pg_temp.id('batch-' || number) from generate_series(1, 12) s(number)));
end $$;

create temporary table p5_queue as
select q.id, q.target_type, q.target_id, encode(q.content_hash, 'hex') as hash
from public.moderation_queue q where q.source = 'submit';

select is((select count(*)::integer from public.moderation_queue where ai_chapter_eligible), 10,
  'a twelve-chapter submit marks only ten chapters eligible for AI');
select is(jsonb_array_length(api.claim_publication_moderation(pg_temp.id('author'), null, null,
  array(select target_id from p5_queue where target_type = 'chapter'))), 10, 'claim respects the batch bound');
select is(jsonb_array_length(api.claim_publication_moderation(pg_temp.id('author'), null, null,
  array(select target_id from p5_queue where target_type = 'chapter'))), 0, 'a retry cannot re-claim a batch');
select is(api.record_auto_moderation(id, 'reject', '{}'), 'skipped', 'a claimed row requires its snapshot')
from p5_queue where target_id = (select target_id from public.moderation_queue where ai_claimed limit 1);
select is((select jsonb_array_length(item #> '{target,chapters}')
  from jsonb_array_elements(api.list_mod_queue(pg_temp.id('moderator'), true, 'novel', 'submit',
    'pending', null, null, null, 50)) item where item->>'targetId' = pg_temp.id('draft')::text), 12,
  'staff see all submitted chapters, including those awaiting manual moderation');

select is(api.record_auto_moderation(id, 'reject', jsonb_build_object('contentHash', repeat('a', 64))),
  'skipped', 'an old AI hash cannot reject a novel')
from p5_queue where target_id = pg_temp.id('draft');

update public.novels set title = 'Changed after snapshot' where id = pg_temp.id('draft');
select is(api.record_auto_moderation(id, 'reject', jsonb_build_object('contentHash', hash)),
  'skipped', 'the queue snapshot must also match the current content')
from p5_queue where target_id = pg_temp.id('draft');
update public.novels set title = 'Submission Fixture' where id = pg_temp.id('draft');

select is(api.record_auto_moderation(id, 'approve', jsonb_build_object('contentHash', hash)),
  'manual', 'a low-trust submission still needs a human')
from p5_queue where target_id = pg_temp.id('draft');
select is(api.record_auto_moderation(id, 'approve', jsonb_build_object('contentHash', hash)),
  'approved', 'a trusted low-severity submission is auto-approved')
from p5_queue where target_id = pg_temp.id('trust');

select ok(api.decide_moderation(pg_temp.id('moderator'), id, true, 'Approved', hash, true) ? 'coverPath',
  'staff approval returns the pending cover publication') from p5_queue where target_id = pg_temp.id('draft');
select is((select cover_path from public.novels where id = pg_temp.id('draft')), null::text,
  'public reads have no cover path while the object is unavailable');
select is(api.record_auto_moderation(id, 'reject', jsonb_build_object('contentHash', hash)),
  'skipped', 'a late AI result cannot overwrite a human decision')
from p5_queue where target_id = pg_temp.id('draft');
select is((select auto_decision::text from public.moderation_queue where target_id = pg_temp.id('draft')),
  'approve', 'a late AI result leaves the original classification intact');

insert into storage.objects (bucket_id, name)
values ('covers', pg_temp.id('draft')::text || '/0123456789abcdef.webp');
do $$
begin
  perform api.finish_moderation_cover(id, target_id, target_id::text || '/0123456789abcdef.webp')
  from p5_queue where target_id = pg_temp.id('draft');
end $$;
select is((select cover_path from public.novels where id = pg_temp.id('draft')),
  pg_temp.id('draft')::text || '/0123456789abcdef.webp', 'a completed copy exposes the public cover');

select is(api.record_auto_moderation(id, 'reject', jsonb_build_object('contentHash', hash)),
  'rejected', 'a matching high-severity chapter result rejects the submission')
from p5_queue where target_id = pg_temp.id('batch-1');
select ok((api.explain_content_status(pg_temp.id('author'), 'chapter', pg_temp.id('batch-1'), false)
  @> '{"visible":false,"reasons":["CHAPTER_REJECTED"],"canAppeal":true}'), 'the owner can appeal the chapter rejection');

do $$
begin
  perform pg_temp.make_chapter('published', 'draft', 13, 'approved');
  update public.chapters set content = repeat('a', 21000) where id = pg_temp.id('published');
  perform api.update_chapter(pg_temp.id('author'), pg_temp.id('published'), 'Revised chapter', repeat('b', 21000));
end $$;
create temporary table p5_revision_preview as
select item from jsonb_array_elements(api.list_mod_queue(pg_temp.id('moderator'), true, 'chapter', 'revision',
  'pending', null, null, null, 50)) item where item->>'targetId' = pg_temp.id('published')::text;
select is((select length(item #>> '{target,revision,before,content}') from p5_revision_preview), 20000,
  'staff chapter preview caps the original text');
select is((select length(item #>> '{target,revision,after,content}') from p5_revision_preview), 20000,
  'staff chapter preview caps the revised text');
select ok(api.decide_moderation(pg_temp.id('moderator'), q.id, true, 'Approved', encode(q.content_hash, 'hex'), true)
  @> jsonb_build_object('chapterId', q.target_id), 'chapter approval identifies the chapter for cache refresh')
from public.moderation_queue q where q.target_id = pg_temp.id('published') and q.source = 'revision';
select is((select item #>> '{target,revision,before,content}'
  from jsonb_array_elements(api.list_mod_queue(pg_temp.id('moderator'), true, 'chapter', 'revision',
    'approved', null, null, null, 50)) item where item->>'targetId' = pg_temp.id('published')::text),
  repeat('a', 20000), 'approved preview retains the original text');

insert into public.novel_ratings (id, user_id, novel_id, score, moderation_status)
values (pg_temp.id('rating'), pg_temp.id('author'), pg_temp.id('draft'), 1, 'rejected');
select is(api.explain_content_status(pg_temp.id('reader'), 'rating', pg_temp.id('rating'), false),
  api.explain_content_status(pg_temp.id('reader'), 'rating', pg_temp.id('absent'), false),
  'an outsider gets the same rating response for a hidden or missing row');
select is(api.explain_content_status(pg_temp.id('reader'), 'novel', pg_temp.id('draft'), false),
  '{"visible":false,"reasons":["NOT_AVAILABLE"]}'::jsonb, 'even published content yields no detail to an outsider');
select ok(api.explain_content_status(pg_temp.id('author'), 'rating', pg_temp.id('rating'), false)
  @> '{"visible":false,"reasons":["RATING_REJECTED"]}', 'rating owners get the moderation status');
select is(api.explain_content_status(pg_temp.id('moderator'), 'rating', pg_temp.id('rating'), false),
  '{"visible":false,"reasons":["NOT_AVAILABLE"]}'::jsonb, 'staff sessions require aal2 to see another owner status');
select ok(api.explain_content_status(pg_temp.id('moderator'), 'rating', pg_temp.id('rating'), true)
  @> '{"visible":false,"reasons":["RATING_REJECTED"],"canAppeal":false}', 'aal2 staff can see the rating status');

select ok(not has_function_privilege(role_name, signature, 'EXECUTE'), role_name || ' cannot execute ' || signature)
from (values ('anon'), ('authenticated')) roles(role_name)
cross join (values
  ('api.claim_publication_moderation(uuid,uuid,uuid,uuid[])'),
  ('api.record_auto_moderation(uuid,public.auto_decision,jsonb)'),
  ('api.get_moderation_publication(uuid)'),
  ('api.finish_moderation_cover(uuid,uuid,text)'),
  ('api.explain_content_status(uuid,public.target_type,uuid,boolean)'),
  ('api.decide_moderation(uuid,uuid,boolean,text,text,boolean)'),
  ('api.list_mod_queue(uuid,boolean,public.target_type,public.queue_source,public.queue_status,integer,timestamptz,uuid,integer)')
) signatures(signature);

select * from finish();
rollback;
