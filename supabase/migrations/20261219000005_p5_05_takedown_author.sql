alter table public.takedown_requests
  add column queue_id uuid references public.moderation_queue(id) on delete set null;

update public.takedown_requests t
set queue_id = (
  select q.id from public.moderation_queue q
  where q.target_type = 'novel' and q.target_id = t.novel_id and q.auto_result->>'takedownId' = t.id::text
  order by q.created_at desc, q.id desc limit 1
)
where t.novel_id is not null;

create index takedown_queue_idx on public.takedown_requests(queue_id);
create index takedown_email_day_idx on public.takedown_requests(lower(claimant_email::text), created_at);
create index takedown_created_idx on public.takedown_requests(created_at desc, id desc);
create index author_requests_latest_idx on public.author_requests(user_id, created_at desc, id desc);

-- Match the input contract while retaining existing short messages.
alter table public.author_requests drop constraint author_requests_message_check,
  add constraint author_requests_message_check check (char_length(message) between 1 and 2000);

create or replace function api.create_takedown(p_name text, p_email text, p_url text, p_novel uuid,
  p_description text, p_sworn boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_queue uuid;
  v_email text := lower(trim(p_email));
  v_day timestamptz := date_trunc('day', now(), 'Asia/Ho_Chi_Minh');
begin
  perform private.set_actor(null);
  if nullif(v_email, '') is null then
    perform private.raise('PT400', 'Cần email liên hệ');
  end if;
  -- Serialize submissions for the email so the limit includes concurrent and existing requests.
  perform pg_advisory_xact_lock(hashtextextended('takedown:' || v_email, 0));
  if (select count(*) from public.takedown_requests
      where lower(claimant_email::text) = v_email and created_at >= v_day
        and created_at < v_day + interval '24 hours') >= 5 then
    raise sqlstate 'PT429' using message = 'Đã hết lượt gửi yêu cầu gỡ hôm nay',
      detail = greatest(1, ceil(extract(epoch from (v_day + interval '24 hours' - now())))::int)::text;
  end if;

  if p_novel is not null then
    perform 1 from public.novels where id = p_novel and deleted_at is null for update;
    if not found then p_novel := null; end if;
  end if;
  insert into public.takedown_requests (claimant_name, claimant_email, target_url, novel_id, description, sworn)
    values (p_name, v_email, p_url, p_novel, p_description, p_sworn) returning id into v_id;
  if p_novel is not null then
    select q.id into v_queue from public.moderation_queue q
    where q.target_type = 'novel' and q.target_id = p_novel and q.status = 'pending'
    order by q.revision_id nulls first, q.created_at, q.id limit 1 for update;
    if found then
      update public.moderation_queue set priority = 9 where id = v_queue and priority < 9;
    else
      v_queue := private.enqueue('novel', p_novel, 'report', null, 9, jsonb_build_object('takedownId', v_id));
    end if;
    update public.takedown_requests set queue_id = v_queue where id = v_id;
  end if;
  return v_id;
end $$;

-- The public route passes a slug derived from the URL. Slug history handles links to renamed novels.
create function api.create_takedown(p_name text, p_email text, p_url text, p_description text,
  p_sworn boolean, p_slug text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_novel uuid;
begin
  select n.id into v_novel from public.novels n
  where n.deleted_at is null and (n.slug = p_slug or n.id = (
    select h.novel_id from public.novel_slug_history h where h.old_slug = p_slug))
  order by (n.slug = p_slug) desc limit 1;
  return api.create_takedown(p_name, p_email, p_url, v_novel, p_description, p_sworn);
end $$;

create function api.list_mod_takedowns(p_actor uuid, p_staff_session boolean, p_status public.report_status,
  p_after_at timestamptz, p_after_id uuid, p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_staff(p_actor);
  perform private.p4_assert_staff(p_actor, p_staff_session);
  if p_limit is null or p_limit not between 1 and 50 or (p_after_at is null) <> (p_after_id is null) then
    perform private.raise('PT400', 'Phân trang không hợp lệ');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.claimant_name, 'email', t.claimant_email, 'url', t.target_url,
      'novel', case when n.id is not null then jsonb_build_object('id', n.id, 'slug', n.slug, 'title', n.title) end,
      'description', t.description, 'status', t.status, 'createdAt', t.created_at,
      'handledAt', t.handled_at, 'handledBy', private.p4_public_user(t.handled_by),
      'note', t.resolution_note, 'queueId', t.queue_id
    ) order by t.created_at desc, t.id desc)
    from (
      select * from public.takedown_requests r
      where (p_status is null or r.status = p_status)
        and (p_after_at is null or (r.created_at, r.id) < (p_after_at, p_after_id))
      order by r.created_at desc, r.id desc limit p_limit + 1
    ) t left join public.novels n on n.id = t.novel_id
  ), '[]'::jsonb);
end $$;

-- Replace the original entry point so every decision requires the verified staff session.
drop function api.handle_takedown(uuid, uuid, boolean, text, uuid);
create function api.handle_takedown(p_actor uuid, p_request uuid, p_remove boolean, p_note text,
  p_novel uuid, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t public.takedown_requests;
  q public.moderation_queue;
  v_novel uuid;
  v_queue uuid;
  v_slug text;
begin
  perform private.assert_staff(p_actor);
  perform private.p4_assert_staff(p_actor, p_staff_session, true);
  if p_remove is null or coalesce(char_length(trim(p_note)), 0) not between 1 and 1000 then
    perform private.raise('PT400', 'Cần ghi quyết định và lý do');
  end if;
  select * into t from public.takedown_requests where id = p_request for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy yêu cầu gỡ'); end if;
  if t.status <> 'open' then perform private.raise('PT409', 'Yêu cầu đã được xử lý'); end if;
  v_novel := coalesce(p_novel, t.novel_id);
  v_queue := case when t.novel_id is not distinct from v_novel then t.queue_id end;

  if p_remove then
    if v_novel is null then perform private.raise('PT400', 'Cần xác định truyện để gỡ'); end if;
    perform private.p4_lock_target('novel', v_novel);
    select slug into v_slug from public.novels where id = v_novel;
    q := private.p4_pending_queue('novel', v_novel);
    -- The removal applies to the novel itself. Any pending revision keeps its own review.
    if q.id is null then
      v_queue := private.enqueue('novel', v_novel, 'report', null, 9, jsonb_build_object('takedownId', p_request));
      select * into q from public.moderation_queue where id = v_queue;
    else
      v_queue := q.id;
      update public.moderation_queue set priority = 9 where id = v_queue and priority < 9;
    end if;
    if q.source = 'appeal' then
      perform private.raise('PT409', 'Cần xử lý kháng nghị đang chờ của truyện trước');
    end if;
    perform private.apply_decision(q, false, p_note, p_actor, jsonb_build_object('event', 'takedown'));
  elsif p_novel is not null and not exists (select 1 from public.novels where id = p_novel and deleted_at is null) then
    perform private.raise('PT404', 'Không tìm thấy truyện');
  end if;

  update public.takedown_requests set status = case when p_remove then 'resolved' else 'dismissed' end::public.report_status,
    handled_by = p_actor, handled_at = now(), resolution_note = p_note, novel_id = v_novel, queue_id = v_queue
  where id = p_request;

  -- Close an empty report queue created solely for a takedown. Submission,
  -- revision and other open report work stays available to moderators.
  if not p_remove or t.queue_id is distinct from v_queue then
    perform 1 from public.moderation_queue where id = t.queue_id and status = 'pending'
      and source = 'report' and auto_result ? 'takedownId' for update nowait;
    if found and not exists (select 1 from public.takedown_requests where queue_id = t.queue_id and status = 'open')
      and not exists (select 1 from public.reports where target_type = 'novel' and target_id = t.novel_id and status = 'open')
    then
      update public.moderation_queue set status = 'approved', reviewer_id = p_actor, decided_at = now(),
        decision_reason = p_note where id = t.queue_id;
    end if;
  end if;
  insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
  values (p_actor, 'TAKEDOWN', 'takedown_requests', p_request::text,
    jsonb_build_object('remove', p_remove, 'note', p_note, 'novelId', v_novel, 'queueId', v_queue));

  if p_remove then return jsonb_build_object('novelId', v_novel, 'slug', v_slug); end if;
  return null;
exception when lock_not_available then
  perform private.raise('PT409', 'Truyện đang được xử lý, hãy tải lại');
  return null;
end $$;

create or replace function api.request_author(p_actor uuid, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_day timestamptz := date_trunc('day', now(), 'Asia/Ho_Chi_Minh');
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  if private.has_role(p_actor, 'author') then perform private.raise('PT409', 'Bạn đã là tác giả'); end if;
  -- The unique pending index arbitrates concurrent submissions for this actor.
  insert into public.author_requests (user_id, message) values (p_actor, p_message) returning id into v_id;
  if (select count(*) from public.author_requests where user_id = p_actor and created_at >= v_day
      and created_at < v_day + interval '24 hours') > 3 then
    raise sqlstate 'PT429' using message = 'Đã hết lượt gửi yêu cầu tác giả hôm nay',
      detail = greatest(1, ceil(extract(epoch from (v_day + interval '24 hours' - now())))::int)::text;
  end if;
  return v_id;
exception when unique_violation then
  perform private.raise('PT409', 'Bạn đã có yêu cầu đang chờ duyệt');
  return null;
end $$;

create function private.author_request_json(r public.author_requests)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'message', r.message,
    'reason', r.decision_reason, 'createdAt', r.created_at, 'decidedAt', r.reviewed_at)
$$;

create function api.submit_author_request(p_actor uuid, p_message text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  v_id := api.request_author(p_actor, p_message);
  return (select private.author_request_json(r) from public.author_requests r where id = v_id);
end $$;

create function api.get_my_author_request(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('author_request_read:' || p_actor, 60, 60);
  return (select private.author_request_json(r) from public.author_requests r
    where r.user_id = p_actor order by r.created_at desc, r.id desc limit 1);
end $$;

revoke all on function private.author_request_json(public.author_requests) from public, anon, authenticated, service_role;

revoke execute on function
  api.create_takedown(text, text, text, uuid, text, boolean),
  api.create_takedown(text, text, text, text, boolean, text),
  api.list_mod_takedowns(uuid, boolean, public.report_status, timestamptz, uuid, int),
  api.handle_takedown(uuid, uuid, boolean, text, uuid, boolean),
  api.request_author(uuid, text),
  api.submit_author_request(uuid, text),
  api.get_my_author_request(uuid)
from public, anon, authenticated;

grant execute on function
  api.create_takedown(text, text, text, uuid, text, boolean),
  api.create_takedown(text, text, text, text, boolean, text),
  api.list_mod_takedowns(uuid, boolean, public.report_status, timestamptz, uuid, int),
  api.handle_takedown(uuid, uuid, boolean, text, uuid, boolean),
  api.request_author(uuid, text),
  api.submit_author_request(uuid, text),
  api.get_my_author_request(uuid)
to service_role;
