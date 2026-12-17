begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('ratings', 'author', 'Public novel');
  perform pg_temp.make_novel('draft-ratings', 'author', 'Draft novel', 'draft');
  perform pg_temp.make_novel('mature-ratings', 'author', 'Mature novel');
end $$;
update public.novels set is_mature = true where id = pg_temp.id('mature-ratings');

select pg_temp.rpc_throws($$select api.save_novel_rating(pg_temp.id('author'), null, 'p103-ratings', 5, null)$$,
  'PT403', 'author cannot rate their own novel');
select pg_temp.rpc_throws($$select api.save_novel_rating(pg_temp.id('reader'), null, 'p103-draft-ratings', 5, null)$$,
  'PT404', 'draft novel cannot be rated');
select pg_temp.rpc_throws($$select api.list_novel_ratings(null, 'p103-mature-ratings', null, null, 20)$$,
  'PT404', 'guests cannot read mature reviews');
update public.user_settings set show_mature = true where user_id = pg_temp.id('reader');
select pg_temp.rpc_lives($$select api.list_novel_ratings(pg_temp.id('reader'), 'p103-mature-ratings', null, null, 20)$$,
  'opted-in readers can access mature reviews');

update public.profiles set muted_until = now() + interval '1 day' where id = pg_temp.id('reader');
select pg_temp.rpc_throws($$select api.save_novel_rating(pg_temp.id('reader'), null, 'p103-ratings', 5, 'review')$$,
  'PT403', 'muted reader cannot submit a review');
select pg_temp.rpc_lives($$select api.save_novel_rating(pg_temp.id('reader'), pg_temp.id('ratings'), null, 5, null)$$,
  'muted reader can still submit a star score by UUID');
update public.profiles set muted_until = null where id = pg_temp.id('reader');
update public.profiles set trust_level = 0 where id = pg_temp.id('reader');
insert into private.banned_terms (term, match_type, severity) values ('p405-block', 'substring', 'block');
select pg_temp.rpc_throws($$select api.save_novel_rating(pg_temp.id('reader'), null, 'p103-ratings', 5, 'p405-block')$$,
  'PT422', 'blocked keyword is rejected');
select pg_temp.rpc_throws($$select api.save_novel_rating(pg_temp.id('reader'), null, 'p103-ratings', 5, 'https://example.test')$$,
  'PT422', 'trust level zero cannot post links');

select is((select rating_count from public.novel_stats where novel_id = pg_temp.id('ratings')), 1,
  'approved star score appears in novel stats');
select pg_temp.rpc_is($$select api.record_auto_moderation_target('rating',
  (select id from public.novel_ratings where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('ratings')),
  'reject', '{"reason":"Mock rejection"}')$$, 'rejected', 'AI can hide an approved rating');
select is((select rating_count from public.novel_stats where novel_id = pg_temp.id('ratings')), 0,
  'AI rejection removes the score from novel stats');
select pg_temp.rpc_is($$select api.save_novel_rating(pg_temp.id('reader'), null, 'p103-ratings', 4, 'Edited') #>>
  '{rating,moderationStatus}'$$, 'pending', 'editing a rejected rating returns it to the queue');
select pg_temp.rpc_is($$select api.record_auto_moderation_target('rating',
  (select id from public.novel_ratings where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('ratings')),
  'approve', '{"reason":"Ready for staff"}')$$, 'manual', 'AI approval of the resubmission still requires staff');
select pg_temp.rpc_is($$select api.list_novel_ratings(pg_temp.id('reader'), 'p103-ratings', null, null, 20) #>>
  '{mine,moderationStatus}'$$, 'pending', 'reader sees their pending rating in mine');
select pg_temp.rpc_is($$select api.list_novel_ratings(null, 'p103-ratings', null, null, 20)->'items'$$,
  '[]', 'guest list excludes pending ratings');
select pg_temp.rpc_is($$select api.list_novel_ratings(null, 'p103-ratings', null, null, 20)->'mine'$$,
  'null', 'guest has no own rating');
select is(pg_temp.query_as('anon', null, null, format(
  'select count(*) from public.novel_ratings where novel_id = %L', pg_temp.id('ratings'))),
  '0', 'RLS also hides pending ratings from direct anonymous reads');

insert into public.novel_ratings (id, novel_id, user_id, score, created_at)
values
  ('00000000-0000-4000-8000-000000000401', pg_temp.id('ratings'), pg_temp.id('moderator'), 5, '2026-12-17 10:00Z'),
  ('00000000-0000-4000-8000-000000000402', pg_temp.id('ratings'), pg_temp.id('admin'), 4, '2026-12-17 10:00Z'),
  ('00000000-0000-4000-8000-000000000403', pg_temp.id('ratings'), pg_temp.id('banned'), 3, '2026-12-16 10:00Z');
select pg_temp.rpc_is($$select api.list_novel_ratings(null, 'p103-ratings', null, null, 1) #>>
  '{items,0,id}'$$, '00000000-0000-4000-8000-000000000402', 'equal timestamps are ordered by descending id');
select pg_temp.rpc_is($$select api.list_novel_ratings(null, 'p103-ratings', '2026-12-17 10:00Z',
  '00000000-0000-4000-8000-000000000402', 1) #>> '{items,0,id}'$$,
  '00000000-0000-4000-8000-000000000401', 'keyset continues after the previous id');
select pg_temp.rpc_throws($$select api.delete_rating(pg_temp.id('banned'), pg_temp.id('ratings'))$$,
  'PT403', 'a banned reader cannot delete even their own rating');
select pg_temp.rpc_is($$select api.remove_novel_rating(pg_temp.id('moderator'), null, 'p103-ratings')->>'slug'$$,
  'p103-ratings', 'delete resolves a slug and returns the canonical cache key');
select is((select rating_sum from public.novel_stats where novel_id = pg_temp.id('ratings')), 7,
  'delete updates approved rating stats');

select pg_temp.rpc_is($$select count(api.save_novel_rating(pg_temp.id('admin'), null, 'p103-ratings', 5, null))
  from generate_series(1, 20)$$, '20', 'twenty rating writes are allowed within an hour');
select pg_temp.rpc_throws($$select api.remove_novel_rating(pg_temp.id('admin'), pg_temp.id('ratings'), null)$$,
  'PT429', 'delete shares the rating write limit');

select ok(not has_function_privilege(role, signature, 'EXECUTE'), role || ' cannot execute ' || signature)
from (values ('anon'), ('authenticated')) roles(role)
cross join (values
  ('api.save_novel_rating(uuid,uuid,text,int,text)'),
  ('api.delete_rating(uuid,uuid)'),
  ('api.remove_novel_rating(uuid,uuid,text)'),
  ('api.list_novel_ratings(uuid,text,timestamptz,uuid,int)')
) functions(signature);

select * from finish();
rollback;
