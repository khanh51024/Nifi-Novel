begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$ begin perform pg_temp.make_users(); end $$;

-- Isolate the probes from local seed data and earlier cron runs.
delete from private.ops_alerts;
update public.moderation_queue set status = 'approved' where status = 'pending';
update private.audit_log set created_at = now() - interval '16 minutes' where table_name = 'user_roles';
do $$ begin perform pg_temp.make_user('new_reader'); end $$;

update public.app_config set value = '1000000000000' where key = 'db.limit_bytes';
update public.app_config set value = '100' where key = 'ai.daily_budget_chars';
select is((select value from public.app_config where key = 'ops.manual_queue_limit'), '50'::jsonb,
  'manual queue threshold defaults to 50');
update public.app_config set value = '1' where key = 'ops.manual_queue_limit';

insert into private.ai_budget_daily (day, feature, units)
values (private.vn_today(), 'translate', 80), (private.vn_today() - 1, 'translate', 1000)
on conflict (day, feature) do update set units = excluded.units;
insert into public.moderation_queue (target_type, target_id, source, status, created_at)
values
  ('novel', pg_temp.id('manual-queue-1'), 'report', 'pending', now()),
  ('novel', pg_temp.id('automatic-queue'), 'submit', 'pending', now() - interval '48 hours'),
  ('novel', pg_temp.id('resolved-queue'), 'report', 'approved', now() - interval '72 hours');

select lives_ok('select private.check_ops_thresholds()', 'cron can evaluate the configured thresholds');
select is_empty('select kind from private.ops_alerts',
  'exact boundaries, stale audit events, and the initial reader role do not alert');

update public.app_config set value = '1' where key = 'db.limit_bytes';
update private.ai_budget_daily set units = 81 where day = private.vn_today() and feature = 'translate';
insert into public.moderation_queue (target_type, target_id, source)
values ('novel', pg_temp.id('manual-queue-2'), 'report');
update public.moderation_queue set created_at = now() - interval '49 hours'
where target_id = pg_temp.id('automatic-queue');

-- The grant and retry produce two request audits but only one row change.
select pg_temp.rpc_lives($$select api.set_role(pg_temp.id('admin'), pg_temp.id('reader'), 'author', true, true)$$,
  'an admin grant creates a role change');
select pg_temp.rpc_lives($$select api.set_role(pg_temp.id('admin'), pg_temp.id('reader'), 'author', true, true)$$,
  'a repeated grant does not change the role');

do $$ begin perform private.check_ops_thresholds(); end $$;
select results_eq(
  'select kind from private.ops_alerts order by kind',
  array['daily_translation_budget', 'db_capacity', 'manual_queue_backlog', 'moderation_queue_overdue', 'role_changed'],
  'each breached threshold and the actual role change create a warning'
);
select is((select details ->> 'date' from private.ops_alerts where kind = 'daily_translation_budget'),
  private.vn_today()::text, 'the translation budget uses the Vietnam day');
select is((select details ->> 'pendingCount' from private.ops_alerts where kind = 'manual_queue_backlog'),
  '2', 'the manual queue excludes items awaiting automated review');
select is((select details ->> 'overdueCount' from private.ops_alerts where kind = 'moderation_queue_overdue'),
  '1', 'the age check includes pending items and excludes resolved items');

create temp table ops_alert_fixture as select id, kind from private.ops_alerts;
grant select on ops_alert_fixture to service_role;

update private.ai_budget_daily set units = 85 where day = private.vn_today() and feature = 'translate';
do $$ begin perform private.check_ops_thresholds(); end $$;
select is(
  (select count(*) from private.ops_alerts a join ops_alert_fixture f using (id)
    where a.count = case when f.kind = 'role_changed' then 1 else 2 end),
  5::bigint, 'rechecks update open threshold alerts and keep discrete role events unique'
);
select is((select details ->> 'usedChars' from private.ops_alerts where kind = 'daily_translation_budget'),
  '85', 'a repeated threshold observation refreshes its details');

select ok((select relrowsecurity from pg_class where oid = 'private.ops_alerts'::regclass),
  'RLS is enabled on alerts');
select throws_ok($$select pg_temp.query_as('authenticated', 'admin', 'aal2', 'select count(*) from private.ops_alerts')$$,
  '42501', null, 'authenticated admins cannot read the table directly');

select pg_temp.rpc_throws($$select api.list_ops_alerts(pg_temp.id('reader'), 'open', true)$$,
  'PT403', 'readers cannot list alerts');
select pg_temp.rpc_throws($$select api.list_ops_alerts(pg_temp.id('moderator'), 'all', true)$$,
  'PT403', 'moderators cannot list alerts');
select pg_temp.rpc_throws($$select api.list_ops_alerts(pg_temp.id('admin'), 'all', false)$$,
  'PT403', 'admin reads require aal2');
select pg_temp.rpc_throws($$select api.list_ops_alerts(pg_temp.id('admin'), 'other', true)$$,
  'PT400', 'the RPC validates alert status');
select pg_temp.rpc_throws($$select api.acknowledge_ops_alert(pg_temp.id('reader'), null, true)$$,
  'PT403', 'readers cannot acknowledge alerts');
select pg_temp.rpc_throws($$select api.acknowledge_ops_alert(pg_temp.id('moderator'), null, true)$$,
  'PT403', 'moderators cannot acknowledge alerts');
select pg_temp.rpc_throws($$select api.acknowledge_ops_alert(pg_temp.id('admin'), null, false)$$,
  'PT403', 'admin acknowledgment requires aal2');
select pg_temp.rpc_throws($$select api.acknowledge_ops_alert(pg_temp.id('admin'), pg_temp.id('missing'), true)$$,
  'PT404', 'unknown alerts return a not-found error');

update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.id('admin');
select pg_temp.rpc_throws($$select api.list_ops_alerts(pg_temp.id('admin'), 'open', true)$$,
  'PT403', 'banned admins cannot list alerts');
select pg_temp.rpc_throws($$select api.acknowledge_ops_alert(pg_temp.id('admin'), null, true)$$,
  'PT403', 'banned admins cannot acknowledge alerts');
update auth.users set banned_until = null where id = pg_temp.id('admin');

select pg_temp.rpc_is($$select api.acknowledge_ops_alert(pg_temp.id('admin'),
  (select id from ops_alert_fixture where kind = 'db_capacity'), true) ->> 'acknowledgedBy'$$,
  pg_temp.id('admin')::text, 'an aal2 admin can acknowledge an alert');
select pg_temp.rpc_lives($$select api.acknowledge_ops_alert(pg_temp.id('admin'),
  (select id from ops_alert_fixture where kind = 'db_capacity'), true)$$, 'acknowledgment can be retried');
select is((select count(*) from private.audit_log where table_name = 'ops_alerts'
    and action = 'ACKNOWLEDGE_OPS_ALERT' and actor_id = pg_temp.id('admin')),
  1::bigint, 'an acknowledgment is audited exactly once');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_ops_alerts(pg_temp.id('admin'), 'open', true) -> 'items')::text$$,
  '4', 'open only lists unacknowledged alerts');
select pg_temp.rpc_is($$select jsonb_array_length(api.list_ops_alerts(pg_temp.id('admin'), 'all', true) -> 'items')::text$$,
  '5', 'all also lists acknowledged alerts');
select is((select count(*) from private.audit_log where table_name = 'ops_alerts'
    and action = 'LIST_OPS_ALERTS' and actor_id = pg_temp.id('admin')),
  2::bigint, 'each successful list is audited');

select pg_temp.rpc_lives($$select api.acknowledge_ops_alert(pg_temp.id('admin'),
  (select id from ops_alert_fixture where kind = 'role_changed'), true)$$, 'a role warning can be acknowledged');
do $$ begin perform private.check_ops_thresholds(); end $$;
select is((select count(*) from private.ops_alerts where kind = 'db_capacity'), 2::bigint,
  'a persistent breach can alert again after acknowledgment');
select is((select count(*) from private.ops_alerts where kind = 'role_changed'), 1::bigint,
  'an acknowledged role change is never emitted twice');

select is((select schedule from cron.job where jobname = 'check-ops-thresholds'), '*/15 * * * *',
  'the threshold job is scheduled every fifteen minutes');

select * from finish();
rollback;
