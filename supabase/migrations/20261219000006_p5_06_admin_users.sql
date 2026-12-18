-- Keep the existing write logic behind the staff-session checks.
alter function api.set_role(uuid, uuid, public.app_role, boolean) set schema private;
alter function api.decide_author_request(uuid, uuid, boolean, text) set schema private;
alter function api.create_announcement(uuid, text, text, public.announcement_level, timestamptz, timestamptz) set schema private;
alter function api.set_featured(uuid, uuid, timestamptz) set schema private;

revoke execute on function
  private.set_role(uuid, uuid, public.app_role, boolean),
  private.decide_author_request(uuid, uuid, boolean, text),
  private.create_announcement(uuid, text, text, public.announcement_level, timestamptz, timestamptz),
  private.set_featured(uuid, uuid, timestamptz)
from public, anon, authenticated, service_role;

create function private.p5_assert_admin(p_actor uuid, p_staff_session boolean, p_write boolean)
returns void language plpgsql set search_path = '' as $$
begin
  perform private.assert_admin(p_actor);
  if p_staff_session is not true then
    perform private.raise('PT403', 'Cần xác thực hai lớp');
  end if;
  perform private.set_actor(p_actor);
  if p_write then
    perform private.enforce_rate_limit('admin_write:' || p_actor, 60, 60);
  else
    perform private.enforce_rate_limit('admin_read:' || p_actor, 120, 60);
  end if;
end $$;

create function private.admin_user_json(p public.profiles, p_email text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'username', p.username, 'displayName', p.display_name, 'avatarUrl', p.avatar_path,
    'email', p_email, 'createdAt', p.created_at, 'trustLevel', p.trust_level,
    'bannedUntil', p.banned_until, 'mutedUntil', p.muted_until,
    'roles', coalesce((select jsonb_agg(r.role order by r.role)
      from public.user_roles r where r.user_id = p.id), '[]'::jsonb),
    'novelCount', (select count(*) from public.novels n where n.uploader_id = p.id and n.deleted_at is null)
  )
$$;

create function api.list_admin_users(p_actor uuid, p_q text, p_role public.app_role,
  p_after_at timestamptz, p_after_id uuid, p_limit int, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pattern text;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  if p_q is not null then
    if char_length(btrim(p_q)) not between 2 and 320 then
      perform private.raise('PT400', 'Từ khóa tìm kiếm không hợp lệ');
    end if;
    v_pattern := '%' || replace(replace(replace(btrim(p_q), chr(92), chr(92) || chr(92)),
      '%', chr(92) || '%'), '_', chr(92) || '_') || '%';
  end if;

  insert into private.audit_log (actor_id, action, table_name)
  values (p_actor, 'LIST_ADMIN_USERS', 'profiles');
  return (
    select coalesce(jsonb_agg(private.admin_user_json(s.profile, s.email)
      order by s.created_at desc, s.id desc), '[]'::jsonb)
    from (
      select p as profile, p.id, p.created_at, u.email
      from public.profiles p join auth.users u on u.id = p.id
      where nullif(u.email, '') is not null
        and (v_pattern is null or p.username ilike v_pattern escape chr(92) or u.email ilike v_pattern escape chr(92))
        and (p_role is null or private.has_role(p.id, p_role))
        and (p_after_at is null or (p.created_at, p.id) < (p_after_at, p_after_id))
      order by p.created_at desc, p.id desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50) + 1
    ) s
  );
end $$;

create function api.set_role(p_actor uuid, p_user uuid, p_role public.app_role, p_grant boolean,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if p_role is null or p_grant is null then
    perform private.raise('PT400', 'Thay đổi vai trò không hợp lệ');
  end if;
  select u.email into v_email from auth.users u join public.profiles p on p.id = u.id
    where u.id = p_user for key share of p;
  if nullif(v_email, '') is null then perform private.raise('PT404', 'Không tìm thấy người dùng'); end if;

  if p_role = 'admin' then
    -- Serialize admin grants and removals and recheck the actor after waiting.
    perform pg_advisory_xact_lock(hashtextextended('nifinovel:admin-roles', 0));
    perform private.assert_admin(p_actor);
    if not p_grant then
      if private.has_role(p_user, 'admin')
        and not exists (select 1 from public.user_roles r where r.role = 'admin' and r.user_id <> p_user) then
        perform private.raise('PT409', 'Không thể gỡ quản trị viên cuối cùng');
      end if;
      if p_user = p_actor then perform private.raise('PT403', 'Không thể tự gỡ vai trò quản trị'); end if;
    end if;
  end if;

  perform private.set_role(p_actor, p_user, p_role, p_grant);
  -- The row trigger records actual changes. Record requests that leave the role as-is too.
  insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
  values (p_actor, 'SET_ROLE', 'user_roles', p_user::text, jsonb_build_object('role', p_role, 'grant', p_grant));
  return (select private.admin_user_json(p, v_email) from public.profiles p where p.id = p_user);
end $$;

create function api.set_trust_level(p_actor uuid, p_user uuid, p_trust_level int,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_email text; p public.profiles;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if p_trust_level is null or p_trust_level not between 0 and 3 then
    perform private.raise('PT400', 'Mức độ tin cậy không hợp lệ');
  end if;
  select u.email into v_email from auth.users u where u.id = p_user;
  if nullif(v_email, '') is null then perform private.raise('PT404', 'Không tìm thấy người dùng'); end if;
  -- profiles_ban_audit records the old and new trust levels.
  update public.profiles set trust_level = p_trust_level where id = p_user returning * into p;
  if not found then perform private.raise('PT404', 'Không tìm thấy người dùng'); end if;
  return private.admin_user_json(p, v_email);
end $$;

create function api.list_admin_author_requests(p_actor uuid, p_status public.request_status,
  p_after_at timestamptz, p_after_id uuid, p_limit int, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name)
  values (p_actor, 'LIST_AUTHOR_REQUESTS', 'author_requests');
  return (
    select coalesce(jsonb_agg(private.author_request_json(r.request) ||
      jsonb_build_object('user', private.p4_public_user(r.user_id))
      order by r.created_at desc, r.id desc), '[]'::jsonb)
    from (
      select a as request, a.id, a.user_id, a.created_at from public.author_requests a
      where a.status = coalesce(p_status, 'pending')
        and (p_after_at is null or (a.created_at, a.id) < (p_after_at, p_after_id))
      order by a.created_at desc, a.id desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50) + 1
    ) r
  );
end $$;

create function api.decide_author_request(p_actor uuid, p_request uuid, p_approve boolean, p_reason text,
  p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if p_approve is null or char_length(p_reason) > 500
    or (not p_approve and nullif(btrim(coalesce(p_reason, '')), '') is null) then
    perform private.raise('PT400', 'Quyết định hoặc lý do không hợp lệ');
  end if;
  perform private.decide_author_request(p_actor, p_request, p_approve, p_reason);
  insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
  values (p_actor, 'DECIDE_AUTHOR_REQUEST', 'author_requests', p_request::text,
    jsonb_build_object('approved', p_approve, 'reason', p_reason));
end $$;

create function private.admin_announcement_json(a public.announcements)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'level', a.level,
    'startsAt', a.starts_at, 'endsAt', a.ends_at)
$$;

create function api.list_admin_announcements(p_actor uuid, p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, false);
  insert into private.audit_log (actor_id, action, table_name)
  values (p_actor, 'LIST_ANNOUNCEMENTS', 'announcements');
  return (
    select coalesce(jsonb_agg(private.admin_announcement_json(a) order by a.starts_at desc, a.id desc), '[]'::jsonb)
    from public.announcements a
  );
end $$;

create function api.create_announcement(p_actor uuid, p_title text, p_body text,
  p_level public.announcement_level, p_starts timestamptz, p_ends timestamptz,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.announcements; v_id uuid;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  v_id := private.create_announcement(p_actor, p_title, p_body, p_level, p_starts, p_ends);
  select * into a from public.announcements where id = v_id;
  insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
  values (p_actor, 'CREATE_ANNOUNCEMENT', 'announcements', v_id::text, private.admin_announcement_json(a));
  return private.admin_announcement_json(a);
end $$;

create function api.update_announcement(p_actor uuid, p_announcement uuid, p_patch jsonb,
  p_staff_session boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_before public.announcements; v_after public.announcements;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch = '{}'::jsonb then
    perform private.raise('PT400', 'Không có nội dung cập nhật');
  end if;
  if p_patch - array['title', 'body', 'level', 'startsAt', 'endsAt'] <> '{}'::jsonb then
    perform private.raise('PT400', 'Trường cập nhật không hợp lệ');
  end if;

  select * into v_before from public.announcements where id = p_announcement for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy thông báo'); end if;
  -- Field presence distinguishes leaving a value intact from clearing a nullable field.
  update public.announcements a set
    title = case when p_patch ? 'title' then p_patch->>'title' else a.title end,
    body = case when p_patch ? 'body' then p_patch->>'body' else a.body end,
    level = case when p_patch ? 'level' then (p_patch->>'level')::public.announcement_level else a.level end,
    starts_at = case when p_patch ? 'startsAt' then (p_patch->>'startsAt')::timestamptz else a.starts_at end,
    ends_at = case when p_patch ? 'endsAt' then (p_patch->>'endsAt')::timestamptz else a.ends_at end
  where a.id = p_announcement returning * into v_after;
  insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
  values (p_actor, 'UPDATE_ANNOUNCEMENT', 'announcements', p_announcement::text,
    private.admin_announcement_json(v_before), private.admin_announcement_json(v_after));
  return private.admin_announcement_json(v_after);
end $$;

create function api.set_featured(p_actor uuid, p_novel uuid, p_until timestamptz,
  p_staff_session boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_before timestamptz;
begin
  perform private.p5_assert_admin(p_actor, p_staff_session, true);
  select featured_until into v_before from public.novels where id = p_novel and deleted_at is null for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy truyện'); end if;
  perform private.set_featured(p_actor, p_novel, p_until);
  insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
  values (p_actor, 'SET_FEATURED', 'novels', p_novel::text,
    jsonb_build_object('until', v_before), jsonb_build_object('until', p_until));
end $$;

revoke execute on function
  private.p5_assert_admin(uuid, boolean, boolean),
  private.admin_user_json(public.profiles, text),
  private.admin_announcement_json(public.announcements)
from public, anon, authenticated, service_role;

revoke execute on function
  api.list_admin_users(uuid, text, public.app_role, timestamptz, uuid, int, boolean),
  api.set_role(uuid, uuid, public.app_role, boolean, boolean),
  api.set_trust_level(uuid, uuid, int, boolean),
  api.list_admin_author_requests(uuid, public.request_status, timestamptz, uuid, int, boolean),
  api.decide_author_request(uuid, uuid, boolean, text, boolean),
  api.list_admin_announcements(uuid, boolean),
  api.create_announcement(uuid, text, text, public.announcement_level, timestamptz, timestamptz, boolean),
  api.update_announcement(uuid, uuid, jsonb, boolean),
  api.set_featured(uuid, uuid, timestamptz, boolean)
from public, anon, authenticated;

grant execute on function
  api.list_admin_users(uuid, text, public.app_role, timestamptz, uuid, int, boolean),
  api.set_role(uuid, uuid, public.app_role, boolean, boolean),
  api.set_trust_level(uuid, uuid, int, boolean),
  api.list_admin_author_requests(uuid, public.request_status, timestamptz, uuid, int, boolean),
  api.decide_author_request(uuid, uuid, boolean, text, boolean),
  api.list_admin_announcements(uuid, boolean),
  api.create_announcement(uuid, text, text, public.announcement_level, timestamptz, timestamptz, boolean),
  api.update_announcement(uuid, uuid, jsonb, boolean),
  api.set_featured(uuid, uuid, timestamptz, boolean)
to service_role;
