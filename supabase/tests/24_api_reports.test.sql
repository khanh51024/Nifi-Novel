-- §8.12 #11, #16, #24, #27 (R1), #29 (R8), #35 (R11); R18 appeal conflicts.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('public', 'author', 'Public Novel');
  perform pg_temp.make_novel('submitted', 'author', 'Submitted Novel', 'pending');
  perform pg_temp.make_novel('appeal', 'author', 'Appealed Novel', 'pending');
  perform pg_temp.make_chapter('chapter', 'public', 1);
end $$;
update public.profiles set created_at = now() - interval '40 days', trust_level = 2 where id = pg_temp.id('moderator');

select pg_temp.rpc_throws($$select api.create_report(pg_temp.id('reader'), 'novel', pg_temp.id('missing'), 'spam', null)$$,
                          'PT404', 'missing content cannot be reported');
select ok(not exists(select from public.moderation_queue where target_id = pg_temp.id('missing')), 'no queue entry for missing target');
select pg_temp.rpc_lives($$select api.create_report(pg_temp.id('reader'), 'novel', pg_temp.id('public'), 'spam', null)$$,
                         'new reader submits report');
select is((select weight from public.reports where reporter_id = pg_temp.id('reader')), 0::smallint, 'new account has zero weight');
select pg_temp.rpc_throws($$select api.create_report(pg_temp.id('reader'), 'novel', pg_temp.id('public'), 'spam', null)$$,
                          'PT409', 'duplicate report is rejected');
select pg_temp.rpc_lives($$select api.create_report(pg_temp.id('moderator'), 'novel', pg_temp.id('public'), 'spam', null)$$,
                         'trusted account reports a novel');
select pg_temp.rpc_lives($$select api.create_report(pg_temp.id('moderator'), 'chapter', pg_temp.id('chapter'), 'spam', null)$$,
                         'trusted account reports a chapter');
select is((select count(*) from public.moderation_queue where target_id in (pg_temp.id('public'), pg_temp.id('chapter'))
           and source = 'report' and status = 'pending'), 2::bigint, 'weighted reports enter review queue');
select ok((select moderation_status = 'approved' from public.novels where id = pg_temp.id('public'))
          and (select moderation_status = 'approved' from public.chapters where id = pg_temp.id('chapter')),
          'weighted reports leave the novel and chapter published');

insert into public.moderation_queue (id, target_type, target_id, source)
values (pg_temp.id('submitted-queue'), 'novel', pg_temp.id('submitted'), 'submit'),
       (pg_temp.id('ai-queue'), 'novel', pg_temp.id('appeal'), 'submit');
select pg_temp.rpc_lives($$select api.create_takedown('Claimant', 'p103-claimant@example.test', 'https://example.test/novel',
  pg_temp.id('submitted'), 'Copyright complaint', true)$$, 'anon flow via service_role creates a sworn takedown request');
select is((select count(*) from public.moderation_queue where target_id = pg_temp.id('submitted') and status = 'pending'),
          1::bigint, 'takedown merges with the existing submission');
select is((select source::text from public.moderation_queue where id = pg_temp.id('submitted-queue')), 'submit', 'merged queue keeps submission');
select pg_temp.rpc_throws($$select api.handle_takedown(pg_temp.id('reader'),
  (select id from public.takedown_requests where novel_id = pg_temp.id('submitted')), true, 'Copyright', null, true)$$,
  'PT403', 'reader cannot handle a takedown');
select pg_temp.rpc_lives($$select api.handle_takedown(pg_temp.id('moderator'),
  (select id from public.takedown_requests where novel_id = pg_temp.id('submitted')), true, 'Copyright', null, true)$$,
  'moderator applies the takedown to the merged queue item');
select is((select moderation_status::text from public.novels where id = pg_temp.id('submitted')), 'rejected',
          'takedown closes pending publication');
select ok(exists(select from public.notifications where user_id = pg_temp.id('author')
                 and data->>'queueId' = pg_temp.id('submitted-queue')::text and data->>'canAppeal' = 'true'),
          'takedown includes the decision ID and appeal path');
select pg_temp.rpc_lives($$select api.appeal(pg_temp.id('author'), pg_temp.id('submitted-queue'), 'Takedown appeal')$$,
                         'owner can appeal a takedown decision');

select pg_temp.rpc_is($$select api.record_auto_moderation(pg_temp.id('ai-queue'), 'reject', '{"category":"sample"}')$$,
                      'rejected', 'AI rejects a queued submission');
select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('reader'), pg_temp.id('ai-queue'), 'Not my novel')$$,
                          'PT403', 'non-owner cannot appeal');
insert into public.moderation_queue (id, target_type, target_id, source)
values (pg_temp.id('blocking-queue'), 'novel', pg_temp.id('appeal'), 'report');
select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('author'), pg_temp.id('ai-queue'), 'Duplicate active review')$$,
                          'PT409', 'appeal cannot overlap another pending item');
delete from public.moderation_queue where id = pg_temp.id('blocking-queue');
select pg_temp.rpc_lives($$select api.appeal(pg_temp.id('author'), pg_temp.id('ai-queue'), 'Review my submission')$$,
                         'owner can appeal an AI rejection');
select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('author'), pg_temp.id('ai-queue'), 'Second appeal')$$,
                          'PT409', 'owner can appeal only once');

select * from finish();
rollback;
