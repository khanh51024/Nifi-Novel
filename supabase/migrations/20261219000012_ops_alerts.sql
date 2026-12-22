create table private.ops_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'db_capacity', 'daily_translation_budget', 'manual_queue_backlog', 'moderation_queue_overdue', 'role_changed'
  )),
  severity text not null default 'warning' check (severity = 'warning'),
  dedupe_key text not null,
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now() check (last_seen >= first_seen),
  count bigint not null default 1 check (count > 0),
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  check ((acknowledged_at is null) = (acknowledged_by is null))
);

alter table private.ops_alerts enable row level security;
revoke all on private.ops_alerts from public, anon, authenticated, service_role;

create unique index ops_alerts_open_dedupe_idx on private.ops_alerts (dedupe_key)
  where acknowledged_at is null;
create index ops_alerts_acknowledged_dedupe_idx on private.ops_alerts (dedupe_key, acknowledged_at)
  where acknowledged_at is not null and kind <> 'role_changed';
-- A role change is a discrete audit event, even if a later scan sees it again after acknowledgment.
create unique index ops_alerts_role_event_idx on private.ops_alerts (dedupe_key)
  where kind = 'role_changed';
create index ops_role_audit_recent_idx on private.audit_log (created_at)
  where table_name = 'user_roles' and action in ('INSERT', 'UPDATE', 'DELETE');

-- Deployment setting managed in SQL. The admin config allowlist does not expose it.
insert into public.app_config (key, value, is_public)
values ('ops.manual_queue_limit', '50', false)
on conflict (key) do nothing;

create function private.check_ops_thresholds() returns void
language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_today date := private.vn_today();
  v_db_bytes bigint := pg_database_size(current_database());
  v_db_limit bigint;
  v_budget bigint := greatest(private.config_int('ai.daily_budget_chars', 20000000), 1);
  v_chars bigint;
  v_manual_limit int := greatest(private.config_int('ops.manual_queue_limit', 50), 0);
  v_manual_count bigint;
  v_overdue_count bigint;
  v_oldest_at timestamptz;
  v_cutoff timestamptz := v_now - interval '48 hours';
  v_role_cutoff timestamptz := v_now - interval '1 hour';
begin
  select greatest(coalesce((
    select (c.value #>> '{}')::bigint from public.app_config c where c.key = 'db.limit_bytes'
  ), 500000000), 1) into v_db_limit;

  -- Use the same Vietnam-day character counter used to enforce the translation cap.
  select coalesce((
    select b.units from private.ai_budget_daily b where b.day = v_today and b.feature = 'translate'
  ), 0) into v_chars;

  -- Match get_admin_stats for manual items. Watch the age of all pending items.
  select count(*) filter (where
    q.auto_decision in ('review', 'error') or q.source in ('report', 'appeal', 'ai_flag')
    or q.target_type not in ('novel', 'chapter')
    or (q.source = 'submit' and q.target_type = 'chapter' and not q.ai_chapter_eligible)),
    count(*) filter (where q.created_at < v_cutoff),
    min(q.created_at)
  into v_manual_count, v_overdue_count, v_oldest_at
  from public.moderation_queue q where q.status = 'pending';

  -- Serialize the scan with acknowledgments so the cooldown sees committed changes.
  lock table private.ops_alerts in exclusive mode;

  insert into private.ops_alerts as a (kind, dedupe_key, details, first_seen, last_seen)
  select observation.kind, observation.dedupe_key, observation.details, v_now, v_now
  from (values
    ('db_capacity', 'db_capacity', v_db_bytes > v_db_limit * 0.8,
      jsonb_build_object('sizeBytes', v_db_bytes, 'limitBytes', v_db_limit)),
    ('daily_translation_budget', 'daily_translation_budget:' || v_today::text, v_chars > v_budget * 0.8,
      jsonb_build_object('date', v_today, 'usedChars', v_chars, 'limitChars', v_budget)),
    ('manual_queue_backlog', 'manual_queue_backlog', v_manual_count > v_manual_limit,
      jsonb_build_object('pendingCount', v_manual_count, 'limit', v_manual_limit)),
    ('moderation_queue_overdue', 'moderation_queue_overdue', v_overdue_count > 0,
      jsonb_build_object('overdueCount', v_overdue_count, 'oldestPendingAt', v_oldest_at))
  ) as observation(kind, dedupe_key, exceeded, details)
  where observation.exceeded
    and not exists (
      select 1 from private.ops_alerts acknowledged
      where acknowledged.dedupe_key = observation.dedupe_key
        and acknowledged.kind <> 'role_changed'
        and acknowledged.acknowledged_at >= v_now - interval '24 hours'
    )
  on conflict (dedupe_key) where acknowledged_at is null do update
  set count = a.count + 1,
      last_seen = greatest(a.last_seen, excluded.last_seen),
      details = case when excluded.last_seen >= a.last_seen then excluded.details else a.details end;

  -- SET_ROLE records attempts, including no-ops. Use the row audit for changes.
  insert into private.ops_alerts (kind, dedupe_key, details, first_seen, last_seen)
  select 'role_changed', 'role_changed:' || a.id::text, jsonb_build_object(
    'auditId', a.id::text,
    'action', a.action,
    'role', coalesce(a.new_data ->> 'role', a.old_data ->> 'role'),
    'userId', coalesce(a.new_data ->> 'user_id', a.old_data ->> 'user_id'),
    'actorId', a.actor_id,
    'changedAt', a.created_at
  ), v_now, v_now
  from private.audit_log a
  where a.table_name = 'user_roles' and a.action in ('INSERT', 'UPDATE', 'DELETE')
    and a.created_at > v_role_cutoff and a.created_at <= v_now
    -- A default reader row created during signup is provisioning, rather than a role change.
    and not (a.actor_id is null and a.action = 'INSERT' and a.new_data ->> 'role' = 'reader')
    and (a.action <> 'UPDATE'
      or a.old_data ->> 'role' is distinct from a.new_data ->> 'role'
      or a.old_data ->> 'user_id' is distinct from a.new_data ->> 'user_id')
  on conflict do nothing;

  delete from private.ops_alerts a
  where a.acknowledged_at < v_now - interval '90 days'
    and (a.kind <> 'role_changed' or (a.details ->> 'changedAt')::timestamptz <= v_role_cutoff);
end $$;

create function private.ops_alert_json(a private.ops_alerts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'kind', a.kind, 'severity', a.severity, 'details', a.details,
    'firstSeen', a.first_seen, 'lastSeen', a.last_seen, 'count', a.count,
    'acknowledgedBy', a.acknowledged_by, 'acknowledgedAt', a.acknowledged_at
  )
$$;

create function api.list_ops_alerts(p_actor uuid, p_status text default 'open', p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  if p_status is null or p_status not in ('open', 'all') then
    perform private.raise('PT400', 'Trạng thái cảnh báo không hợp lệ');
  end if;

  insert into private.audit_log (actor_id, action, table_name)
  values (p_actor, 'LIST_OPS_ALERTS', 'ops_alerts');

  return (
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(private.ops_alert_json(page.alert)
        order by (page.acknowledged_at is null) desc, page.last_seen desc, page.id desc), '[]'::jsonb)
    )
    from (
      select a as alert, a.acknowledged_at, a.last_seen, a.id
      from private.ops_alerts a
      where p_status = 'all' or a.acknowledged_at is null
      order by (a.acknowledged_at is null) desc, a.last_seen desc, a.id desc
      limit 200
    ) page
  );
end $$;

create function api.acknowledge_ops_alert(p_actor uuid, p_id uuid, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_alert private.ops_alerts;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);

  select * into v_alert from private.ops_alerts where id = p_id for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy cảnh báo'); end if;
  if v_alert.acknowledged_at is null then
    update private.ops_alerts set acknowledged_by = p_actor, acknowledged_at = now()
    where id = p_id returning * into v_alert;
    insert into private.audit_log (actor_id, action, table_name, row_id)
    values (p_actor, 'ACKNOWLEDGE_OPS_ALERT', 'ops_alerts', p_id::text);
  end if;
  return private.ops_alert_json(v_alert);
end $$;

revoke execute on function private.check_ops_thresholds(), private.ops_alert_json(private.ops_alerts)
  from public, anon, authenticated, service_role;
revoke execute on function api.list_ops_alerts(uuid, text, boolean), api.acknowledge_ops_alert(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function api.list_ops_alerts(uuid, text, boolean), api.acknowledge_ops_alert(uuid, uuid, boolean)
  to service_role;

-- Auth failures are observed in Auth logs. API error spikes are derived from application logs.
select cron.schedule('check-ops-thresholds', '*/15 * * * *', 'select private.check_ops_thresholds()');
