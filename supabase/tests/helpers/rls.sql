-- §8.12 #17–20 and #36 (R10): test identical rows under each JWT session.
\if :{?p103_suite}
\else
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir fixtures.sql
select no_plan();
\endif

create function pg_temp.check_visibility(
  table_name name, sample text, predicate text, visible_to text, guest_has_select boolean default true
) returns setof text language plpgsql as $$
declare
  statement text := format('select count(*) from public.%I where %s', table_name, predicate);
  fixture_count bigint;
  session record;
  description text;
begin
  execute statement into fixture_count;
  return next is(fixture_count, 1::bigint, format('%s/%s fixture exists', table_name, sample));
  for session in
    select * from (values
      ('guest', 'anon', null::text, null::text),
      ('reader', 'authenticated', 'reader', 'aal1'),
      ('reader/aal2', 'authenticated', 'reader', 'aal2'),
      ('author', 'authenticated', 'author', 'aal1'),
      ('moderator/aal1', 'authenticated', 'moderator', 'aal1'),
      ('moderator/aal2', 'authenticated', 'moderator', 'aal2'),
      ('admin/aal1', 'authenticated', 'admin', 'aal1'),
      ('admin/aal2', 'authenticated', 'admin', 'aal2')
    ) roles(label, db_role, actor, aal)
  loop
    description := format('%s/%s read as %s', table_name, sample, session.label);
    if session.db_role = 'anon' and not guest_has_select then
      return next throws_ok(
        format('select pg_temp.query_as(%L, null, null, %L)', session.db_role, statement),
        '42501', null, description
      );
    else
      return next is(
        pg_temp.query_as(session.db_role::name, session.actor, session.aal, statement),
        case when visible_to = '*' or session.label = any(string_to_array(visible_to, ',')) then '1' else '0' end,
        description
      );
    end if;
  end loop;
end;
$$;

-- When run directly by recursive pg_prove, exercise the matrix with a public row.
\if :{?p103_rls_suite}
\else
do $$ begin perform pg_temp.make_users(); end $$;
select * from pg_temp.check_visibility('profiles', 'reader', format('id = %L', pg_temp.id('reader')), '*');
select * from finish();
rollback;
\endif
