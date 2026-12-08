-- §8.12 #10 (DB-T5/DB-T6), #38 (R15), #47 (W5), #48 (W6); §9.7.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('published', 'author', 'Published Novel');
end $$;

select is(private.config_int('rate.comment_per_minute', -1), 5, 'default comment minute limit');
select is(private.config_int('rate.comment_per_day', -1), 100, 'default comment day limit');
select pg_temp.rpc_lives(format('select api.create_comment(%L, %L, null, null, %L, null, null, false, null)',
  pg_temp.id('reader'), pg_temp.id('published'), 'Comment ' || n), 'minute allowance ' || n)
from generate_series(1, 5) n;
select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('reader'), pg_temp.id('published'),
  null, null, 'One too many', null, null, false, null)$$, 'PT429', 'sixth comment in one minute is rejected');
update public.app_config set value = '2' where key = 'rate.comment_per_day';
select pg_temp.rpc_lives(format('select api.create_comment(%L, %L, null, null, %L, null, null, false, null)',
  pg_temp.id('moderator'), pg_temp.id('published'), 'Daily comment ' || n), 'day allowance ' || n)
from generate_series(1, 2) n;
select pg_temp.rpc_throws($$select api.create_comment(pg_temp.id('moderator'), pg_temp.id('published'),
  null, null, 'Day limit', null, null, false, null)$$, 'PT429', 'day limit can turn away a request below the minute limit');
select ok(not exists(select from public.comments where body in ('One too many', 'Day limit')), 'rejected comments persist no rows');

-- W5: choose a window already 25–35% elapsed, at least 75s from the preceding boundary.
-- This makes the previous bucket contribution measurable without sleeping or changing DB time.
create temp table rate_window as
with sampled as (select extract(epoch from clock_timestamp())::double precision as epoch)
select seconds, to_timestamp(floor(epoch / seconds) * seconds) as starts_at
from sampled cross join generate_series(300, 3000) seconds
where epoch / seconds - floor(epoch / seconds) between 0.25 and 0.35
order by seconds limit 1;
select is((select count(*) from rate_window), 1::bigint, 'fixture found a stable sliding window');
insert into private.rate_limit (key, window_start, hits)
select v.key, w.starts_at - make_interval(secs => w.seconds * v.windows_ago), 10
from rate_window w cross join (values ('p103:previous', 1), ('p103:older', 2)) v(key, windows_ago);
select ok((select est between 6 and 8 from rate_window w cross join lateral private.rl_estimate('p103:previous', w.seconds)),
          'W5 weights the previous window by the overlap');
select ok(not (select private.check_rate_limit('p103:previous', 6, seconds) from rate_window),
          'W5 previous traffic can block the request even when the current bucket was empty');
select ok((select private.check_rate_limit('p103:older', 6, seconds) from rate_window),
          'W5 buckets outside the sliding window are ignored');

-- W6: exercise each quota independently; sum hits across windows to tolerate a minute rollover.
delete from private.rate_limit where key like 'ai:%';
update public.app_config set value = '{"rpm":2,"tpm":5,"rpd":10}' where key = 'ai.limits.gemini';
update public.app_config set value = '{"rpm":10,"tpm":10,"rpd":1}' where key = 'ai.limits.openrouter';
select pg_temp.rpc_throws($$select api.ai_reserve_capacity('gemini', -1)$$, 'PT400', 'W6 rejects negative token estimate');
select pg_temp.rpc_is($$select api.ai_reserve_capacity('gemini', 4)->>'ok'$$, 'true', 'W6 reserves capacity before the provider call');
select pg_temp.rpc_is($$select api.ai_reserve_capacity('gemini', 2)->>'reason'$$, 'tpm', 'W6 enforces TPM');
select results_eq($$select key, sum(hits) from private.rate_limit
                    where key in ('ai:gemini:rpd', 'ai:gemini:rpm', 'ai:gemini:tpm') group by key order by key$$,
                  $$values ('ai:gemini:rpd', 1::bigint), ('ai:gemini:rpm', 1::bigint), ('ai:gemini:tpm', 4::bigint)$$,
                  'W6 TPM rejection consumes neither tokens nor requests');
select pg_temp.rpc_is($$select api.ai_reserve_capacity('gemini', 1)->>'ok'$$, 'true', 'W6 accepts the remaining token');
select pg_temp.rpc_is($$select api.ai_reserve_capacity('gemini', 0)->>'reason'$$, 'rpm', 'W6 enforces RPM');
select pg_temp.rpc_is($$select api.ai_reserve_capacity('openrouter', 1)->>'ok'$$, 'true', 'W6 providers have independent counters');
select pg_temp.rpc_is($$select api.ai_reserve_capacity('openrouter', 1)->>'reason'$$, 'rpd', 'W6 enforces RPD');
select is((select sum(hits) from private.rate_limit where key = 'ai:openrouter:rpd'), 1::bigint,
          'W6 RPD rejection does not advance the daily counter');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1',
  'select api.ai_reserve_capacity(''gemini'', 1)')$$, '42501', null, 'W6 authenticated cannot reserve provider quota');

select * from finish();
rollback;
