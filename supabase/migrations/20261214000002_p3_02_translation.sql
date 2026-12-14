alter table public.chapter_translations add column lease_token uuid,
  add column pending_segments jsonb not null default '{}' check (jsonb_typeof(pending_segments) = 'object');

-- Privileged access follows the same maturity and aal2 rules as catalog reads.
create function private.translation_novel_visible(p_novel public.novels, p_actor uuid, p_staff_session boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select (p_novel.uploader_id = p_actor) is true
    or (p_staff_session is true and private.is_staff(p_actor))
    or (private.novel_public(p_novel.id) and (not p_novel.is_mature or exists (
      select 1 from public.user_settings where user_id = p_actor and show_mature)))
$$;

create function private.translation_chapter_visible(p_chapter public.chapters, p_novel public.novels,
  p_actor uuid, p_staff_session boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_chapter.id is not null and p_chapter.deleted_at is null and p_novel.deleted_at is null
    and private.translation_novel_visible(p_novel, p_actor, p_staff_session)
    and (p_chapter.moderation_status = 'approved' or (p_novel.uploader_id = p_actor) is true
      or (p_staff_session is true and private.is_staff(p_actor)))
$$;

create function api.translation_source(p_actor uuid, p_chapter uuid, p_staff_session boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('novelId', n.id, 'language', n.source_lang, 'sourceHash', c.content_hash,
    'title', c.title, 'content', c.content)
  from public.chapters c join public.novels n on n.id = c.novel_id
  where c.id = p_chapter and private.translation_chapter_visible(c, n, p_actor, p_staff_session)
$$;

create function api.translation_glossary(p_novel uuid, p_actor uuid, p_staff_session boolean, p_known text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('fingerprint', f.fingerprint, 'terms', case when f.fingerprint = p_known then null
    else coalesce((select jsonb_agg(jsonb_build_object('source', t.source_term, 'target', t.target_term,
                       'aliases', t.aliases, 'scope', g.scope, 'priority', t.priority) order by t.id)
      from public.glossaries g join public.glossary_terms t on t.glossary_id = g.id
      where t.status = 'approved' and ((g.scope = 'novel' and g.novel_id = n.id)
        or (g.source_lang = n.source_lang and (g.scope = 'global' or (g.scope = 'genre' and g.genre_id in (
          select ng.genre_id from public.novel_genres ng where ng.novel_id = n.id)))))), '[]'::jsonb) end)
  from public.novels n cross join lateral (select private.glossary_fingerprint(n.id) as fingerprint) f
  where n.id = p_novel and n.deleted_at is null and private.translation_novel_visible(n, p_actor, p_staff_session)
$$;

create function private.translation_state(t public.chapter_translations, p_hash bytea, p_fingerprint text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'paragraphs', t.paragraphs,
    'totalParagraphs', t.total_paragraphs, 'status', t.status,
    'isSourceOutdated', t.source_hash <> p_hash,
    'isStale', t.source_hash <> p_hash or t.glossary_fingerprint <> p_fingerprint,
    'leaseActive', coalesce(t.status = 'processing' and t.lease_until > now(), false),
    'retryAfter', case when t.status = 'processing' and t.lease_until > now()
      then ceil(extract(epoch from t.lease_until - now())) end)
$$;

create function api.translation_state(p_translation uuid, p_actor uuid, p_staff_session boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.translation_state(t, c.content_hash, private.glossary_fingerprint(n.id))
  from public.chapter_translations t join public.chapters c on c.id = t.chapter_id
  join public.novels n on n.id = c.novel_id
  where t.id = p_translation and t.status <> 'superseded'
    and private.translation_chapter_visible(c, n, p_actor, p_staff_session)
$$;

create function private.translation_next_index(t public.chapter_translations)
returns int language sql immutable set search_path = '' as $$
  select coalesce(min(i), t.total_paragraphs) from generate_series(0, t.total_paragraphs - 1) i
  where not t.paragraphs ? i::text
$$;

-- Lock the chapter before inspecting its translations, including when there is no processing row yet.
create function api.start_translation(p_actor uuid, p_chapter uuid, p_total_paragraphs int, p_force boolean,
  p_source_hash bytea, p_translation_id uuid, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.chapters; n public.novels; t public.chapter_translations; v_fp text;
  v_status text := 'resumed'; v_token uuid;
  v_lease interval := make_interval(secs => private.config_int('ai.translate_lease_seconds', 120));
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into c from public.chapters where id = p_chapter for update;
  select * into n from public.novels where id = c.novel_id;
  if not private.translation_chapter_visible(c, n, p_actor, p_staff_session) then
    perform private.raise('PT404', 'Không tìm thấy chương');
  end if;
  if n.source_lang = 'vi' or p_total_paragraphs is null or p_total_paragraphs < 1 then
    perform private.raise('PT400', 'Chương không có nội dung cần dịch');
  end if;
  if p_source_hash is not null and p_source_hash <> c.content_hash then
    perform private.raise('PT409', 'Nội dung chương đã thay đổi');
  end if;
  if p_force and n.uploader_id <> p_actor and not (p_staff_session is true and private.is_staff(p_actor)) then
    perform private.raise('PT403', 'Chỉ chủ truyện hoặc KD được yêu cầu dịch lại');
  end if;
  if p_translation_id is not null and not exists (select 1 from public.chapter_translations
    where id = p_translation_id and chapter_id = p_chapter) then
    perform private.raise('PT404', 'Không tìm thấy bản dịch');
  end if;
  v_fp := private.glossary_fingerprint(n.id);

  select * into t from public.chapter_translations where chapter_id = p_chapter
    and is_canonical and source_hash = c.content_hash
    and (not p_force or id = p_translation_id) and (p_translation_id is null or id = p_translation_id);
  if found then
    return jsonb_build_object('status', 'cached', 'translationId', t.id, 'stale', t.glossary_fingerprint <> v_fp,
      'state', private.translation_state(t, c.content_hash, v_fp), 'nextIndex', private.translation_next_index(t));
  end if;

  select * into t from public.chapter_translations where chapter_id = p_chapter and status = 'processing' for update;
  if found and (t.source_hash <> c.content_hash or (p_source_hash is not null and t.total_paragraphs <> p_total_paragraphs)) then
    perform api.fail_translation(t.id);
    t := null;
  end if;
  if t.id is not null and t.lease_until > now() then
    return jsonb_build_object('status', 'busy', 'translationId', t.id,
      'retryAfter', ceil(extract(epoch from t.lease_until - now())),
      'state', private.translation_state(t, c.content_hash, v_fp), 'nextIndex', private.translation_next_index(t));
  end if;

  if not private.check_rate_limit('translate:' || p_actor, 10, 60) then
    raise sqlstate 'PT429' using message = 'Thao tác quá nhanh, vui lòng thử lại sau', detail = 'TRANSLATION_RATE';
  end if;
  if t.id is null then
    select * into t from public.chapter_translations
      where chapter_id = p_chapter and status = 'failed' and source_hash = c.content_hash
        and (not p_force or id = p_translation_id)
        and (p_source_hash is null or total_paragraphs = p_total_paragraphs)
      order by (id = p_translation_id) desc nulls last, created_at desc, id limit 1 for update;
  end if;
  -- A retry against a completed/replaced ID should follow the current canonical version.
  if t.id is null and p_translation_id is not null then
    select * into t from public.chapter_translations where chapter_id = p_chapter
      and is_canonical and source_hash = c.content_hash;
    if found then
      return jsonb_build_object('status', 'cached', 'translationId', t.id, 'stale', t.glossary_fingerprint <> v_fp,
        'state', private.translation_state(t, c.content_hash, v_fp), 'nextIndex', private.translation_next_index(t));
    end if;
  end if;
  if p_source_hash is not null then v_token := gen_random_uuid(); end if;
  if t.id is not null then
    update public.chapter_translations set status = 'processing', lease_until = now() + v_lease, lease_token = v_token
      where id = t.id returning * into t;
  else
    if p_force and not private.check_rate_limit('retranslate:' || p_actor,
      private.config_int('rate.retranslate_per_day', 50), 86400) then
      raise sqlstate 'PT429' using message = 'Đã hết lượt dịch lại hôm nay', detail = 'TRANSLATION_RATE';
    end if;
    insert into public.chapter_translations (chapter_id, source_hash, glossary_fingerprint, total_paragraphs,
      requested_by, lease_until, lease_token)
    values (p_chapter, c.content_hash, v_fp, p_total_paragraphs, p_actor, now() + v_lease, v_token)
    returning * into t;
    if not private.charge_translation_quota(p_actor, p_chapter, c.char_count, t.id) then
      raise sqlstate 'PT429' using message = 'Đã hết hạn mức dịch hôm nay', detail = 'TRANSLATION_QUOTA';
    end if;
    v_status := 'started';
  end if;
  return jsonb_build_object('status', v_status, 'translationId', t.id, 'nextIndex', private.translation_next_index(t),
    'leaseToken', t.lease_token, 'fragments', t.pending_segments, 'state', private.translation_state(t, c.content_hash, v_fp));
end $$;

-- The legacy signature has no verified staff session.
create or replace function api.start_translation(p_actor uuid, p_chapter uuid, p_total_paragraphs int,
  p_force boolean default false)
returns jsonb language sql security definer set search_path = '' as $$
  select api.start_translation(p_actor, p_chapter, p_total_paragraphs, p_force, null, null, false)
$$;

create function api.save_translation_chunk(p_actor uuid, p_translation uuid, p_paragraphs jsonb,
  p_title text, p_provider public.ai_provider, p_model text, p_lease_token uuid, p_staff_session boolean, p_segments jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.chapters; n public.novels; t public.chapter_translations;
begin
  perform private.assert_active(p_actor);
  select * into c from public.chapters where id = (select chapter_id from public.chapter_translations
    where id = p_translation) for update;
  select * into n from public.novels where id = c.novel_id;
  select * into t from public.chapter_translations where id = p_translation for update;
  if t.id is null or t.status <> 'processing' or t.lease_until is null or t.lease_until <= now() or p_lease_token is null
    or t.lease_token is distinct from p_lease_token or t.source_hash <> c.content_hash
    or not private.translation_chapter_visible(c, n, p_actor, p_staff_session) then
    perform private.raise('PT409', 'Bản dịch hoặc khóa đã thay đổi');
  end if;
  -- Sentence fragments stay private until the complete source paragraph can be committed at its original index.
  if p_segments is not null or t.pending_segments <> '{}'::jsonb then
    update public.chapter_translations set pending_segments =
      (t.pending_segments - array(select jsonb_object_keys(p_paragraphs))) || coalesce(p_segments, '{}'::jsonb)
    where id = p_translation;
  end if;
  return api.save_translation_chunk(p_actor, p_translation, p_paragraphs, p_title, p_provider, p_model);
end $$;

create function api.fail_translation(p_actor uuid, p_translation uuid, p_lease_token uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform 1 from public.chapter_translations where id = p_translation and status = 'processing'
    and lease_token = p_lease_token and lease_until > now() for update;
  if found then perform api.fail_translation(p_translation); end if;
end $$;

create function api.release_translation_lease(p_actor uuid, p_translation uuid, p_lease_token uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  update public.chapter_translations set lease_until = now(), lease_token = null
  where id = p_translation and status = 'processing' and lease_token = p_lease_token;
end $$;

-- A concurrent resume must not lose its new lease to the periodic cleanup.
create or replace function private.job_expire_translation_leases() returns int
language plpgsql security definer set search_path = '' as $$
declare t record; n int := 0;
begin
  for t in select id from public.chapter_translations
      where status = 'processing' and lease_until < now() - interval '10 minutes' for update skip locked loop
    perform api.fail_translation(t.id);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.translation_novel_visible(public.novels, uuid, boolean),
  private.translation_chapter_visible(public.chapters, public.novels, uuid, boolean),
  private.translation_state(public.chapter_translations, bytea, text),
  private.translation_next_index(public.chapter_translations) from public, anon, authenticated;

revoke all on function api.translation_source(uuid, uuid, boolean), api.translation_glossary(uuid, uuid, boolean, text),
  api.translation_state(uuid, uuid, boolean), api.start_translation(uuid, uuid, int, boolean, bytea, uuid, boolean),
  api.save_translation_chunk(uuid, uuid, jsonb, text, public.ai_provider, text, uuid, boolean, jsonb),
  api.fail_translation(uuid, uuid, uuid), api.release_translation_lease(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function api.translation_source(uuid, uuid, boolean), api.translation_glossary(uuid, uuid, boolean, text),
  api.translation_state(uuid, uuid, boolean), api.start_translation(uuid, uuid, int, boolean, bytea, uuid, boolean),
  api.save_translation_chunk(uuid, uuid, jsonb, text, public.ai_provider, text, uuid, boolean, jsonb),
  api.fail_translation(uuid, uuid, uuid), api.release_translation_lease(uuid, uuid, uuid) to service_role;

-- Distinguish the site-wide cap under the same lock that protects the charge.
create or replace function private.charge_translation_quota(
  p_user uuid, p_chapter uuid, p_units int, p_translation uuid) returns boolean
language plpgsql security definer set search_path = '' as
$$
declare
  v_day     date := private.vn_today();
  v_limit   int  := private.role_limit(p_user, 'quota.translate_chars', 300000);
  v_budget  bigint := private.config_int('ai.daily_budget_chars', 20000000);
  v_reserve int  := private.config_int('ai.moderation_reserve_pct', 20);
  v_used    int;
  v_global  bigint;
begin
  -- Đã trừ cho chương này hôm nay: không trừ lại (dịch tiếp, gọi nhiều lần).
  if exists (select 1 from private.ai_quota_charges
             where user_id = p_user and chapter_id = p_chapter and day = v_day) then
    return true;
  end if;
  if p_units > v_limit then return false; end if;               -- sửa lỗi T1

  insert into private.ai_quota_daily (user_id, feature, day, used) values (p_user, 'translate', v_day, 0)
  on conflict do nothing;
  select used into v_used from private.ai_quota_daily
   where user_id = p_user and feature = 'translate' and day = v_day for update;
  if v_used + p_units > v_limit then return false; end if;

  insert into private.ai_budget_daily (day, feature, units) values (v_day, 'translate', 0) on conflict do nothing;
  select units into v_global from private.ai_budget_daily where day = v_day and feature = 'translate' for update;
  if v_global + p_units > v_budget * (100 - v_reserve) / 100 then
    raise sqlstate 'PT429' using message = 'Đã hết trần dịch toàn hệ thống hôm nay', detail = 'AI_DAILY_BUDGET';
  end if;

  update private.ai_quota_daily set used = used + p_units
   where user_id = p_user and feature = 'translate' and day = v_day;
  update private.ai_budget_daily set units = units + p_units where day = v_day and feature = 'translate';
  insert into private.ai_quota_charges (user_id, chapter_id, day, units, translation_id)
  values (p_user, p_chapter, v_day, p_units, p_translation);
  return true;
end $$;

-- Report remaining minute capacity after a successful reservation.
create or replace function api.ai_reserve_capacity(p_provider public.ai_provider, p_tokens int)
returns jsonb language plpgsql security definer set search_path = '' as
$$
declare
  cfg   jsonb := coalesce((select value from public.app_config where key = 'ai.limits.' || p_provider::text), '{}');
  v_rpm int := coalesce((cfg->>'rpm')::int, 0);
  v_tpm int := coalesce((cfg->>'tpm')::int, 0);
  v_rpd int := coalesce((cfg->>'rpd')::int, 0);
  v_day timestamptz := (date_trunc('day', now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles';
  k     text := 'ai:' || p_provider::text;
  e_rpm real := 0; w_rpm timestamptz; e_tpm real := 0; w_tpm timestamptz; v_used int := 0;
begin
  if p_tokens is null or p_tokens < 0 or p_tokens > 2000000 then perform private.raise('PT400', 'Số token không hợp lệ'); end if;
  if v_rpd > 0 then
    insert into private.rate_limit as r (key, window_start, hits) values (k || ':rpd', v_day, 0)
    on conflict (key, window_start) do update set hits = r.hits returning hits into v_used;
    if v_used + 1 > v_rpd then
      return jsonb_build_object('ok', false, 'reason', 'rpd',
        'retryAfter', ceil(extract(epoch from v_day + interval '1 day' - now())));
    end if;
  end if;
  if v_rpm > 0 then select est, win_start into e_rpm, w_rpm from private.rl_estimate(k || ':rpm', 60); end if;
  if v_tpm > 0 then select est, win_start into e_tpm, w_tpm from private.rl_estimate(k || ':tpm', 60); end if;
  if (v_rpm > 0 and e_rpm + 1 > v_rpm) or (v_tpm > 0 and e_tpm + p_tokens > v_tpm) then
    return jsonb_build_object('ok', false, 'reason', case when v_rpm > 0 and e_rpm + 1 > v_rpm then 'rpm' else 'tpm' end,
                              'retryAfter', 60 - floor(extract(epoch from now())::numeric % 60));
  end if;
  if v_rpd > 0 then update private.rate_limit set hits = hits + 1 where key = k || ':rpd' and window_start = v_day; end if;
  if v_rpm > 0 then update private.rate_limit set hits = hits + 1 where key = k || ':rpm' and window_start = w_rpm; end if;
  if v_tpm > 0 then update private.rate_limit set hits = hits + p_tokens where key = k || ':tpm' and window_start = w_tpm; end if;
  return jsonb_build_object('ok', true, 'minuteRemaining', greatest(0, least(
    case when v_rpm > 0 then 1 - (e_rpm + 1) / v_rpm else 1 end,
    case when v_tpm > 0 then 1 - (e_tpm + p_tokens) / v_tpm else 1 end
  )));
end $$;
