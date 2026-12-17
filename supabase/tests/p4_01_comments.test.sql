begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('thread', 'author', 'Public thread');
  perform pg_temp.make_novel('draft-thread', 'author', 'Draft thread', 'draft');
  perform pg_temp.make_novel('mature-thread', 'author', 'Mature thread');
  perform pg_temp.make_chapter('public-chapter', 'thread', 1);
  perform pg_temp.make_chapter('draft-chapter', 'thread', 2, 'draft');
end $$;
update public.novels set is_mature = true where id = pg_temp.id('mature-thread');

insert into public.comments (id, novel_id, chapter_id, user_id, body, moderation_status, created_at)
select pg_temp.id(label), pg_temp.id(novel), pg_temp.id(chapter), pg_temp.id('reader'), label,
  status::public.moderation_status, created::timestamptz
from (values
  ('one', 'thread', null, 'approved', '2026-12-17 10:00+00'),
  ('two', 'thread', null, 'approved', '2026-12-17 11:00+00'),
  ('three', 'thread', null, 'approved', '2026-12-17 11:00+00'),
  ('four', 'thread', null, 'approved', '2026-12-17 12:00+00'),
  ('pending', 'thread', null, 'pending', '2026-12-17 13:00+00'),
  ('hidden', 'thread', null, 'rejected', '2026-12-17 14:00+00'),
  ('flagged', 'thread', null, 'flagged', '2026-12-17 15:00+00'),
  ('draft-novel-comment', 'draft-thread', null, 'approved', '2026-12-17 11:00+00'),
  ('draft-chapter-comment', 'thread', 'draft-chapter', 'approved', '2026-12-17 11:00+00'),
  ('mature-comment', 'mature-thread', null, 'approved', '2026-12-17 11:00+00'),
  ('empty-placeholder', 'thread', null, 'approved', '2026-12-17 12:00+00')
) sample(label, novel, chapter, status, created);

insert into public.comments (id, novel_id, parent_id, user_id, body, moderation_status, created_at)
select pg_temp.id(label), pg_temp.id('thread'), pg_temp.id('one'), pg_temp.id('author'), label,
  status::public.moderation_status, created::timestamptz
from (values ('reply-a', 'approved', '2026-12-17 08:00+00'), ('reply-b', 'approved', '2026-12-17 09:00+00'),
  ('reply-c', 'approved', '2026-12-17 10:00+00'), ('reply-pending', 'pending', '2026-12-17 11:00+00')) r(label,status,created);
update public.comments set deleted_at = now() where id in (pg_temp.id('one'), pg_temp.id('empty-placeholder'));

insert into public.comment_reactions (comment_id, user_id, reaction)
values (pg_temp.id('two'), pg_temp.id('author'), 'love'), (pg_temp.id('two'), pg_temp.id('moderator'), 'wow'),
  (pg_temp.id('three'), pg_temp.id('author'), 'like');

insert into public.moderation_queue (id, target_type, target_id, source, status, decision_reason, decided_at)
values (pg_temp.id('hidden-verdict'), 'comment', pg_temp.id('hidden'), 'ai_flag', 'rejected', 'Private decision', now());

create function pg_temp.comments(p_viewer text, p_novel text, p_chapter text default null, p_parent text default null,
  p_sort text default 'newest', p_date timestamptz default null, p_id uuid default null,
  p_total int default null, p_limit int default 50) returns jsonb language sql as $$
  select pg_temp.rpc(format('select api.list_comments(%L, %L, %L, %L, %L, %L, %L, %L, %L)',
    pg_temp.id(p_viewer), pg_temp.id(p_novel), pg_temp.id(p_chapter), pg_temp.id(p_parent),
    p_sort, p_date, p_id, p_total, p_limit))::jsonb
$$;

select is(jsonb_array_length(pg_temp.comments(null, 'thread')), 4, 'guest sees only approved roots with a visible context');
select is(pg_temp.comments(null, 'draft-thread'), '[]'::jsonb, 'guest cannot see a draft novel thread');
select is(pg_temp.comments(null, 'thread', 'draft-chapter'), '[]'::jsonb, 'guest cannot see a draft chapter thread');
select is(pg_temp.comments(null, 'mature-thread'), '[]'::jsonb, '18+ thread requires the explicit preference');
update public.user_settings set show_mature = true where user_id = pg_temp.id('reader');
select is(jsonb_array_length(pg_temp.comments('reader', 'mature-thread')), 1, 'verified viewer sees opted-in 18+ thread');
select is(jsonb_array_length(pg_temp.comments('reader', 'thread')), 7, 'owner also sees pending, flagged and rejected roots');
select is((select j->>'hiddenReason' from jsonb_array_elements(pg_temp.comments('reader','thread')) j
  where j->>'id' = pg_temp.id('hidden')::text), 'Private decision', 'owner sees the queue decision reason');
select is((select j->>'appealQueueId' from jsonb_array_elements(pg_temp.comments('reader','thread')) j
  where j->>'id' = pg_temp.id('hidden')::text and (j->>'canAppeal')::boolean), pg_temp.id('hidden-verdict')::text,
  'owner gets the appeal reference');
select ok(not (pg_temp.comments('author', 'thread')::text like '%Private decision%'), 'other viewer never sees private reason');
select ok((select j @> '{"author":null,"body":null,"gif":null,"sticker":null,"isDeleted":true,"isMine":false,"replyCount":3}'
  from jsonb_array_elements(pg_temp.comments(null, 'thread')) j where j->>'id' = pg_temp.id('one')::text),
  'deleted placeholder is anonymous and counts only visible replies');
select is((select j->'firstReplies'->0->>'id' from jsonb_array_elements(pg_temp.comments(null, 'thread')) j
  where j->>'id' = pg_temp.id('one')::text), pg_temp.id('reply-a')::text, 'first replies use oldest visible first');
select is((select jsonb_agg(j->>'id' order by n) from jsonb_array_elements(pg_temp.comments(null, null, null, 'one')) with ordinality x(j, n)),
  jsonb_build_array(pg_temp.id('reply-a')::text, pg_temp.id('reply-b')::text, pg_temp.id('reply-c')::text), 'reply pages read oldest first');
select is(jsonb_array_length(pg_temp.comments(null, null, null, 'one')), 3, 'guests can open visible replies');
select is(jsonb_array_length(pg_temp.comments('author', null, null, 'one')), 4, 'author can see their pending reply');
select is((select j->>'myReaction' from jsonb_array_elements(pg_temp.comments('author', 'thread')) j
  where j->>'id' = pg_temp.id('two')::text), 'love', 'own reaction is projected');
select pg_temp.rpc_throws($$select api.list_comments(null, null, null, pg_temp.id('hidden'), 'newest', null, null, null, 20)$$,
  'PT404', 'guest cannot open replies of a hidden parent');

-- The service fetches one extra row to decide whether to emit its next cursor.
with first_pages as (
  select sort, pg_temp.comments(null, 'thread', p_sort => sort, p_limit => 2) as items
  from (values ('newest'), ('top')) orders(sort)
), pages as (
  select sort, items, pg_temp.comments(null, 'thread', p_sort => sort,
    p_date => (items->1->>'createdAt')::timestamptz, p_id => (items->1->>'id')::uuid,
    p_total => case when sort = 'top' then (items->1->>'reactionTotal')::int end, p_limit => 2) as next_items
  from first_pages
)
select is(array[items->0->>'id', items->1->>'id', next_items->0->>'id', next_items->1->>'id'],
  case sort when 'top' then array[pg_temp.id('two'), pg_temp.id('three'), pg_temp.id('four'), pg_temp.id('one')]::text[]
  else array[pg_temp.id('four'), least(pg_temp.id('two'), pg_temp.id('three')),
    greatest(pg_temp.id('two'), pg_temp.id('three')), pg_temp.id('one')]::text[] end,
  sort || ' yields each root once across two pages')
from pages;

select ok(not has_function_privilege('anon', oid, 'EXECUTE') and not has_function_privilege('authenticated', oid, 'EXECUTE')
  and has_function_privilege('service_role', oid, 'EXECUTE'), 'comment listing execution is service-only')
from pg_proc where oid = 'api.list_comments(uuid,uuid,uuid,uuid,text,timestamptz,uuid,int,int)'::regprocedure;
select ok(prosecdef and proconfig @> array['search_path=""'], 'listing is security definer with an empty search_path')
from pg_proc where oid = 'api.list_comments(uuid,uuid,uuid,uuid,text,timestamptz,uuid,int,int)'::regprocedure;

insert into public.stickers (pack, name, storage_path, is_active) values ('p4-01', 'inactive', 'inactive.webp', false);
select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('thread'), null, null, null,
  null, (select id from public.stickers where pack = 'p4-01'), false, null)$$, 'PT400', 'inactive sticker is rejected');
select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('mature-thread'),
  pg_temp.id('public-chapter'), null, 'Mismatch', null, null, false, null)$$, 'PT400', 'chapter belongs to a different novel');

select pg_temp.rpc_is($$select api.set_reaction(pg_temp.id('reader'), pg_temp.id('three'), 'like', true)->>'reactionTotal'$$,
  '2', 'reaction response contains the updated total');
select pg_temp.rpc_is($$select api.set_reaction(pg_temp.id('reader'), pg_temp.id('three'), null, true)->>'reactionTotal'$$,
  '1', 'removing a reaction returns the updated total');
select pg_temp.rpc_throws($$select api.set_reaction(pg_temp.id('author'), pg_temp.id('flagged'), 'like', true)$$,
  'PT404', 'hidden comments cannot be reacted to');

select pg_temp.rpc_lives($$select api.create_report(pg_temp.id('author'), 'comment', pg_temp.id('three'), 'spam', null,
  'p401-report-key')$$, 'report creation accepts an idempotency key');
select pg_temp.rpc_is($$select (api.create_report(pg_temp.id('author'), 'comment', pg_temp.id('three'), 'spam', null,
  'p401-report-key') = (select id from public.reports where target_id = pg_temp.id('three')))::text$$,
  'true', 'report retry returns the original id');
select pg_temp.rpc_throws($$select api.create_report(pg_temp.id('author'), 'comment', pg_temp.id('three'), 'spam', null)$$,
  'PT409', 'duplicate report without its key is rejected');

select pg_temp.rpc_lives($$select api.record_auto_moderation_target('comment', pg_temp.id('four'), 'error', '{}')$$,
  'AI error goes to manual review');
select ok(exists (select 1 from public.comments c join public.moderation_queue q on q.target_id = c.id
  where c.id = pg_temp.id('four') and c.moderation_status = 'pending' and q.status = 'pending' and q.auto_decision = 'error'),
  'AI error hides a previously public comment while it waits');
select pg_temp.rpc_is($$select api.record_auto_moderation_target('comment', pg_temp.id('three'), 'reject',
  jsonb_build_object('bodyHash', repeat('0',64)))$$, 'skipped', 'stale moderation does not affect current text');
select pg_temp.rpc_is($$select api.record_auto_moderation_target('comment', pg_temp.id('four'), 'reject', '{}')$$,
  'rejected', 'a rejection can follow a pending review');
select ok(exists (select 1 from public.notifications where comment_id = pg_temp.id('four') and type = 'comment_hidden'
  and user_id = pg_temp.id('reader') and data->>'reason' = 'Hệ thống tự động ẩn'), 'AI rejection notifies author with the reason');

select * from finish();
rollback;
