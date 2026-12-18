-- 00_catalog.test.sql covers public tables, api functions and the allowlist of
-- five private RLS policy helpers that require EXECUTE.
begin;
set local search_path = public, extensions;
select no_plan();

select is_empty($$
  select browser.role_name, c.relname
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  cross join (values ('anon'::name), ('authenticated'::name)) as browser(role_name)
  where n.nspname = 'private' and c.relkind in ('r', 'p', 'f')
    and (has_table_privilege(browser.role_name, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
      or has_any_column_privilege(browser.role_name, c.oid, 'INSERT, UPDATE'))
  order by browser.role_name, c.relname
$$, 'browser roles cannot write private tables, including via column grants');

select ok(not has_schema_privilege(browser.role_name, 'api', 'USAGE'),
  browser.role_name || ' cannot access the api schema')
from (values ('anon'::name), ('authenticated'::name)) as browser(role_name);

select * from finish();
rollback;
