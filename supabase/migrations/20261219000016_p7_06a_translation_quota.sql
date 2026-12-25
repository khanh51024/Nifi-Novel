-- Share the configured limits and fallbacks between the quota read and both debit paths.
create function private.translation_chars_limit(p_user uuid)
returns int language sql stable set search_path = '' as $$
  select private.role_limit(p_user, 'quota.translate_chars', 300000)
$$;

create function private.private_translation_chapter_limit()
returns int language sql stable set search_path = '' as $$
  select private.config_int('private_translation.max_chapters_per_day', 20)
$$;

revoke all on function private.translation_chars_limit(uuid), private.private_translation_chapter_limit()
  from public, anon, authenticated, service_role;

create or replace function private.debit_translation_budget(p_user uuid, p_day date, p_units int)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_limit int := private.translation_chars_limit(p_user);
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

create or replace function api.start_private_translation(p_actor uuid, p_chapter uuid, p_total_paragraphs integer,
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
  v_daily_cap int := private.private_translation_chapter_limit();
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

create function api.get_translation_quota(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_day date := private.vn_today();
begin
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('translation_quota:read:' || p_actor,
    private.config_int('rate.translation_quota_read_per_minute', 60), 60);

  return jsonb_build_object(
    'charsUsed', coalesce((select used from private.ai_quota_daily
      where user_id = p_actor and feature = 'translate' and day = v_day), 0),
    'charsLimit', private.translation_chars_limit(p_actor),
    'privateChaptersUsed', coalesce((select chapters from private.private_translation_daily
      where user_id = p_actor and day = v_day), 0),
    'privateChaptersLimit', private.private_translation_chapter_limit(),
    'privateTranslationEnabled', private.private_translation_enabled(),
    'resetsAt', (v_day + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh'
  );
end $$;

revoke all on function api.get_translation_quota(uuid) from public, anon, authenticated;
grant execute on function api.get_translation_quota(uuid) to service_role;
