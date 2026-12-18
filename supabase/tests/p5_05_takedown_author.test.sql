begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('copyright', 'author', 'Copyright novel');
  perform pg_temp.make_novel('dismissal', 'author', 'Dismissal novel');
  insert into public.novel_slug_history(old_slug, novel_id) values ('old-copyright', pg_temp.id('copyright'));
  insert into public.novel_revisions (id, novel_id, proposed_by, title)
  values (pg_temp.id('revision'), pg_temp.id('copyright'), pg_temp.id('author'), 'Updated title');
  insert into public.moderation_queue (id, target_type, target_id, revision_id, source, priority)
  values (pg_temp.id('revision-queue'), 'novel', pg_temp.id('copyright'), pg_temp.id('revision'), 'revision', 3);
end $$;

select throws_ok($$select pg_temp.query_as('anon', null, null, $call$
  select api.create_takedown('Claimant', 'owner@example.test', 'https://example.test',
    'Copyright request', true, 'old-copyright')$call$)$$,
  '42501', null, 'anon cannot call the public-form RPC directly');
select ok(not has_function_privilege('authenticated',
  'api.handle_takedown(uuid,uuid,boolean,text,uuid,boolean)', 'EXECUTE'),
  'authenticated cannot call the staff decision RPC directly');

select pg_temp.rpc_lives($$select api.create_takedown('Claimant', 'OWNER@example.test',
  'https://example.test/truyen/old-copyright', 'Copyright request', true, 'old-copyright')$$,
  'the service resolves a historical slug');
select is((select claimant_email::text from public.takedown_requests where novel_id = pg_temp.id('copyright')),
  'owner@example.test', 'the stored email is lowercase');
select is((select queue_id from public.takedown_requests where novel_id = pg_temp.id('copyright')),
  pg_temp.id('revision-queue'), 'the claim links the existing revision review');
select is((select priority from public.moderation_queue where id = pg_temp.id('revision-queue')),
  9::smallint, 'the existing queue entry is raised to maximum priority');
select is((select count(*) from public.moderation_queue where target_id = pg_temp.id('copyright')), 1::bigint,
  'filing a claim against a pending revision only raises the existing entry');

select pg_temp.rpc_is($$select count(*) from generate_series(1, 4) s
  where api.create_takedown('Claimant', 'owner@example.test', 'https://example.test',
    'Copyright request', true, ('unresolved-' || s::text)) is not null$$,
  '4', 'four more requests for the same normalized email are accepted');
select pg_temp.rpc_throws($$select api.create_takedown('Claimant', 'OWNER@example.test', 'https://example.test',
  'Copyright request', true, 'unresolved')$$, 'PT429', 'sixth request on the same Vietnam day is limited');

select pg_temp.rpc_throws($$select api.list_mod_takedowns(pg_temp.id('moderator'), false, 'open', null, null, 20)$$,
  'PT403', 'an aal1 moderator cannot list claims');
select pg_temp.rpc_throws($$select api.list_mod_takedowns(pg_temp.id('reader'), true, 'open', null, null, 20)$$,
  'PT403', 'an aal2 reader cannot list claims');
select pg_temp.rpc_is($$select jsonb_array_length(
  api.list_mod_takedowns(pg_temp.id('admin'), true, 'open', null, null, 1))$$,
  '2', 'an aal2 admin can list claims with one extra row for pagination');
select pg_temp.rpc_throws($$select api.handle_takedown(pg_temp.id('moderator'),
  (select id from public.takedown_requests where novel_id = pg_temp.id('copyright')), true, 'Copyright', null, false)$$,
  'PT403', 'an aal1 moderator cannot remove a novel');
select pg_temp.rpc_throws($$select api.handle_takedown(pg_temp.id('reader'),
  (select id from public.takedown_requests where novel_id = pg_temp.id('copyright')), true, 'Copyright', null, true)$$,
  'PT403', 'a reader cannot remove a novel even with aal2');

select pg_temp.rpc_is($$select api.handle_takedown(pg_temp.id('moderator'),
  (select id from public.takedown_requests where novel_id = pg_temp.id('copyright')),
  true, 'Copyright', null, true)->>'slug'$$, 'p103-copyright', 'removal returns the current catalog slug');
select is((select moderation_status::text from public.novels where id = pg_temp.id('copyright')), 'rejected',
  'removal rejects the published novel');
select ok(not private.novel_public(pg_temp.id('copyright')), 'the rejected novel is excluded from the catalog');
select is((select row(source, status, revision_id)::text from public.moderation_queue where id = pg_temp.id('revision-queue')),
  format('(revision,pending,%s)', pg_temp.id('revision')), 'removal preserves the pending revision review');
select ok(exists(
  select from public.takedown_requests t join public.notifications n on n.data->>'queueId' = t.queue_id::text
  where t.novel_id = pg_temp.id('copyright') and t.status = 'resolved'
    and n.user_id = pg_temp.id('author') and n.data->>'canAppeal' = 'true' and n.data->>'reason' = 'Copyright'
), 'the uploader receives the reason and an appealable decision ID');
select pg_temp.rpc_lives($$select api.appeal(pg_temp.id('author'),
  (select queue_id from public.takedown_requests where novel_id = pg_temp.id('copyright')), 'I hold the rights')$$,
  'the uploader can appeal the removal despite a pending revision');
select pg_temp.rpc_throws($$select api.appeal(pg_temp.id('author'),
  (select queue_id from public.takedown_requests where novel_id = pg_temp.id('copyright')), 'Another appeal')$$,
  'PT409', 'the same decision cannot be appealed twice');

select pg_temp.rpc_lives($$select api.create_takedown('Claimant', 'second@example.test',
  'https://example.test/truyen/p103-dismissal', 'Copyright request', true, 'p103-dismissal')$$,
  'a claim without existing review gets a queue entry');
select pg_temp.rpc_lives($$select api.handle_takedown(pg_temp.id('admin'),
  (select id from public.takedown_requests where novel_id = pg_temp.id('dismissal')),
  false, 'Insufficient grounds', null, true)$$, 'an aal2 admin can dismiss the claim');
select ok(private.novel_public(pg_temp.id('dismissal')), 'dismissal leaves the novel available');
select is((select q.status::text from public.takedown_requests t join public.moderation_queue q on q.id = t.queue_id
  where t.novel_id = pg_temp.id('dismissal')), 'approved', 'dismissal closes an otherwise empty report queue');

select pg_temp.rpc_lives($$select api.create_takedown('Claimant', 'unresolved@example.test',
  'https://example.test/tim-kiem', 'Copyright request', true, null::text)$$, 'staff can receive a claim without a novel');
select pg_temp.rpc_throws($$select api.handle_takedown(pg_temp.id('admin'),
  (select id from public.takedown_requests where claimant_email::text = 'unresolved@example.test'),
  true, 'Copyright', null, true)$$, 'PT400', 'removal requires an identified novel');
select pg_temp.rpc_lives($$select api.handle_takedown(pg_temp.id('admin'),
  (select id from public.takedown_requests where claimant_email::text = 'unresolved@example.test'),
  true, 'Copyright', pg_temp.id('dismissal'), true)$$, 'staff can identify and remove the novel in the decision');

select pg_temp.rpc_is($$select (api.get_my_author_request(pg_temp.id('reader')) is null)::text$$, 'true',
  'a member without a request receives null');
select pg_temp.rpc_is($$select api.submit_author_request(pg_temp.id('reader'), repeat('a', 2000))->>'status'$$, 'pending',
  'a reader can submit a full-length author request');
select pg_temp.rpc_is($$select api.get_my_author_request(pg_temp.id('reader'))->>'status'$$, 'pending',
  'the member sees their pending request');
select pg_temp.rpc_throws($$select api.submit_author_request(pg_temp.id('reader'), 'Duplicate pending request')$$,
  'PT409', 'a member cannot submit a second pending request');
select pg_temp.rpc_throws($$select api.submit_author_request(pg_temp.id('author'), 'Already an author')$$,
  'PT409', 'an existing author cannot request the role');

update public.author_requests set status = 'rejected' where user_id = pg_temp.id('reader');
insert into public.author_requests(user_id, message, status) values
  (pg_temp.id('reader'), 'Further request', 'rejected'), (pg_temp.id('reader'), 'Third request', 'rejected');
select pg_temp.rpc_throws($$select api.submit_author_request(pg_temp.id('reader'), 'Fourth application today')$$,
  'PT429', 'the fourth author application on the same Vietnam day is limited');

select * from finish();
rollback;
