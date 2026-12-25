create table public.private_translations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  source_hash bytea not null,
  source_title text not null,
  profile_version integer not null check (profile_version > 0),
  fingerprint text not null,
  status public.translation_status not null default 'processing' check (status <> 'superseded'),
  title text,
  paragraphs jsonb not null default '{}' check (jsonb_typeof(paragraphs) = 'object'),
  total_paragraphs integer not null check (total_paragraphs > 0),
  pending_segments jsonb not null default '{}' check (jsonb_typeof(pending_segments) = 'object'),
  lease_until timestamptz,
  lease_token uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, chapter_id)
);

create index private_translations_chapter_idx on public.private_translations (chapter_id);
create index private_translations_expiry_idx on public.private_translations (expires_at);

-- Count new jobs even when a reader deletes or replaces a translation on the same day.
create table private.private_translation_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  chapters integer not null check (chapters > 0),
  primary key (user_id, day)
);
create index private_translation_daily_day_idx on private.private_translation_daily (day);
revoke all on private.private_translation_daily from public, anon, authenticated, service_role;

insert into public.app_config (key, value, is_public)
values ('feature.private_translation', 'true', false),
  ('private_translation.max_chapters_per_day', '20', false),
  ('private_translation.max_per_user', '100', false),
  ('private_translation.retention_days', '30', false)
on conflict (key) do nothing;

create function private.private_translation_enabled()
returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from public.app_config where key = 'feature.private_translation' and value = 'false'::jsonb)
$$;

create function private.private_translation_readable(p_chapter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.private_translation_enabled() and exists (
    select 1 from public.chapters c
    join public.novels n on n.id = c.novel_id
    join public.profiles p on p.id = (select auth.uid())
    where c.id = p_chapter and (p.banned_until is null or p.banned_until <= now())
      and private.translation_chapter_visible(c, n, p.id, (select private.is_staff_session()))
  )
$$;

alter table public.private_translations enable row level security;
create policy private_translations_read_own on public.private_translations for select to authenticated
  using (user_id = (select auth.uid()) and expires_at > now() and private.private_translation_readable(chapter_id));
revoke all on public.private_translations from public, anon, authenticated, service_role;
grant select (id, user_id, chapter_id, source_hash, profile_version, fingerprint, status, title, paragraphs,
  total_paragraphs, created_at, expires_at) on public.private_translations to authenticated;
revoke all on function private.private_translation_readable(uuid) from public, anon, authenticated, service_role;
grant execute on function private.private_translation_readable(uuid) to authenticated;

-- Reserve from the same character counters as shared translations, regardless of whether
-- the reader already paid for a shared translation of this chapter.
create function private.debit_translation_budget(p_user uuid, p_day date, p_units int)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_limit int := private.role_limit(p_user, 'quota.translate_chars', 300000);
  v_budget bigint := private.config_int('ai.daily_budget_chars', 20000000);
  v_reserve int := private.config_int('ai.moderation_reserve_pct', 20);
  v_used int;
  v_global bigint;
begin
  if p_units > v_limit then return false; end if;

  insert into private.ai_quota_daily (user_id, feature, day, used) values (p_user, 'translate', p_day, 0)
  on conflict do nothing;
  select used into v_used from private.ai_quota_daily
    where user_id = p_user and feature = 'translate' and day = p_day for update;
  if v_used::bigint + p_units > v_limit then return false; end if;

  insert into private.ai_budget_daily (day, feature, units) values (p_day, 'translate', 0)
  on conflict do nothing;
  select units into v_global from private.ai_budget_daily where day = p_day and feature = 'translate' for update;
  if v_global + p_units > v_budget * (100 - v_reserve) / 100 then
    raise sqlstate 'PT429' using message = 'Đã hết trần dịch toàn hệ thống hôm nay', detail = 'AI_DAILY_BUDGET';
  end if;

  update private.ai_quota_daily set used = used + p_units
    where user_id = p_user and feature = 'translate' and day = p_day;
  update private.ai_budget_daily set units = units + p_units where day = p_day and feature = 'translate';
  return true;
end $$;

create or replace function private.charge_translation_quota(
  p_user uuid, p_chapter uuid, p_units int, p_translation uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_day date := private.vn_today();
begin
  if exists (select 1 from private.ai_quota_charges
             where user_id = p_user and chapter_id = p_chapter and day = v_day) then
    return true;
  end if;
  if not private.debit_translation_budget(p_user, v_day, p_units) then return false; end if;
  insert into private.ai_quota_charges (user_id, chapter_id, day, units, translation_id)
  values (p_user, p_chapter, v_day, p_units, p_translation);
  return true;
end $$;

create function private.private_translation_fingerprint(p_novel uuid, p_use_shared boolean)
returns text language sql stable set search_path = '' as $$
  select case when p_use_shared then private.glossary_fingerprint(p_novel) else '' end
$$;

create function private.private_translation_expiry()
returns timestamptz language sql stable set search_path = '' as $$
  select now() + make_interval(days => greatest(1, private.config_int('private_translation.retention_days', 30)))
$$;

create function private.private_translation_state(t public.private_translations, c public.chapters,
  p_version integer, p_fingerprint text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'paragraphs', t.paragraphs,
    'totalParagraphs', t.total_paragraphs, 'status', t.status, 'expiresAt', t.expires_at,
    'isSourceOutdated', (t.source_hash, t.source_title) is distinct from (c.content_hash, c.title),
    'isStale', (t.source_hash, t.source_title, t.profile_version, t.fingerprint)
      is distinct from (c.content_hash, c.title, p_version, p_fingerprint),
    'leaseActive', coalesce(t.status = 'processing' and t.lease_until > now(), false),
    'retryAfter', case when t.status = 'processing' and t.lease_until > now()
      then ceil(extract(epoch from t.lease_until - now())) end)
$$;

create function private.private_translation_next_index(t public.private_translations)
returns integer language sql immutable set search_path = '' as $$
  select coalesce(min(i), t.total_paragraphs) from generate_series(0, t.total_paragraphs - 1) i
    where not t.paragraphs ? i::text
$$;

create function api.start_private_translation(p_actor uuid, p_chapter uuid, p_total_paragraphs integer,
  p_force boolean, p_source_hash bytea, p_translation_id uuid, p_staff_session boolean, p_source_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.chapters;
  n public.novels;
  t public.private_translations;
  v_profile public.translation_profiles;
  v_fingerprint text;
  v_state jsonb;
  v_status text;
  v_day date := private.vn_today();
  v_daily_cap int := private.config_int('private_translation.max_chapters_per_day', 20);
  v_storage_cap int := private.config_int('private_translation.max_per_user', 100);
  v_expiry timestamptz := private.private_translation_expiry();
  v_lease interval := make_interval(secs => private.config_int('ai.translate_lease_seconds', 120));
begin
  perform private.assert_active(p_actor);
  if not private.private_translation_enabled() then
    perform private.raise('PT403', 'Tính năng dịch riêng đã tắt');
  end if;
  perform private.enforce_rate_limit('private_translation:start:' || p_actor,
    private.config_int('rate.private_translation_start_per_minute', 10), 60);
  perform pg_advisory_xact_lock(hashtextextended('private_translation:' || p_actor, 0));

  select * into c from public.chapters where id = p_chapter for share;
  select * into n from public.novels where id = c.novel_id;
  if not private.translation_chapter_visible(c, n, p_actor, p_staff_session) then
    perform private.raise('PT404', 'Không tìm thấy chương');
  end if;
  if n.source_lang = 'vi' or c.char_count < 1 or p_total_paragraphs is null or p_total_paragraphs < 1
      or p_total_paragraphs > c.char_count or p_force is null then
    perform private.raise('PT400', 'Chương không có nội dung cần dịch');
  end if;
  if (p_source_hash, p_source_title) is distinct from (c.content_hash, c.title) then
    perform private.raise('PT409', 'Nội dung chương đã thay đổi');
  end if;

  select * into v_profile from public.translation_profiles
    where user_id = p_actor and novel_id = n.id for share;
  if v_profile.enabled is distinct from true then
    perform private.raise('PT403', 'Chưa bật hồ sơ dịch');
  end if;
  v_fingerprint := private.private_translation_fingerprint(n.id, v_profile.use_shared_glossary);

  select * into t from public.private_translations where user_id = p_actor and chapter_id = p_chapter for update;
  if p_translation_id is not null and (t.id is distinct from p_translation_id or t.expires_at <= now()) then
    perform private.raise('PT404', 'Không tìm thấy bản dịch riêng');
  end if;
  if t.expires_at <= now() then
    delete from public.private_translations where id = t.id;
    t := null;
  end if;
  if t.id is not null then
    v_state := private.private_translation_state(t, c, v_profile.version, v_fingerprint);
    if (v_state->>'isStale')::boolean then
      if not p_force then v_status := 'cached'; end if;
    elsif (v_state->>'leaseActive')::boolean then
      v_status := 'busy';
    elsif t.status = 'done' and not p_force then
      v_status := 'cached';
    elsif not p_force and t.total_paragraphs = p_total_paragraphs then
      v_status := 'resumed';
    end if;
    if p_force and p_translation_id is null and v_status is null then
      perform private.raise('PT409', 'Hãy tải lại bản dịch riêng trước khi dịch lại');
    end if;
  end if;

  if v_status in ('cached', 'busy') then
    update public.private_translations set expires_at = v_expiry where id = t.id returning * into t;
  elsif v_status = 'resumed' then
    update public.private_translations set status = 'processing', lease_until = now() + v_lease,
      lease_token = gen_random_uuid(), expires_at = v_expiry
    where id = t.id returning * into t;
  else
    if v_daily_cap <= coalesce((select chapters from private.private_translation_daily
      where user_id = p_actor and day = v_day), 0) or v_storage_cap < 1 then
      raise sqlstate 'PT429' using message = 'Đã hết lượt dịch riêng', detail = 'PRIVATE_TRANSLATION_QUOTA';
    end if;
    if not private.debit_translation_budget(p_actor, v_day, c.char_count) then
      raise sqlstate 'PT429' using message = 'Đã hết hạn mức dịch hôm nay', detail = 'PRIVATE_TRANSLATION_QUOTA';
    end if;
    insert into private.private_translation_daily as d (user_id, day, chapters) values (p_actor, v_day, 1)
      on conflict (user_id, day) do update set chapters = d.chapters + 1;

    delete from public.private_translations where id = t.id;
    -- Evict the oldest copies, retaining space for this one even after a cap decrease.
    delete from public.private_translations old where old.id in (
      select id from public.private_translations where user_id = p_actor
      order by (expires_at <= now()), created_at desc, id desc offset (v_storage_cap - 1)
    );
    insert into public.private_translations (user_id, chapter_id, source_hash, source_title, profile_version,
      fingerprint, total_paragraphs, lease_until, lease_token, expires_at)
    values (p_actor, c.id, c.content_hash, c.title, v_profile.version, v_fingerprint, p_total_paragraphs,
      now() + v_lease, gen_random_uuid(), v_expiry) returning * into t;
    v_status := 'started';
  end if;

  return jsonb_build_object('status', v_status, 'nextIndex', private.private_translation_next_index(t),
    'state', private.private_translation_state(t, c, v_profile.version, v_fingerprint))
    || case when v_status in ('started', 'resumed') then
      jsonb_build_object('leaseToken', t.lease_token, 'fragments', t.pending_segments,
        'profile', private.translation_profile_json(p_actor, n.id))
      else '{}'::jsonb end;
end $$;

create function api.save_private_translation_chunk(p_actor uuid, p_translation uuid, p_lease_token uuid,
  p_staff_session boolean, p_paragraphs jsonb, p_segments jsonb, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.chapters;
  n public.novels;
  t public.private_translations;
  v_profile public.translation_profiles;
  v_next int;
begin
  perform private.assert_active(p_actor);
  if not private.private_translation_enabled() then
    perform private.raise('PT403', 'Tính năng dịch riêng đã tắt');
  end if;
  select * into c from public.chapters where id = (
    select chapter_id from public.private_translations where id = p_translation and user_id = p_actor
  ) for share;
  select * into n from public.novels where id = c.novel_id;
  if not private.translation_chapter_visible(c, n, p_actor, p_staff_session) then
    perform private.raise('PT404', 'Không tìm thấy chương');
  end if;
  select * into v_profile from public.translation_profiles
    where user_id = p_actor and novel_id = n.id for share;
  select * into t from public.private_translations where id = p_translation and user_id = p_actor for update;
  if t.id is null or t.status <> 'processing' or t.lease_until <= now() or t.expires_at <= now()
      or p_lease_token is null or t.lease_token is distinct from p_lease_token
      or (t.source_hash, t.source_title, t.profile_version, t.fingerprint) is distinct from
        (c.content_hash, c.title, v_profile.version, private.private_translation_fingerprint(n.id, v_profile.use_shared_glossary))
      or v_profile.enabled is distinct from true then
    perform private.raise('PT409', 'Bản dịch riêng hoặc khóa đã thay đổi');
  end if;

  if jsonb_typeof(p_paragraphs) is distinct from 'object'
      or (p_segments is not null and jsonb_typeof(p_segments) <> 'object') then
    perform private.raise('PT400', 'Các đoạn dịch không hợp lệ');
  end if;
  if exists (
    select 1 from (
      select key, value, 'string' as kind from jsonb_each(p_paragraphs)
      union all select key, value, 'array' from jsonb_each(p_segments)
    ) entries
    where case when key ~ '^(0|[1-9][0-9]{0,9})$' then key::bigint >= t.total_paragraphs else true end
       or jsonb_typeof(value) is distinct from kind
  ) then
    perform private.raise('PT400', 'Chỉ số hoặc loại đoạn dịch không hợp lệ');
  end if;

  t.paragraphs := t.paragraphs || p_paragraphs;
  v_next := private.private_translation_next_index(t);
  update public.private_translations set paragraphs = t.paragraphs, title = coalesce(p_title, title),
    pending_segments = case when v_next = t.total_paragraphs then '{}'::jsonb
      else (t.pending_segments || coalesce(p_segments, '{}'::jsonb)) - array(select jsonb_object_keys(p_paragraphs)) end,
    status = case when v_next = t.total_paragraphs then 'done'::public.translation_status else t.status end,
    lease_until = case when v_next < t.total_paragraphs
      then now() + make_interval(secs => private.config_int('ai.translate_lease_seconds', 120)) end,
    lease_token = case when v_next < t.total_paragraphs then t.lease_token end
  where id = t.id;
  if v_next = t.total_paragraphs then return jsonb_build_object('status', 'done'); end if;
  return jsonb_build_object('status', 'partial', 'nextIndex', v_next);
end $$;

create function api.close_private_translation_lease(p_actor uuid, p_translation uuid, p_lease_token uuid,
  p_failed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  update public.private_translations set lease_until = null, lease_token = null,
    status = case when p_failed then 'failed'::public.translation_status else status end
  where id = p_translation and user_id = p_actor and status = 'processing' and lease_token = p_lease_token;
end $$;

create function api.get_private_translation(p_actor uuid, p_chapter uuid, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.chapters; n public.novels; t public.private_translations; v_profile public.translation_profiles;
begin
  perform private.assert_active(p_actor);
  if not private.private_translation_enabled() then
    perform private.raise('PT403', 'Tính năng dịch riêng đã tắt');
  end if;
  perform private.enforce_rate_limit('private_translation:read:' || p_actor,
    private.config_int('rate.private_translation_read_per_minute', 60), 60);
  select * into c from public.chapters where id = p_chapter for share;
  select * into n from public.novels where id = c.novel_id;
  if not private.translation_chapter_visible(c, n, p_actor, p_staff_session) then
    perform private.raise('PT404', 'Không tìm thấy chương');
  end if;
  select * into v_profile from public.translation_profiles where user_id = p_actor and novel_id = n.id for share;

  update public.private_translations set expires_at = private.private_translation_expiry()
    where user_id = p_actor and chapter_id = p_chapter and expires_at > now() returning * into t;
  if not found then return null; end if;
  return private.private_translation_state(t, c, case when v_profile.enabled then v_profile.version end,
    private.private_translation_fingerprint(n.id, v_profile.use_shared_glossary));
end $$;

create function api.delete_private_translation(p_actor uuid, p_chapter uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('private_translation:delete:' || p_actor,
    private.config_int('rate.private_translation_delete_per_minute', 20), 60);
  perform pg_advisory_xact_lock(hashtextextended('private_translation:' || p_actor, 0));
  delete from public.private_translations where user_id = p_actor and chapter_id = p_chapter;
  if not found then perform private.raise('PT404', 'Không tìm thấy bản dịch riêng'); end if;
end $$;

revoke all on function private.private_translation_enabled(),
  private.debit_translation_budget(uuid, date, int),
  private.private_translation_fingerprint(uuid, boolean), private.private_translation_expiry(),
  private.private_translation_state(public.private_translations, public.chapters, integer, text),
  private.private_translation_next_index(public.private_translations)
  from public, anon, authenticated, service_role;

revoke all on function
  api.start_private_translation(uuid, uuid, integer, boolean, bytea, uuid, boolean, text),
  api.save_private_translation_chunk(uuid, uuid, uuid, boolean, jsonb, jsonb, text),
  api.close_private_translation_lease(uuid, uuid, uuid, boolean),
  api.get_private_translation(uuid, uuid, boolean), api.delete_private_translation(uuid, uuid)
from public, anon, authenticated;
grant execute on function
  api.start_private_translation(uuid, uuid, integer, boolean, bytea, uuid, boolean, text),
  api.save_private_translation_chunk(uuid, uuid, uuid, boolean, jsonb, jsonb, text),
  api.close_private_translation_lease(uuid, uuid, uuid, boolean),
  api.get_private_translation(uuid, uuid, boolean), api.delete_private_translation(uuid, uuid)
to service_role;

create or replace function private.p5_admin_config_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'quota.translate_chars.reader', 'quota.translate_chars.author',
    'quota.translate_chars.moderator', 'quota.translate_chars.admin',
    'ai.daily_budget_chars', 'ai.moderation_reserve_pct', 'ai.translate_lease_seconds',
    'ai.providers.translate', 'ai.providers.moderate', 'ai.providers.extract',
    'ai.models.gemini', 'ai.models.openrouter', 'ai.models.grok',
    'ai.limits.gemini', 'ai.limits.openrouter', 'ai.limits.grok',
    'ai.timeouts', 'ai.chars_per_token', 'ai.breaker_failures',
    'rate.comment_per_minute', 'rate.comment_per_day', 'rate.submit_per_hour.reader',
    'rate.submit_per_hour.author', 'rate.retranslate_per_day', 'rate.explain_per_minute',
    'rank.trend_half_life_days', 'rank.trend_favorite_weight', 'rank.rating_prior_votes',
    'rank.rating_min_votes', 'rank.similar_top_k', 'rank.coread_min_support',
    'rank.coread_max_items_per_user', 'rank.genre_pool_size',
    'moderation.report_threshold', 'moderation.auto_approve_trust',
    'feature.maintenance', 'feature.giphy', 'feature.private_translation'
  ]::text[]
$$;

create or replace function private.job_cleanup() returns void
language plpgsql security definer set search_path = '' as
$$
declare
  v_cutoff timestamptz := now() - make_interval(days => greatest(7, private.config_int('db.translation_retention_days', 30)));
  v_candidates uuid[];
begin
  delete from private.rate_limit where window_start < now() - interval '2 days';
  delete from private.idempotency_keys where created_at < now() - interval '24 hours';
  delete from public.notifications where read_at is not null and read_at < now() - interval '90 days';
  delete from public.ai_usage where created_at < now() - interval '90 days';
  delete from private.ai_quota_charges where day < private.vn_today() - 7;
  delete from private.ai_quota_daily where day < private.vn_today() - 30;
  -- T6: gợi ý thuật ngữ quá 30 ngày chưa xử lý
  delete from public.glossary_terms where status = 'proposed' and created_at < now() - interval '30 days';

  v_candidates := array(
    select t.id
    from public.chapter_translations t
    where not t.is_canonical
      and t.updated_at < v_cutoff
      and (t.lease_until is null or t.lease_until <= now())
      and (t.status = 'superseded' or (
        t.status = 'failed' and exists (
          select 1 from public.chapter_translations canonical
          where canonical.chapter_id = t.chapter_id and canonical.is_canonical
        )
      ))
      and not exists (
        select 1 from public.translation_feedback f where f.translation_id = t.id and f.status = 'open'
      )
    order by t.updated_at, t.id
    limit 500
    for update of t skip locked
  );

  -- Recheck related rows after locking. A feedback insert can commit between
  -- the candidate query's snapshot and acquisition of the translation lock.
  delete from public.chapter_translations t
  where t.id = any(v_candidates)
    and (t.status = 'superseded' or exists (
      select 1 from public.chapter_translations canonical
      where canonical.chapter_id = t.chapter_id and canonical.is_canonical
    ))
    and not exists (
      select 1 from public.translation_feedback f where f.translation_id = t.id and f.status = 'open'
    );
  delete from private.private_translation_daily where day < private.vn_today() - 7;
  delete from public.private_translations where id in (
    select id from public.private_translations where expires_at <= now()
    order by expires_at, id limit 500 for update skip locked
  );
end $$;
