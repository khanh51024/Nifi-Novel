-- §8.12 #2 (DB-T2, DB-T3, DB-T5), #25, #42 (R13), #48 (W6).
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

create temp view public_tables as
select c.oid, c.relname, c.relrowsecurity
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p');

create temp view api_functions as
select p.oid, p.proname, p.prosecdef, p.proconfig,
       p.oid::regprocedure::text as signature,
       format('select api.%I(%s)', p.proname, coalesce((
         select string_agg('null::' || format_type(a.type_oid, null), ', ' order by a.position)
         from unnest(p.proargtypes) with ordinality as a(type_oid, position)
       ), '')) as invocation
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'api' and p.prokind = 'f';

select cmp_ok((select count(*) from public_tables), '>=', 33::bigint, 'public table inventory is present');
select cmp_ok((select count(*) from api_functions), '>=', 58::bigint, 'API function inventory is present');
select has_function('api', 'get_translation_quota', array['uuid']::name[], 'translation quota RPC is in the API catalog');

select ok(relrowsecurity, format('RLS enabled on public.%I', relname))
from public_tables order by relname;

select ok(not has_table_privilege(r.role_name::name, t.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
          and not has_any_column_privilege(r.role_name::name, t.oid, 'INSERT, UPDATE, REFERENCES'),
          format('%s cannot write public.%I', r.role_name, t.relname))
from public_tables t cross join (values ('anon'), ('authenticated')) r(role_name)
order by t.relname, r.role_name;

select ok(prosecdef and coalesce(proconfig @> array['search_path=""'], false),
          signature || ' is SECURITY DEFINER with an empty search_path')
from api_functions order by signature;

select ok(has_schema_privilege('service_role', 'api', 'USAGE')
          and has_function_privilege('service_role', oid, 'EXECUTE'),
          'service_role can execute ' || signature)
from api_functions order by signature;

select ok(not has_function_privilege(r.role_name::name, f.oid, 'EXECUTE'),
          format('%s lacks EXECUTE on %s', r.role_name, f.signature))
from api_functions f cross join (values ('anon'), ('authenticated')) r(role_name)
order by f.signature, r.role_name;

select throws_ok(format('select pg_temp.query_as(%L, %L, %L, %L)', r.role_name, r.actor, r.aal, f.invocation),
                 '42501', null, format('%s cannot call %s', r.role_name, f.signature))
from api_functions f
cross join (values ('anon', null::text, null::text), ('authenticated', 'reader', 'aal1')) r(role_name, actor, aal)
order by f.signature, r.role_name;

select is_empty($$
  select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and
    (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    and p.oid not in (
      'private.is_staff_session()'::regprocedure, 'private.novel_visible(uuid)'::regprocedure,
      'private.novel_public(uuid)'::regprocedure, 'private.owns_novel(uuid,uuid)'::regprocedure,
      'private.is_staff(uuid)'::regprocedure, 'private.private_translation_readable(uuid)'::regprocedure
    )
$$, 'only RLS helpers are exposed in private');

select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1',
                   'update public.profiles set display_name = ''Changed'' where false')$$,
                 '42501', null, 'direct profile write returns insufficient privilege');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1', 'select private.assert_active(null)')$$,
                 '42501', null, 'private RPC cannot be called by the browser');
select throws_ok($$select pg_temp.query_as('anon', null, null, 'select banned_until from public.profiles')$$,
                 '42501', null, 'guests cannot select the internal profile ban column');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1', 'select content_hash from public.chapters')$$,
                 '42501', null, 'members cannot select the internal chapter hash');

select ok(coalesce(rolconfig @> array['statement_timeout=' || expected.timeout], false),
          expected.role_name || ' has the Data API statement timeout')
from (values ('anon', '3s'), ('authenticated', '8s')) expected(role_name, timeout)
left join pg_roles r on r.rolname = expected.role_name order by expected.role_name;

select * from finish();
rollback;
