begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

select ok(not has_function_privilege(role_name,
  'api.record_ai_usage(uuid,public.ai_feature,public.ai_provider,text,int,int,int,int,int,public.ai_call_status)', 'EXECUTE'),
  role_name || ' cannot record AI usage through RPC')
from (values ('anon'::name), ('authenticated'::name)) as roles(role_name);

select ok(has_function_privilege('service_role',
  'api.record_ai_usage(uuid,public.ai_feature,public.ai_provider,text,int,int,int,int,int,public.ai_call_status)', 'EXECUTE'),
  'service role can record AI usage');

do $$ begin perform pg_temp.make_users(); end $$;

select pg_temp.rpc_lives(
  $$select api.record_ai_usage(pg_temp.id('reader'), 'translate', 'gemini', 'model', 90, 60, 20, 150, 30, 'ok')$$,
  'records AI usage for a verified actor');
select results_eq(
  $$select user_id, feature::text, provider::text, model, input_tokens, output_tokens, cached_tokens,
    latency_ms, ttft_ms, status::text from public.ai_usage where model = 'model'$$,
  $$select pg_temp.id('reader'), 'translate'::text, 'gemini'::text, 'model'::text, 90, 60, 20, 150, 30, 'ok'::text$$,
  'writes every usage column');

select pg_temp.rpc_lives(
  $$select api.record_ai_usage(null, 'moderation', 'mock', 'mock', 0, 0, 0, 10, null, 'error')$$,
  'records a failed system call without a first token');
select pg_temp.rpc_throws(
  $$select api.record_ai_usage(null, 'translate', 'gemini', 'model', 0, 0, 0, 10, -1, 'error')$$,
  'PT400', 'rejects negative metrics');
select pg_temp.rpc_throws(
  $$select api.record_ai_usage(null, 'translate', 'gemini', repeat('m', 101), 0, 0, 0, 10, null, 'error')$$,
  'PT400', 'rejects a model identifier longer than 100 characters');
select pg_temp.rpc_throws(
  $$select api.record_ai_usage(pg_temp.id('banned'), 'translate', 'gemini', 'model', 0, 0, 0, 10, null, 'error')$$,
  'PT403', 'rejects a banned actor');

select * from finish();
rollback;
