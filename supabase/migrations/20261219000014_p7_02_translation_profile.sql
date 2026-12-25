-- A version is never reused, including after a profile is deleted and recreated.
create sequence private.translation_profile_version as integer;

create table public.translation_profiles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  novel_id uuid not null references public.novels(id) on delete cascade,
  context text not null check (char_length(context) <= 2000),
  enabled boolean not null,
  use_shared_glossary boolean not null default true,
  version integer not null default nextval('private.translation_profile_version'::regclass) check (version > 0),
  primary key (user_id, novel_id)
);

create index translation_profiles_novel_idx on public.translation_profiles (novel_id);

create table public.translation_profile_terms (
  user_id uuid not null,
  novel_id uuid not null,
  source text not null check (char_length(source) between 1 and 100),
  target text not null check (char_length(target) between 1 and 200 and target ~ '[^[:space:]]'),
  source_normalized text generated always as (
    lower(normalize(regexp_replace(source, '^[[:space:]]+|[[:space:]]+$', '', 'g')))
  ) stored check (source_normalized <> ''),
  primary key (user_id, novel_id, source_normalized),
  foreign key (user_id, novel_id) references public.translation_profiles (user_id, novel_id) on delete cascade
);

alter table public.translation_profiles enable row level security;
alter table public.translation_profile_terms enable row level security;

create policy translation_profiles_read_own on public.translation_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy translation_profile_terms_read_own on public.translation_profile_terms for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.translation_profiles, public.translation_profile_terms from public, anon, authenticated, service_role;
grant select on public.translation_profiles, public.translation_profile_terms to authenticated;
revoke all on sequence private.translation_profile_version from public, anon, authenticated, service_role;

create function private.assert_translation_profile_access(p_actor uuid, p_novel uuid, p_staff_session boolean, p_write boolean)
returns void language plpgsql set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  if p_write then
    perform private.enforce_rate_limit('translation_profile_write:' || p_actor,
      private.config_int('rate.translation_profile_write_per_minute', 20), 60);
  else
    perform private.enforce_rate_limit('translation_profile_read:' || p_actor,
      private.config_int('rate.translation_profile_read_per_minute', 60), 60);
  end if;
  if not exists (
    select 1 from public.novels n where n.id = p_novel and n.deleted_at is null
      and private.translation_novel_visible(n, p_actor, p_staff_session)
  ) then
    perform private.raise('PT404', 'Không tìm thấy truyện');
  end if;
end $$;

create function private.translation_profile_json(p_actor uuid, p_novel uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('novelId', p.novel_id, 'context', p.context, 'enabled', p.enabled,
    'useSharedGlossary', p.use_shared_glossary, 'version', p.version, 'terms', coalesce((
      select jsonb_agg(jsonb_build_object('source', t.source, 'target', t.target) order by t.source_normalized)
      from public.translation_profile_terms t where (t.user_id, t.novel_id) = (p.user_id, p.novel_id)
    ), '[]'::jsonb))
  from public.translation_profiles p where (p.user_id, p.novel_id) = (p_actor, p_novel)
$$;

create function api.get_translation_profile(p_actor uuid, p_novel uuid, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_translation_profile_access(p_actor, p_novel, p_staff_session, false);
  return private.translation_profile_json(p_actor, p_novel);
end $$;

create function api.put_translation_profile(p_actor uuid, p_novel uuid, p_staff_session boolean, p_version integer,
  p_context text, p_enabled boolean, p_use_shared_glossary boolean, p_terms jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_version integer;
begin
  perform private.assert_translation_profile_access(p_actor, p_novel, p_staff_session, true);
  if p_version is null or p_version < 0 or p_context is null or char_length(p_context) > 2000
     or p_enabled is null or p_use_shared_glossary is null or jsonb_typeof(p_terms) is distinct from 'array' then
    perform private.raise('PT400', 'Hồ sơ dịch không hợp lệ');
  end if;
  if jsonb_array_length(p_terms) > private.config_int('translation_profile.max_terms_per_novel', 300) then
    perform private.raise('PT400', 'Vượt giới hạn thuật ngữ riêng cho một truyện');
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_terms) as t(term)
    where case when jsonb_typeof(term) = 'object' then
      jsonb_typeof(term->'source') is distinct from 'string' or jsonb_typeof(term->'target') is distinct from 'string'
        or (term - array['source', 'target']) <> '{}'::jsonb
      else true end
  ) then
    perform private.raise('PT400', 'Thuật ngữ riêng không hợp lệ');
  end if;

  -- Serialize writes per actor, including creates for different novels, before checking the cap and version.
  perform pg_advisory_xact_lock(hashtextextended('translation_profile:' || p_actor, 0));
  select version into v_version from public.translation_profiles where (user_id, novel_id) = (p_actor, p_novel);
  if coalesce(v_version, 0) <> p_version then
    perform private.raise('PT409', 'Hồ sơ đã thay đổi, hãy tải lại');
  end if;
  if v_version is null and (select count(*) from public.translation_profiles where user_id = p_actor)
      >= private.config_int('translation_profile.max_novels_per_user', 100) then
    perform private.raise('PT400', 'Vượt giới hạn truyện có hồ sơ dịch');
  end if;

  insert into public.translation_profiles as p (user_id, novel_id, context, enabled, use_shared_glossary)
  values (p_actor, p_novel, p_context, p_enabled, p_use_shared_glossary)
  on conflict (user_id, novel_id) do update set context = excluded.context, enabled = excluded.enabled,
    use_shared_glossary = excluded.use_shared_glossary, version = excluded.version;

  delete from public.translation_profile_terms where (user_id, novel_id) = (p_actor, p_novel);
  begin
    insert into public.translation_profile_terms (user_id, novel_id, source, target)
      select p_actor, p_novel, term->>'source', term->>'target' from jsonb_array_elements(p_terms) as t(term);
  exception when unique_violation then
    perform private.raise('PT400', 'Thuật ngữ riêng bị trùng');
  end;
  return private.translation_profile_json(p_actor, p_novel);
end $$;

create function api.delete_translation_profile(p_actor uuid, p_novel uuid, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_translation_profile_access(p_actor, p_novel, p_staff_session, true);
  perform pg_advisory_xact_lock(hashtextextended('translation_profile:' || p_actor, 0));
  delete from public.translation_profiles where (user_id, novel_id) = (p_actor, p_novel);
end $$;

revoke all on function api.get_translation_profile(uuid, uuid, boolean),
  api.put_translation_profile(uuid, uuid, boolean, integer, text, boolean, boolean, jsonb),
  api.delete_translation_profile(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function api.get_translation_profile(uuid, uuid, boolean),
  api.put_translation_profile(uuid, uuid, boolean, integer, text, boolean, boolean, jsonb),
  api.delete_translation_profile(uuid, uuid, boolean) to service_role;
