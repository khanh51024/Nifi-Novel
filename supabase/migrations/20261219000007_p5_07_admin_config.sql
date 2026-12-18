-- Reuse the existing config upsert and its row audit behind the P5 staff guard.
alter function api.set_config(uuid, text, jsonb, boolean) set schema private;
revoke execute on function private.set_config(uuid, text, jsonb, boolean) from public, anon, authenticated, service_role;

insert into public.app_config (key, value, is_public)
values ('db.limit_bytes', '500000000', false)
on conflict (key) do nothing;

-- Keep this allowlist in sync with CONFIG_VALUE_SCHEMAS. Deployment settings
-- such as db.limit_bytes are read-only in the admin API.
create function private.p5_admin_config_keys() returns text[]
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
    'feature.maintenance', 'feature.giphy'
  ]::text[]
$$;

create function private.p5_admin_config_json(c public.app_config) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('key', c.key, 'value', c.value, 'isPublic', c.is_public, 'updatedAt', c.updated_at)
$$;

create function api.list_admin_config(p_actor uuid, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name) values (p_actor, 'LIST_CONFIG', 'app_config');
  return (
    select jsonb_build_object('entries', coalesce(jsonb_agg(private.p5_admin_config_json(c) order by c.key), '[]'))
    from public.app_config c where c.key = any(private.p5_admin_config_keys() || array['db.limit_bytes'])
  );
end $$;

create function api.set_config(p_actor uuid, p_key text, p_value jsonb, p_is_public boolean,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_type text;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  -- Tách CASE ra biến: điều kiện IF của PL/pgSQL dừng ở THEN đầu tiên.
  v_type := case
      when p_key like 'feature.%' then 'boolean'
      when p_key like 'ai.providers.%' then 'array'
      when p_key like 'ai.models.%' or p_key like 'ai.limits.%' or p_key in ('ai.timeouts', 'ai.chars_per_token') then 'object'
      else 'number'
    end;
  if p_key is null or not (p_key = any(private.p5_admin_config_keys())) or p_is_public is null
    or jsonb_typeof(p_value) is distinct from v_type then
    perform private.raise('PT400', 'Khóa hoặc giá trị cấu hình không hợp lệ');
  end if;
  perform private.set_config(p_actor, p_key, p_value, p_is_public);
  return (select private.p5_admin_config_json(c) from public.app_config c where c.key = p_key);
end $$;

-- Existing audit trigger records row IDs and before/after data with the verified actor.
create trigger p5_genres_audit after insert or update or delete on public.genres
  for each row execute function private.tg_audit();
create trigger p5_stickers_audit after insert or update or delete on public.stickers
  for each row execute function private.tg_audit();
create trigger p5_banned_terms_audit after insert or update or delete on private.banned_terms
  for each row execute function private.tg_audit();

create function private.p5_admin_genre_json(g public.genres) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'slug', g.slug, 'name', g.name,
    'description', g.description, 'sortOrder', g.sort_order)
$$;

create function api.list_admin_genres(p_actor uuid, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name) values (p_actor, 'LIST_GENRES', 'genres');
  return (
    select coalesce(jsonb_agg(private.p5_admin_genre_json(g) order by g.sort_order, g.id), '[]')
    from public.genres g
  );
end $$;

create function api.save_admin_genre(p_actor uuid, p_id int, p_patch jsonb, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.genres;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch = '{}'::jsonb
    or p_patch - array['slug', 'name', 'description', 'sortOrder'] <> '{}'::jsonb then
    perform private.raise('PT400', 'Thể loại không hợp lệ');
  end if;
  if p_id is null then
    insert into public.genres (slug, name, description, sort_order)
    values (p_patch->>'slug', p_patch->>'name', p_patch->>'description', (p_patch->>'sortOrder')::smallint)
    returning * into v_row;
  else
    update public.genres g set
      slug = coalesce(p_patch->>'slug', g.slug),
      name = coalesce(p_patch->>'name', g.name),
      description = case when p_patch ? 'description' then p_patch->>'description' else g.description end,
      sort_order = coalesce((p_patch->>'sortOrder')::smallint, g.sort_order)
    where g.id = p_id returning * into v_row;
    if not found then perform private.raise('PT404', 'Không tìm thấy thể loại'); end if;
  end if;
  return private.p5_admin_genre_json(v_row);
exception when not_null_violation then
  perform private.raise('PT400', 'Thiếu thông tin thể loại');
end $$;

create function api.delete_admin_genre(p_actor uuid, p_id int, p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  delete from public.genres g where g.id = p_id;
  if not found then perform private.raise('PT404', 'Không tìm thấy thể loại'); end if;
exception when foreign_key_violation then
  perform private.raise('PT409', 'Thể loại đang có truyện hoặc dữ liệu liên quan');
end $$;

create function private.p5_admin_sticker_json(s public.stickers) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'pack', s.pack, 'name', s.name,
    'url', s.storage_path, 'isActive', s.is_active)
$$;

create function api.list_admin_stickers(p_actor uuid, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name) values (p_actor, 'LIST_STICKERS', 'stickers');
  return (
    select coalesce(jsonb_agg(private.p5_admin_sticker_json(s) order by s.pack, s.sort_order, s.id), '[]')
    from public.stickers s
  );
end $$;

create function api.authorize_admin_sticker_upload(p_actor uuid, p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  perform private.enforce_rate_limit('admin_sticker_upload:' || p_actor, 20, 60);
end $$;

create function api.create_admin_sticker(p_actor uuid, p_pack text, p_name text, p_path text,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.stickers;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if p_pack is null or p_name is null or p_path is null
    or p_path !~ '^([a-zA-Z0-9_-]{1,50}|pack-[0-9a-f]{64})/[0-9a-f]{64}\.webp$' then
    perform private.raise('PT400', 'Nhãn dán không hợp lệ');
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'stickers' and o.name = p_path) then
    perform private.raise('PT400', 'Không tìm thấy ảnh nhãn dán');
  end if;
  insert into public.stickers (pack, name, storage_path) values (p_pack, p_name, p_path)
    returning * into v_row;
  return private.p5_admin_sticker_json(v_row);
end $$;

create function api.update_admin_sticker(p_actor uuid, p_id int, p_patch jsonb,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.stickers;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch = '{}'::jsonb
    or p_patch - array['pack', 'name', 'isActive'] <> '{}'::jsonb then
    perform private.raise('PT400', 'Nhãn dán không hợp lệ');
  end if;
  -- An image keeps its URL when only the display fields change.
  update public.stickers s set
    pack = coalesce(p_patch->>'pack', s.pack),
    name = coalesce(p_patch->>'name', s.name),
    is_active = coalesce((p_patch->>'isActive')::boolean, s.is_active)
  where s.id = p_id returning * into v_row;
  if not found then perform private.raise('PT404', 'Không tìm thấy nhãn dán'); end if;
  return private.p5_admin_sticker_json(v_row);
end $$;

-- Serialize new attachments and removal. Existing attachments are never set null.
create function private.p5_check_comment_sticker() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.sticker_id is not null then
    perform 1 from public.stickers s where s.id = new.sticker_id and s.is_active for share;
    if not found then perform private.raise('PT400', 'Nhãn dán không còn khả dụng'); end if;
  end if;
  return new;
end $$;
create trigger p5_check_comment_sticker before insert on public.comments
  for each row execute function private.p5_check_comment_sticker();

create function api.delete_admin_sticker(p_actor uuid, p_id int, p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  perform 1 from public.stickers where id = p_id for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy nhãn dán'); end if;

  if exists (select 1 from public.comments where sticker_id = p_id) then
    update public.stickers set is_active = false where id = p_id;
  else
    delete from public.stickers where id = p_id;
  end if;
end $$;

create function private.p5_banned_term_json(t private.banned_terms) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'term', t.term, 'level', t.severity,
    'matchType', t.match_type, 'createdAt', t.created_at)
$$;

create function api.list_admin_banned_terms(p_actor uuid, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name)
    values (p_actor, 'LIST_BANNED_TERMS', 'banned_terms');
  return (
    select coalesce(jsonb_agg(private.p5_banned_term_json(t) order by t.id), '[]')
    from private.banned_terms t
  );
end $$;

create function api.save_admin_banned_term(p_actor uuid, p_id int, p_term text, p_level text, p_match_type text,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.banned_terms;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if p_term is null or p_level is null then perform private.raise('PT400', 'Từ cấm không hợp lệ'); end if;
  if p_id is null then
    insert into private.banned_terms (term, severity, match_type)
    values (p_term, p_level, coalesce(p_match_type, 'word')) returning * into v_row;
  else
    update private.banned_terms t set term = p_term, severity = p_level,
      match_type = coalesce(p_match_type, t.match_type)
    where t.id = p_id returning * into v_row;
    if not found then perform private.raise('PT404', 'Không tìm thấy từ cấm'); end if;
  end if;
  return private.p5_banned_term_json(v_row);
end $$;

create function api.delete_admin_banned_term(p_actor uuid, p_id int, p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  delete from private.banned_terms where id = p_id;
  if not found then perform private.raise('PT404', 'Không tìm thấy từ cấm'); end if;
end $$;

create function api.authorize_admin_stats(p_actor uuid, p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name) values (p_actor, 'READ_ADMIN_STATS', 'ai_usage');
end $$;

create function api.get_admin_stats(p_actor uuid, p_from date, p_to date, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_days jsonb;
  v_queue jsonb;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) then
    perform private.raise('PT400', 'Khoảng ngày không hợp lệ');
  end if;
  if p_to - p_from not between 0 and 89 then
    perform private.raise('PT400', 'Khoảng thống kê tối đa 90 ngày');
  end if;
  v_start := p_from::timestamp at time zone 'Asia/Ho_Chi_Minh';
  v_end := (p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh';

  with days as (
    select p_from + d as day from generate_series(0, p_to - p_from) d
  ), novel_counts as (
    select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as day, count(*) as total
    from public.novels where created_at >= v_start and created_at < v_end group by 1
  ), chapter_counts as (
    select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as day, count(*) as total
    from public.chapters where created_at >= v_start and created_at < v_end group by 1
  ), translation_counts as (
    select (completed_at at time zone 'Asia/Ho_Chi_Minh')::date as day, count(*) as total
    from public.chapter_translations where completed_at >= v_start and completed_at < v_end group by 1
  ), live_calls as (
    select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as day, count(*) as total
    from public.ai_usage where created_at >= v_start and created_at < v_end group by 1
  ), daily_calls as (
    select day, sum(calls) as total
    from public.ai_usage_daily where day between p_from and p_to group by 1
  )
  select jsonb_agg(jsonb_build_object(
    'date', d.day, 'novels', coalesce(n.total, 0), 'chapters', coalesce(ch.total, 0),
    'translations', coalesce(t.total, 0), 'aiCalls', greatest(coalesce(u.total, 0), coalesce(ud.total, 0)),
    'aiChars', coalesce(b.units, 0)
  ) order by d.day) into v_days
  from days d
  left join novel_counts n using (day)
  left join chapter_counts ch using (day)
  left join translation_counts t using (day)
  left join live_calls u using (day)
  left join daily_calls ud using (day)
  left join private.ai_budget_daily b on b.day = d.day and b.feature = 'translate';

  select jsonb_build_object('pending', count(*), 'manual', count(*) filter (where
    q.auto_decision in ('review', 'error') or q.source in ('report', 'appeal', 'ai_flag')
    or q.target_type not in ('novel', 'chapter')
    or (q.source = 'submit' and q.target_type = 'chapter' and not q.ai_chapter_eligible)
  )) into v_queue
  from public.moderation_queue q where q.status = 'pending';

  return jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to), 'days', v_days, 'queue', v_queue,
    'db', jsonb_build_object('sizeBytes', pg_database_size(current_database()),
      'limitBytes', greatest(private.config_int('db.limit_bytes', 500000000), 1))
  );
end $$;

revoke execute on function
  private.p5_admin_config_keys(),
  private.p5_admin_config_json(public.app_config),
  private.p5_admin_genre_json(public.genres),
  private.p5_admin_sticker_json(public.stickers),
  private.p5_check_comment_sticker(),
  private.p5_banned_term_json(private.banned_terms)
from public, anon, authenticated, service_role;

revoke execute on function
  api.list_admin_config(uuid, boolean),
  api.set_config(uuid, text, jsonb, boolean, boolean),
  api.list_admin_genres(uuid, boolean),
  api.save_admin_genre(uuid, int, jsonb, boolean),
  api.delete_admin_genre(uuid, int, boolean),
  api.list_admin_stickers(uuid, boolean),
  api.authorize_admin_sticker_upload(uuid, boolean),
  api.create_admin_sticker(uuid, text, text, text, boolean),
  api.update_admin_sticker(uuid, int, jsonb, boolean),
  api.delete_admin_sticker(uuid, int, boolean),
  api.list_admin_banned_terms(uuid, boolean),
  api.save_admin_banned_term(uuid, int, text, text, text, boolean),
  api.delete_admin_banned_term(uuid, int, boolean),
  api.authorize_admin_stats(uuid, boolean),
  api.get_admin_stats(uuid, date, date, boolean)
from public, anon, authenticated;

grant execute on function
  api.list_admin_config(uuid, boolean),
  api.set_config(uuid, text, jsonb, boolean, boolean),
  api.list_admin_genres(uuid, boolean),
  api.save_admin_genre(uuid, int, jsonb, boolean),
  api.delete_admin_genre(uuid, int, boolean),
  api.list_admin_stickers(uuid, boolean),
  api.authorize_admin_sticker_upload(uuid, boolean),
  api.create_admin_sticker(uuid, text, text, text, boolean),
  api.update_admin_sticker(uuid, int, jsonb, boolean),
  api.delete_admin_sticker(uuid, int, boolean),
  api.list_admin_banned_terms(uuid, boolean),
  api.save_admin_banned_term(uuid, int, text, text, text, boolean),
  api.delete_admin_banned_term(uuid, int, boolean),
  api.authorize_admin_stats(uuid, boolean),
  api.get_admin_stats(uuid, date, date, boolean)
to service_role;
