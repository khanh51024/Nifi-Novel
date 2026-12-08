-- §8.12 #1 (DB-T7), #12, #17–20: Auth fixtures and real Postgres roles.
-- pg_prove also discovers this file when it runs recursively.
\if :{?p103_suite}
\else
begin;
set local search_path = public, extensions;
select plan(6);
\endif

create function pg_temp.id(label text) returns uuid
language sql immutable strict as $$
  select md5('nifinovel-p1-03/' || label)::uuid
$$;
grant execute on function pg_temp.id(text) to service_role;

create function pg_temp.make_user(label text, app_role public.app_role default 'reader', banned boolean default false)
returns uuid language plpgsql as $$
declare
  user_id uuid := pg_temp.id(label);
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (user_id, 'p103-' || label || '@example.test', jsonb_build_object('username', 'p103_' || label));
  if app_role <> 'reader' then
    insert into public.user_roles (user_id, role) values (user_id, app_role);
  end if;
  if banned then
    update auth.users set banned_until = now() + interval '1 day' where id = user_id;
  end if;
  return user_id;
end;
$$;

create function pg_temp.make_users() returns void language plpgsql as $$
begin
  perform pg_temp.make_user('reader');
  perform pg_temp.make_user('author', 'author');
  perform pg_temp.make_user('moderator', 'moderator');
  perform pg_temp.make_user('admin', 'admin');
  perform pg_temp.make_user('banned', 'reader', true);
end;
$$;

create function pg_temp.make_novel(
  label text, owner_label text, novel_title text,
  moderation public.moderation_status default 'approved', lang public.lang default 'en'
) returns uuid language sql as $$
  insert into public.novels (id, slug, title, uploader_id, source_lang, moderation_status)
  values (pg_temp.id(label), 'p103-' || label, novel_title, pg_temp.id(owner_label), lang, moderation)
  returning id
$$;

create function pg_temp.make_chapter(
  label text, novel_label text, chapter_number int,
  moderation public.moderation_status default 'approved', body text default 'A short source paragraph.'
) returns uuid language sql as $$
  insert into public.chapters (id, novel_id, number, title, content, moderation_status)
  values (pg_temp.id(label), pg_temp.id(novel_label), chapter_number, label, body, moderation)
  returning id
$$;

-- Execute the query with the same database role and JWT GUC used by PostgREST.
-- Keep pgTAP itself in the original role. Errors roll back the local GUC changes
-- when the enclosing pgTAP assertion catches the exception.
create function pg_temp.query_as(db_role name, actor text, aal text, statement text)
returns text language plpgsql as $$
declare
  previous_role text := current_setting('role');
  previous_claims text := current_setting('request.jwt.claims', true);
  result text;
begin
  perform set_config('request.jwt.claims', jsonb_strip_nulls(
    jsonb_build_object('sub', pg_temp.id(actor), 'role', db_role, 'aal', aal)
  )::text, true);
  perform set_config('role', db_role, true);
  execute statement into result;
  perform set_config('role', previous_role, true);
  perform set_config('request.jwt.claims', coalesce(previous_claims, ''), true);
  return result;
end;
$$;

create function pg_temp.rpc(statement text) returns text language sql as $$
  select pg_temp.query_as('service_role', null, null, statement)
$$;

create function pg_temp.rpc_lives(statement text, description text) returns text language sql as $$
  select lives_ok(format('select pg_temp.rpc(%L)', statement), description)
$$;

create function pg_temp.rpc_throws(statement text, sqlstate text, description text) returns text language sql as $$
  select throws_ok(format('select pg_temp.rpc(%L)', statement), sqlstate, null, description)
$$;

create function pg_temp.rpc_is(statement text, expected text, description text) returns text language sql as $$
  select results_eq(format('select pg_temp.rpc(%L)', statement), array[expected], description)
$$;

\if :{?p103_suite}
\else
do $$ begin perform pg_temp.make_users(); end $$;
select is(pg_temp.query_as('authenticated', 'reader', 'aal1', 'select auth.uid()'), pg_temp.id('reader')::text,
          'fixture exposes sub to RLS');
select is(pg_temp.query_as('authenticated', 'moderator', 'aal2', 'select auth.jwt()->>''aal'''), 'aal2',
          'fixture exposes aal to RLS');
select is(pg_temp.query_as('anon', null, null, 'select current_user'), 'anon', 'fixture changes the database role');
select is(pg_temp.rpc('select current_user'), 'service_role', 'RPC helper runs as service_role');
select ok((select banned_until > now() from public.profiles where id = pg_temp.id('banned')), 'Auth syncs ban to profile');
select is((select count(*) from public.user_roles where user_id = pg_temp.id('author')), 2::bigint,
          'author fixture keeps the default reader role');
select * from finish();
rollback;
\endif
