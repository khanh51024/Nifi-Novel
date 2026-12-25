begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('p702', 'author', 'Translation profiles');
  perform pg_temp.make_novel('p702-other', 'author', 'Second novel');
  perform pg_temp.make_novel('p702-hidden', 'author', 'Hidden novel');
  update public.novels set author_hidden = true where id = pg_temp.id('p702-hidden');
end $$;

create temp table p702_original as
select private.glossary_fingerprint(pg_temp.id('p702')) as fingerprint;

select is(pg_temp.rpc($$select api.get_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false)$$),
  null::text, 'a visible novel can have no profile');
select pg_temp.rpc_lives($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false, 0,
    'Văn phong cổ', true, true, '[{"source":"Mana","target":"Ma lực"},{"source":"Core","target":"Lõi"}]')
$$, 'a reader can create a profile');
create temp table p702_first as
select version from public.translation_profiles where (user_id, novel_id) = (pg_temp.id('reader'), pg_temp.id('p702'));
grant select on p702_first to service_role;

select pg_temp.rpc_is($$
  select api.get_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false) #>> '{terms,1,target}'
$$, 'Ma lực', 'GET returns the saved terms');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1', 'select context from public.translation_profiles'),
  'Văn phong cổ', 'the owner reads the profile via RLS');
select is(pg_temp.query_as('authenticated', 'reader', 'aal1', 'select count(*) from public.translation_profile_terms'),
  '2', 'the owner reads the terms via RLS');
select is(pg_temp.query_as('authenticated', 'author', 'aal1', 'select count(*) from public.translation_profiles'),
  '0', 'the novel author cannot read the reader profile');
select is(pg_temp.query_as('authenticated', 'moderator', 'aal2', 'select count(*) from public.translation_profile_terms'),
  '0', 'staff cannot read another account''s terms');
select throws_ok($$select pg_temp.query_as('anon', null, null, 'select count(*) from public.translation_profiles')$$,
  '42501', null, 'anonymous requests cannot read profiles');
select throws_ok($$select pg_temp.query_as('anon', null, null, 'select count(*) from public.translation_profile_terms')$$,
  '42501', null, 'anonymous requests cannot read terms');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1', 'delete from public.translation_profiles')$$,
  '42501', null, 'the owner cannot write via Data API');
select throws_ok($$select pg_temp.query_as('authenticated', 'reader', 'aal1', 'update public.translation_profile_terms set target = ''Khác''')$$,
  '42501', null, 'the owner cannot write terms via Data API');
select pg_temp.rpc_throws($$
  select api.get_translation_profile(pg_temp.id('banned'), pg_temp.id('p702'), false)
$$, 'PT403', 'GET rejects banned users');
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('banned'), pg_temp.id('p702'), false, 0, '', true, true, '[]')
$$, 'PT403', 'PUT rejects banned users');
select pg_temp.rpc_throws($$
  select api.delete_translation_profile(pg_temp.id('banned'), pg_temp.id('p702'), false)
$$, 'PT403', 'DELETE rejects banned users');
select pg_temp.rpc_throws($$
  select api.get_translation_profile(pg_temp.id('reader'), pg_temp.id('p702-hidden'), false)
$$, 'PT404', 'GET rejects a hidden novel for an ordinary reader');
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702-hidden'), false, 0, '', true, true, '[]')
$$, 'PT404', 'PUT rejects a hidden novel for an ordinary reader');
insert into public.translation_profiles (user_id, novel_id, context, enabled)
values (pg_temp.id('reader'), pg_temp.id('p702-hidden'), 'Cũ', true), (pg_temp.id('author'), pg_temp.id('p702-hidden'), 'Cũ', true);
select pg_temp.rpc_lives($$
  select api.delete_translation_profile(pg_temp.id('reader'), pg_temp.id('p702-hidden'), false)
$$, 'a reader can delete their own profile after the novel is hidden');
select is((select array_agg(user_id) from public.translation_profiles where novel_id = pg_temp.id('p702-hidden')),
  array[pg_temp.id('author')], 'DELETE on a hidden novel removes only the caller''s profile');
delete from public.translation_profiles where novel_id = pg_temp.id('p702-hidden');
select pg_temp.rpc_is($$
  select api.get_translation_profile(pg_temp.id('author'), pg_temp.id('p702-hidden'), false) is null
$$, 'true', 'the owner can open a novel visible to them');

select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false, 0, '', false, false, '[]')
$$, 'PT409', 'a create request cannot overwrite a saved profile');
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false, (select version from p702_first),
    'Thay đổi', true, true, jsonb_build_array(jsonb_build_object('source', ' É ', 'target', 'Một'),
      jsonb_build_object('source', U&'e\0301', 'target', 'Hai')))
$$, 'PT400', 'normalized duplicates are rejected');
select pg_temp.rpc_is($$
  select api.get_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false)->>'context'
$$, 'Văn phong cổ', 'failed replacement rolls back edits to the profile');
select pg_temp.rpc_is($$
  select jsonb_array_length(api.get_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false)->'terms')
$$, '2', 'failed replacement rolls back edits to terms');

select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false,
    (select version from p702_first), repeat('漢', 2001), true, true, '[]')
$$, 'PT400', 'context length is enforced by the RPC');
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false,
    (select version from p702_first), '', true, true,
    (select jsonb_agg(jsonb_build_object('source', i::text, 'target', 'Dịch')) from generate_series(1, 301) i))
$$, 'PT400', 'the default cap rejects a 301st term');

insert into public.app_config(key, value) values
  ('translation_profile.max_terms_per_novel', '1'), ('translation_profile.max_novels_per_user', '1')
on conflict (key) do update set value = excluded.value;
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false, (select version from p702_first),
    '', true, true, '[{"source":"A","target":"Một"},{"source":"B","target":"Hai"}]')
$$, 'PT400', 'the term cap is configurable');
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702-other'), false, 0, '', true, true, '[]')
$$, 'PT400', 'the novel cap is configurable');
select pg_temp.rpc_is($$
  select jsonb_array_length(api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false,
    (select version from p702_first), '', false, false, '[{"source":"Shield","target":"Khiên"}]')->'terms')
$$, '1', 'the existing profile can be replaced at the novel cap');
select pg_temp.rpc_is($$
  select api.get_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false) #>> '{terms,0,source}'
$$, 'Shield', 'replacement removes the old terms');
select pg_temp.rpc_throws($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false, (select version from p702_first),
    '', true, true, '[]')
$$, 'PT409', 'a stale update is rejected');
select is(private.glossary_fingerprint(pg_temp.id('p702')), (select fingerprint from p702_original),
  'private profiles and edits do not change the shared glossary fingerprint');

select pg_temp.rpc_lives($$
  select api.delete_translation_profile(pg_temp.id('author'), pg_temp.id('p702'), false)
$$, 'a different actor can only delete their own profile');
select is((select count(*) from public.translation_profiles), 1::bigint, 'the reader profile is still present');
select pg_temp.rpc_lives($$
  select api.delete_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false)
$$, 'the reader can delete the profile');
select is((select count(*) from public.translation_profile_terms), 0::bigint, 'the profile deletion cascades to its terms');
select pg_temp.rpc_is($$
  select (api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p702'), false, 0, '', true, true, '[]')
    ->>'version')::integer > (select version from p702_first)
$$, 'true', 'a recreated profile receives a fresh version');

insert into public.app_config(key, value) values
  ('rate.translation_profile_read_per_minute', '1'), ('rate.translation_profile_write_per_minute', '1')
on conflict (key) do update set value = excluded.value;
select pg_temp.rpc_lives($$
  select api.get_translation_profile(pg_temp.id('moderator'), pg_temp.id('p702'), false)
$$, 'the read rate limiter accepts a first call');
select pg_temp.rpc_throws($$
  select api.get_translation_profile(pg_temp.id('moderator'), pg_temp.id('p702'), false)
$$, 'PT429', 'the read rate limit rejects subsequent calls');
select pg_temp.rpc_lives($$
  select api.put_translation_profile(pg_temp.id('moderator'), pg_temp.id('p702'), false, 0, '', true, true, '[]')
$$, 'the write rate limiter is independent of GET');
select pg_temp.rpc_throws($$
  select api.delete_translation_profile(pg_temp.id('moderator'), pg_temp.id('p702'), false)
$$, 'PT429', 'DELETE shares the write rate limit with PUT');

select * from finish();
rollback;
