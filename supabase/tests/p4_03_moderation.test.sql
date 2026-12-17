begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$ begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('peer', 'moderator');
  perform pg_temp.make_novel('mod-novel', 'author', 'Moderation novel');
  perform pg_temp.make_chapter('mod-chapter', 'mod-novel', 1);
end $$;

-- Exercise every staff entry point with the actual PostgREST database roles.
create temp table staff_calls (name text, call text);
insert into staff_calls values
  ('queue listing', 'api.list_mod_queue(%L, %L, null, null, null, null, null, null, 10)'),
  ('report listing', 'api.list_mod_reports(%L, %L, null, null, null, null, 10)'),
  ('user history', 'api.get_mod_user(%L, ''00000000-0000-0000-0000-000000000001'', %L)'),
  ('queue decision', 'api.decide_moderation(%L, null, true, null, ''hash'', %L)'),
  ('report decision', 'api.decide_mod_report(%L, null, ''dismiss'', null, %L)'),
  ('comment visibility', 'api.set_comment_visibility(%L, null, false, ''Reason'', %L)'),
  ('warn', 'api.warn_user(%L, null, ''Warning'', %L)'),
  ('mute', 'api.mute_user(%L, null, now(), ''Reason'', %L)'),
  ('ban', 'api.ban_user(%L, null, now(), ''Reason'', %L)'),
  ('unban', 'api.unban_user(%L, null, %L)');

select pg_temp.rpc_throws('select ' || format(call, pg_temp.id('reader'), true),
  'PT403', name || ' denies readers') from staff_calls;
select pg_temp.rpc_throws('select ' || format(call, pg_temp.id('moderator'), false),
  'PT403', name || ' denies aal1 staff') from staff_calls;
select pg_temp.rpc_throws('select ' || format(call, pg_temp.id('moderator'), null),
  'PT403', name || ' requires a verified staff session flag') from staff_calls;
select throws_ok(format('select pg_temp.query_as(%L, %L, %L, %L)', role, 'moderator', 'aal2',
  'select ' || format(call, pg_temp.id('moderator'), true)), '42501', null, name || ' denies ' || role)
from staff_calls cross join (values ('anon'), ('authenticated')) as roles(role);
select throws_ok(format('select pg_temp.query_as(%L, %L, %L, %L)', role, 'author', 'aal1',
  format('select api.appeal(%L, null, %L)', pg_temp.id('author'), 'Appeal')), '42501', null, 'appeal denies ' || role)
from (values ('anon'), ('authenticated')) as roles(role);

-- api.propose_chapter_edit always stores content_hash; the fixture does the same.
insert into public.chapter_revisions (id, chapter_id, proposed_by, title, content, content_hash)
select pg_temp.id('mod-revision'), pg_temp.id('mod-chapter'), pg_temp.id('author'), title, content,
  private.content_hash(title || E'\x1f' || content)
from (values ('Revised title', repeat('é', 2001) || E'\n\nSecond paragraph')) v(title, content);
insert into public.moderation_queue (id, target_type, target_id, revision_id, source, priority, auto_result)
values (pg_temp.id('mod-queue'), 'chapter', pg_temp.id('mod-chapter'), pg_temp.id('mod-revision'), 'revision', 9,
  '{"category":"spam","severity":0.5,"reason":"Review first paragraph"}');
insert into public.reports (reporter_id, target_type, target_id, reason, weight)
values (pg_temp.id('reader'), 'chapter', pg_temp.id('mod-chapter'), 'spam', 1);

with listed as (
  select pg_temp.rpc($$select api.list_mod_queue(pg_temp.id('moderator'), true, 'chapter', 'revision', 'pending',
    null, null, null, 1)$$)::jsonb->0 as item
)
select ok(item->>'id' = pg_temp.id('mod-queue')::text and item->'target'->>'title' = 'Revised title'
  and item->'target'->>'excerpt' = repeat('é', 2000) and item->'autoResult'->>'reason' = 'Review first paragraph'
  and item->>'reportCount' = '1' and item->>'reportWeight' = '1' and length(item->>'contentHash') = 64,
  'queue gives priority, revision preview, current hash, AI reason, and open report totals') from listed;
select pg_temp.rpc_throws($$select api.decide_moderation(pg_temp.id('moderator'), pg_temp.id('mod-queue'),
  true, null, repeat('0', 64), true)$$, 'PT409', 'decision rejects an outdated hash');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, false, %L, %L, true)',
  pg_temp.id('moderator'), pg_temp.id('mod-queue'), 'Change needed',
  (select encode(private.queue_target_hash(q), 'hex') from public.moderation_queue q where q.id = pg_temp.id('mod-queue'))),
  'staff decide a queue item with the current hash');
select is((select status::text from public.chapter_revisions where id = pg_temp.id('mod-revision')), 'rejected',
  'rejecting a revision records the decision on that revision');

select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('reader'), pg_temp.id('mod-queue'), 'Appeal')$$,
  'PT403', 'only the owner may appeal');
select pg_temp.rpc_lives($$select api.appeal(pg_temp.id('author'), pg_temp.id('mod-queue'), 'Please reconsider')$$,
  'the owner can appeal without staff MFA');
select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('author'), pg_temp.id('mod-queue'), 'Second attempt')$$,
  'PT409', 'the same rejection cannot be appealed twice');
update private.rate_limit set hits = 10 where key = 'appeal:' || pg_temp.id('author');
select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('author'), pg_temp.id('mod-queue'), 'Too many attempts')$$,
  'PT429', 'appeal has a per-user rate limit');

insert into public.comments (id, novel_id, user_id, body) values
  (pg_temp.id('mod-comment'), pg_temp.id('mod-novel'), pg_temp.id('author'), 'Reported text'),
  (pg_temp.id('mod-hide'), pg_temp.id('mod-novel'), pg_temp.id('author'), 'Hide and show text');
insert into public.reports (id, reporter_id, target_type, target_id, reason, weight) values
  (pg_temp.id('report-one'), pg_temp.id('reader'), 'comment', pg_temp.id('mod-comment'), 'spam', 1),
  (pg_temp.id('report-two'), pg_temp.id('moderator'), 'comment', pg_temp.id('mod-comment'), 'other', 0),
  (pg_temp.id('report-three'), pg_temp.id('admin'), 'comment', pg_temp.id('mod-comment'), 'spam', 1),
  (pg_temp.id('report-unhide'), pg_temp.id('reader'), 'comment', pg_temp.id('mod-hide'), 'other', 0),
  (pg_temp.id('report-novel'), pg_temp.id('reader'), 'novel', pg_temp.id('mod-novel'), 'other', 1);

select ok(pg_temp.rpc($$select api.list_mod_reports(pg_temp.id('moderator'), true, 'open', 'comment',
  null, null, 50)$$)::jsonb @> jsonb_build_array(jsonb_build_object('id', pg_temp.id('report-one'),
    'reporter', jsonb_build_object('id', pg_temp.id('reader')),
    'target', jsonb_build_object('excerpt', 'Reported text'))), 'report list includes the reporter and plain-text target preview');
select pg_temp.rpc_lives($$select api.decide_mod_report(pg_temp.id('moderator'), pg_temp.id('report-one'),
  'dismiss', 'Insufficient context', true)$$, 'staff can dismiss a single report');
select is((select count(*) from public.reports where target_id = pg_temp.id('mod-comment') and status = 'open'),
  2::bigint, 'dismissing one report leaves related reports open');
select ok(exists (select 1 from public.notifications where user_id = pg_temp.id('reader') and type = 'report_result'
  and data @> '{"targetType":"comment","actionTaken":false}'), 'dismissal notifies the reporter');
select pg_temp.rpc_lives($$select api.decide_mod_report(pg_temp.id('moderator'), pg_temp.id('report-two'),
  'uphold', 'Reason for hiding', true)$$, 'staff can uphold a comment report below the flagging threshold');
select is((select moderation_status::text from public.comments where id = pg_temp.id('mod-comment')), 'rejected',
  'upholding hides the reported comment');
select is((select count(*) from public.reports where target_id = pg_temp.id('mod-comment') and status = 'resolved'),
  2::bigint, 'upholding resolves all remaining open reports for the comment');
select ok(exists (select 1 from public.notifications where user_id = pg_temp.id('author') and type = 'comment_hidden'
  and comment_id = pg_temp.id('mod-comment') and data->>'reason' = 'Reason for hiding'), 'hide notification carries the decision reason');
select is((select count(*) from public.notifications where user_id in (pg_temp.id('moderator'), pg_temp.id('admin'))
  and type = 'report_result' and data @> '{"targetType":"comment","actionTaken":true}'), 2::bigint,
  'both users whose reports were resolved are notified');
select pg_temp.rpc_lives($$select api.decide_mod_report(pg_temp.id('moderator'), pg_temp.id('report-novel'),
  'uphold', null, true)$$, 'upholding a novel report escalates it');
select ok(exists (select 1 from public.moderation_queue where target_id = pg_temp.id('mod-novel')
  and source = 'report' and priority = 8 and status = 'pending')
  and (select status = 'open' from public.reports where id = pg_temp.id('report-novel')), 'escalation leaves the report open');
select ok(exists (select 1 from private.audit_log where action = 'REPORT_DECISION' and row_id = pg_temp.id('report-novel')::text),
  'report decision is audited');

insert into public.glossary_terms (id, glossary_id, source_term, target_term, status, proposed_by)
select pg_temp.id('mod-term'), g.id, 'Reported term', 'Thuật ngữ được báo cáo', 'approved', pg_temp.id('reader')
from public.glossaries g where g.novel_id = pg_temp.id('mod-novel');
insert into public.reports (id, reporter_id, target_type, target_id, reason, weight)
values (pg_temp.id('report-term'), pg_temp.id('author'), 'glossary_term', pg_temp.id('mod-term'), 'other', 1);
select pg_temp.rpc_lives($$select api.decide_mod_report(pg_temp.id('moderator'), pg_temp.id('report-term'),
  'uphold', null, true)$$, 'staff can escalate a glossary term report');
select pg_temp.rpc_lives(format('select api.decide_moderation(%L, %L, false, %L, %L, true)',
  pg_temp.id('moderator'), q.id, 'Remove the term', encode(private.queue_target_hash(q), 'hex')),
  'a queued glossary report can be decided with the term hash')
from public.moderation_queue q where q.target_id = pg_temp.id('mod-term') and q.status = 'pending';
select ok((select status = 'rejected' from public.glossary_terms where id = pg_temp.id('mod-term'))
  and (select status = 'resolved' from public.reports where id = pg_temp.id('report-term')),
  'the glossary rejection removes the term from public use and closes the report');

select pg_temp.rpc_throws($$select api.set_comment_visibility(pg_temp.id('moderator'), pg_temp.id('missing'),
  false, 'Hide', true)$$, 'PT404', 'visibility changes require an existing comment');
select pg_temp.rpc_lives($$select api.set_comment_visibility(pg_temp.id('moderator'), pg_temp.id('mod-hide'),
  false, 'Manual hide reason', true)$$, 'staff can hide a comment directly');
select ok(exists (select 1 from public.notifications where comment_id = pg_temp.id('mod-hide') and type = 'comment_hidden'
  and data->>'reason' = 'Manual hide reason'), 'direct hides also notify the author with a reason');
select pg_temp.rpc_lives($$select api.set_comment_visibility(pg_temp.id('moderator'), pg_temp.id('mod-hide'),
  true, 'Restore', true)$$, 'staff can restore a comment');
select ok((select status = 'dismissed' from public.reports where id = pg_temp.id('report-unhide'))
  and (select moderation_status = 'approved' from public.comments where id = pg_temp.id('mod-hide')),
  'restoring a comment dismisses its open reports');

select pg_temp.rpc_throws($$select api.mute_user(pg_temp.id('moderator'), pg_temp.id('reader'),
  now() + interval '31 days', 'Reason', true)$$, 'PT403', 'moderators may not mute for 31 days');
select pg_temp.rpc_throws($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('reader'),
  now() + interval '8 days', 'Reason', true)$$, 'PT403', 'moderators may not ban for 8 days');
select pg_temp.rpc_throws($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('reader'),
  null, 'Reason', true)$$, 'PT403', 'moderators may not apply indefinite bans');
select pg_temp.rpc_throws($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('peer'),
  now() + interval '1 day', 'Reason', true)$$, 'PT403', 'moderators may not ban other moderators');
select pg_temp.rpc_lives($$select api.mute_user(pg_temp.id('admin'), pg_temp.id('reader'),
  now() + interval '31 days', 'Admin mute', true)$$, 'admins may mute for 31 days');
select pg_temp.rpc_lives($$select api.ban_user(pg_temp.id('admin'), pg_temp.id('reader'),
  now() + interval '8 days', 'Long admin ban', true)$$, 'admins may ban a reader for 8 days');
select pg_temp.rpc_throws($$select api.ban_user(pg_temp.id('moderator'), pg_temp.id('reader'),
  now() + interval '1 day', 'Replace the ban', true)$$, 'PT403', 'moderators cannot shorten a ban outside their scope');
select pg_temp.rpc_throws($$select api.unban_user(pg_temp.id('moderator'), pg_temp.id('reader'), true)$$,
  'PT403', 'moderators cannot lift a ban outside their scope');
select pg_temp.rpc_lives($$select api.ban_user(pg_temp.id('admin'), pg_temp.id('peer'),
  null, 'Admin ban', true)$$, 'admins may ban another moderator indefinitely');
select pg_temp.rpc_throws($$select api.unban_user(pg_temp.id('moderator'), pg_temp.id('peer'), true)$$,
  'PT403', 'moderators may not lift an admin ban on another moderator');
select pg_temp.rpc_lives($$select api.unban_user(pg_temp.id('admin'), pg_temp.id('peer'), true)$$, 'admins may lift bans on moderators');
select pg_temp.rpc_lives($$select api.warn_user(pg_temp.id('moderator'), pg_temp.id('author'), 'Read the rules', true)$$,
  'staff may warn an active account');

with profile as (
  select pg_temp.rpc($$select api.get_mod_user(pg_temp.id('moderator'), pg_temp.id('author'), true)$$)::jsonb as value
)
select ok((value->'counts'->>'reportsAgainst')::int = 6 and (value->'counts'->>'rejectedContent')::int = 3
  and value->'counts'->>'warnings' = '1' and not (value->'user' ? 'email')
  and value->'history' @> '[{"kind":"warning","summary":"Read the rules"},{"kind":"decision"},{"kind":"report"}]',
  'profile combines violations and warnings without exposing email') from profile;
with profile as (
  select pg_temp.rpc($$select api.get_mod_user(pg_temp.id('admin'), pg_temp.id('peer'), true)$$)::jsonb as value
)
select ok(value->'history' @> '[{"kind":"ban","summary":"Admin ban"},{"kind":"unban"}]',
  'user history includes both applying and lifting a ban') from profile;

select * from finish();
rollback;
