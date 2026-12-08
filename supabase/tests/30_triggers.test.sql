-- §8.12 #1 (DB-T7), #4 (DB-T4), #14, #21, #33 (R3), #39 (R12).
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('published', 'author', 'Published Novel');
  perform pg_temp.make_chapter('first', 'published', 1);
  perform pg_temp.make_chapter('second', 'published', 2);
  perform pg_temp.make_chapter('lease', 'published', 3, 'draft');
end $$;
-- Force the first profile insert to hit the same SQLSTATE as a username collision.
-- Sequence increments survive rollback of the insert subtransaction.
create temp sequence signup_attempts;
create function pg_temp.reject_first_username() returns trigger language plpgsql as $$
begin
  if new.id = pg_temp.id('signup-one') and nextval('pg_temp.signup_attempts') = 1 then
    raise unique_violation using constraint = 'profiles_username_key';
  end if;
  return new;
end;
$$;
create trigger p103_signup_collision before insert on public.profiles
for each row execute function pg_temp.reject_first_username();
do $$
begin
  perform pg_temp.make_user('signup-one');
  perform pg_temp.make_user('signupone');
end $$;
drop trigger p103_signup_collision on public.profiles;
select is((select last_value from pg_temp.signup_attempts), 2::bigint, 'Auth retries after a username collision');
select is((select count(distinct username) from public.profiles
           where id in (pg_temp.id('signup-one'), pg_temp.id('signupone'))), 2::bigint,
          'Auth creates distinct generated usernames');
select ok((select username::text ~ '^p103_signupone_[0-9a-f]{6}$' from public.profiles
           where id = pg_temp.id('signup-one')), 'generated username includes a random suffix');
select ok(exists(select from public.user_settings where user_id = pg_temp.id('signup-one'))
          and exists(select from public.user_roles where user_id = pg_temp.id('signup-one') and role = 'reader'),
          'signup gets settings and reader role');
select ok((select published_at is not null and char_count = char_length(content)
                  and content_hash = private.content_hash(content)
           from public.chapters where id = pg_temp.id('first')), 'approved chapter receives hash, count and publication time');
select is((select chapter_count from public.novel_stats where novel_id = pg_temp.id('published')), 2, 'chapter trigger updates counts');

insert into public.favorites (user_id, novel_id) values (pg_temp.id('reader'), pg_temp.id('published'));
select lives_ok('select private.job_dispatch_new_chapters()', 'new chapter job processes fixture');
select is((select data->>'count' from public.notifications
           where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('published') and type = 'new_chapter'),
          '2', 'two new chapters produce one notification');
select lives_ok('select private.job_dispatch_new_chapters()', 'new chapter job can run again');
select is((select data->>'count' from public.notifications
           where user_id = pg_temp.id('reader') and novel_id = pg_temp.id('published') and type = 'new_chapter'),
          '2', 'processed chapters are not announced again');

insert into public.chapter_translations (id, chapter_id, source_hash, total_paragraphs, lease_until)
select pg_temp.id('expired-lease'), id, content_hash, 1, now() - interval '11 minutes'
from public.chapters where id = pg_temp.id('lease');
select lives_ok('select private.job_expire_translation_leases()', 'lease expiration job runs');
select is((select status::text from public.chapter_translations where id = pg_temp.id('expired-lease')), 'failed',
          'old translation lease expires');

insert into public.ai_usage (feature, provider, model, status, input_tokens)
values ('translate', 'gemini', 'p103-job', 'ok', 10), ('translate', 'gemini', 'p103-job', 'error', 2);
select lives_ok('select private.job_rollup_ai_usage(private.vn_today())', 'daily AI usage rollup runs');
select ok((select calls = 2 and failures = 1 and input_tokens = 12 from public.ai_usage_daily
           where day = private.vn_today() and model = 'p103-job'), 'rollup sums calls, failures and tokens');

update public.profiles set created_at = now() - interval '40 days' where id = pg_temp.id('reader');
insert into public.comments (novel_id, user_id, body)
select pg_temp.id('published'), pg_temp.id('reader'), 'Comment ' || n from generate_series(1, 35) n;
select lives_ok('select private.job_recompute_trust()', 'trust recomputation runs');
select is((select trust_level from public.profiles where id = pg_temp.id('reader')), 1::smallint,
          '35 comments do not unlock self-approval');

insert into private.idempotency_keys (user_id, key, response, created_at)
values (pg_temp.id('reader'), 'p103-old-retry', '{}', now() - interval '25 hours');
select lives_ok('select private.job_cleanup()', 'cleanup job runs');
select ok(not exists(select from private.idempotency_keys where key = 'p103-old-retry'), 'cleanup removes expired idempotency record');
select lives_ok('select private.job_refresh_views_7d()', 'scheduled ranking dispatch runs');

insert into private.banned_terms (term, match_type, severity) values ('p103[x]', 'word', 'block');
select is(private.check_banned_terms('prefix p103[x] suffix'), 'block', 'word filter treats regex metacharacters literally');
select is(private.check_banned_terms('prefix p103x suffix'), null::text, 'literal word does not match arbitrary regex input');
select throws_ok($$insert into private.banned_terms (term, match_type) values ('[', 'regex')$$,
                 '2201B', null, 'invalid regex is rejected when inserted');

select * from finish();
rollback;
