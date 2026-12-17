-- Staff RPCs take the aal2 flag from the verified server session.
create function private.p4_assert_staff(p_actor uuid, p_staff_session boolean, p_write boolean default false)
returns void language plpgsql set search_path = '' as $$
begin
  if p_staff_session is not true then
    perform private.raise('PT403', 'Cần xác thực hai lớp');
  end if;
  perform private.assert_staff(p_actor);
  perform private.set_actor(p_actor);
  if p_write then
    perform private.enforce_rate_limit('moderation_write:' || p_actor, 60, 60);
  else
    perform private.enforce_rate_limit('moderation_read:' || p_actor, 120, 60);
  end if;
end $$;

create function private.p4_public_user(p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'displayName', p.display_name, 'avatarUrl', p.avatar_path)
  from public.profiles p where p.id = p_user
$$;

create function private.p4_target_preview(p_type public.target_type, p_target uuid, p_revision uuid default null)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'targetType', p_type, 'targetId', p_target,
    'title', coalesce(nr.title, cr.title, n.title, ch.title, p.display_name, t.source_term),
    'excerpt', left(case p_type
      when 'novel' then case when nr.id is not null then nr.description else n.description end
      when 'chapter' then private.p3_source_paragraph(coalesce(cr.content, ch.content), 0)
      when 'comment' then comment_json.value->>'body'
      when 'rating' then r.review
      when 'profile' then p.bio
      when 'glossary_term' then t.target_term
    end, 2000),
    'gif', comment_json.value->'gif', 'sticker', comment_json.value->'sticker',
    'author', case when c.deleted_at is null then private.p4_public_user(private.target_owner(p_type, p_target)) end,
    'novel', case when novel.id is not null then
      jsonb_build_object('id', novel.id, 'slug', novel.slug, 'title', novel.title) end,
    'chapter', case when chapter.id is not null then jsonb_build_object('id', chapter.id, 'number', chapter.number) end,
    'moderationStatus', coalesce(n.moderation_status, ch.moderation_status, c.moderation_status, r.moderation_status),
    'isDeleted', case p_type
      when 'novel' then n.id is null or n.deleted_at is not null
      when 'chapter' then ch.id is null or ch.deleted_at is not null
      when 'comment' then c.id is null or c.deleted_at is not null
      when 'rating' then r.id is null
      when 'profile' then p.id is null
      when 'glossary_term' then t.id is null
    end)
  from (values (1)) as singleton(dummy)
  left join public.novels n on p_type = 'novel' and n.id = p_target
  left join public.novel_revisions nr on nr.id = p_revision and nr.novel_id = n.id
  left join public.chapters ch on p_type = 'chapter' and ch.id = p_target
  left join public.chapter_revisions cr on cr.id = p_revision and cr.chapter_id = ch.id
  left join public.comments c on p_type = 'comment' and c.id = p_target
  left join lateral (select private.community_comment_json(c, null) as value where c.id is not null) comment_json on true
  left join public.novel_ratings r on p_type = 'rating' and r.id = p_target
  left join public.profiles p on p_type = 'profile' and p.id = p_target
  left join public.glossary_terms t on p_type = 'glossary_term' and t.id = p_target
  left join public.glossaries g on g.id = t.glossary_id
  left join public.novels novel on novel.id = coalesce(n.id, ch.novel_id, c.novel_id, r.novel_id, g.novel_id)
  left join public.chapters chapter on chapter.id = coalesce(ch.id, c.chapter_id)
$$;

-- Hash glossary report targets too so a decision can use the same hash
-- handshake as the other target types.
alter function private.queue_target_hash(public.moderation_queue) rename to p4_previous_queue_target_hash;
create function private.queue_target_hash(q public.moderation_queue) returns bytea
language sql stable security definer set search_path = '' as $$
  select case when q.target_type = 'glossary_term' then (
    select private.content_hash(jsonb_build_array(t.source_term, t.target_term, t.term_type,
      t.aliases, t.note, t.priority)::text)
    from public.glossary_terms t where t.id = q.target_id
  ) else private.p4_previous_queue_target_hash(q) end
$$;

create function api.list_mod_queue(p_actor uuid, p_staff_session boolean, p_type public.target_type,
  p_source public.queue_source, p_status public.queue_status, p_after_priority int,
  p_after_at timestamptz, p_after_id uuid, p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p4_assert_staff(p_actor, p_staff_session);
  return (
    with page as materialized (
      select q.id from public.moderation_queue q
      where q.status = coalesce(p_status, 'pending')
        and (p_type is null or q.target_type = p_type)
        and (p_source is null or q.source = p_source)
        and (p_after_id is null or q.priority < p_after_priority
          or (q.priority = p_after_priority and (q.created_at, q.id) > (p_after_at, p_after_id)))
      order by q.priority desc, q.created_at, q.id
      limit least(greatest(coalesce(p_limit, 20), 1), 50) + 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'targetType', q.target_type, 'targetId', q.target_id, 'source', q.source, 'status', q.status,
      'priority', q.priority, 'autoDecision', q.auto_decision,
      'autoResult', case when q.auto_result is not null then jsonb_build_object(
        'category', q.auto_result->>'category', 'reason', q.auto_result->>'reason',
        'severity', case when jsonb_typeof(q.auto_result->'severity') = 'number' then
          case when (q.auto_result->>'severity')::numeric between 0 and 1 then q.auto_result->'severity' end
        end) end,
      'contentHash', encode(private.queue_target_hash(q), 'hex'),
      'reportCount', reports.total, 'reportWeight', reports.weight,
      'appealOf', q.appeal_of, 'appealMessage', q.appeal_message, 'decisionReason', q.decision_reason,
      'createdAt', q.created_at, 'decidedAt', q.decided_at,
      'target', private.p4_target_preview(q.target_type, q.target_id, q.revision_id)
    ) order by q.priority desc, q.created_at, q.id), '[]'::jsonb)
    from page join public.moderation_queue q on q.id = page.id
    cross join lateral (
      select count(*) as total, coalesce(sum(r.weight), 0) as weight from public.reports r
      where r.target_type = q.target_type and r.target_id = q.target_id and r.status = 'open'
    ) reports
  );
end $$;

-- Lock the exact content used by the hash. Fail quickly if an edit or a
-- background moderation job is already holding a conflicting row lock.
create function private.p4_lock_target(p_type public.target_type, p_target uuid, p_revision uuid default null)
returns void language plpgsql set search_path = '' as $$
begin
  case p_type
    when 'novel' then
      perform 1 from public.novels where id = p_target and deleted_at is null for update nowait;
    when 'chapter' then
      perform 1 from public.chapters where id = p_target and deleted_at is null for update nowait;
    when 'comment' then
      perform 1 from public.comments where id = p_target and deleted_at is null for update nowait;
    when 'rating' then
      perform 1 from public.novel_ratings where id = p_target for update nowait;
    when 'profile' then
      perform 1 from public.profiles where id = p_target and not is_system for update nowait;
    when 'glossary_term' then
      perform 1 from public.glossary_terms where id = p_target for update nowait;
  end case;
  if not found then perform private.raise('PT404', 'Không tìm thấy nội dung'); end if;
  if p_revision is not null then
    if p_type = 'novel' then
      perform 1 from public.novel_revisions where id = p_revision and novel_id = p_target for update nowait;
    else
      perform 1 from public.chapter_revisions where id = p_revision and chapter_id = p_target for update nowait;
    end if;
    if not found then perform private.raise('PT409', 'Bản sửa đã thay đổi, hãy tải lại'); end if;
  end if;
exception when lock_not_available then
  perform private.raise('PT409', 'Nội dung đang thay đổi, hãy tải lại');
end $$;

create function private.p4_pending_queue(p_type public.target_type, p_target uuid)
returns public.moderation_queue language sql set search_path = '' as $$
  select q.* from public.moderation_queue q
  where q.target_type = p_type and q.target_id = p_target and q.revision_id is null and q.status = 'pending'
  for update nowait
$$;

create function private.p4_notify_queue_owner(q public.moderation_queue, p_actor uuid, p_approve boolean, p_reason text)
returns void language sql set search_path = '' as $$
  select private.notify(private.target_owner(q.target_type, q.target_id), 'moderation_result',
    jsonb_build_object('targetType', q.target_type, 'targetId', q.target_id, 'approved', p_approve,
      'reason', p_reason, 'queueId', q.id, 'canAppeal', not p_approve and q.source <> 'appeal'),
    p_actor => p_actor)
$$;

create function private.p4_assert_appeal_reviewer(q public.moderation_queue, p_actor uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if q.appeal_of is not null and exists (
    select 1 from public.moderation_queue previous where previous.id = q.appeal_of and previous.reviewer_id = p_actor
  ) then
    perform private.raise('PT403', 'Cần một kiểm duyệt viên khác xem xét kháng nghị');
  end if;
end $$;

create function api.decide_moderation(p_actor uuid, p_queue uuid, p_approve boolean, p_reason text,
  p_content_hash text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.moderation_queue;
begin
  perform private.p4_assert_staff(p_actor, p_staff_session, true);
  select * into q from public.moderation_queue where id = p_queue and status = 'pending';
  if not found then perform private.raise('PT409', 'Mục đã được xử lý, hãy tải lại'); end if;
  perform private.p4_lock_target(q.target_type, q.target_id, q.revision_id);
  select * into q from public.moderation_queue where id = p_queue and status = 'pending' for update nowait;
  if not found then perform private.raise('PT409', 'Mục đã được xử lý, hãy tải lại'); end if;
  perform private.p4_assert_appeal_reviewer(q, p_actor);
  if p_approve is null or p_content_hash is null then
    perform private.raise('PT400', 'Thiếu quyết định hoặc mã băm nội dung');
  end if;
  -- A reported term can be removed here. Approving its report keeps the current
  -- term status. A successful appeal restores the term.
  perform api.decide_moderation(p_actor, p_queue, p_approve, p_reason, p_content_hash);
  if q.target_type = 'glossary_term' then
    if not p_approve then
      update public.glossary_terms set status = 'rejected', decided_by = p_actor, decided_at = now()
      where id = q.target_id;
    elsif q.source = 'appeal' then
      update public.glossary_terms set status = 'approved', decided_by = p_actor, decided_at = now()
      where id = q.target_id;
    end if;
  end if;
  if q.target_type in ('comment', 'rating', 'glossary_term') then
    perform private.p4_notify_queue_owner(q, p_actor, p_approve, p_reason);
  end if;
exception when lock_not_available then
  perform private.raise('PT409', 'Mục đang được xử lý, hãy tải lại');
end $$;

create function private.p4_dismiss_reports(p_actor uuid, p_type public.target_type, p_target uuid,
  p_note text, p_report uuid default null)
returns int language sql set search_path = '' as $$
  with dismissed as (
    update public.reports set status = 'dismissed', handled_by = p_actor, handled_at = now(), resolution_note = p_note
    where target_type = p_type and target_id = p_target and status = 'open' and (p_report is null or id = p_report)
    returning reporter_id
  ), notified as (
    insert into public.notifications (user_id, type, data)
    select reporter_id, 'report_result', jsonb_build_object('targetType', p_type, 'actionTaken', false)
    from dismissed where reporter_id is not null
  )
  select count(*)::int from dismissed
$$;

create function api.decide_mod_report(p_actor uuid, p_report uuid, p_action text, p_note text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.reports; q public.moderation_queue; v_queue uuid;
begin
  perform private.p4_assert_staff(p_actor, p_staff_session, true);
  if p_action is null or p_action not in ('dismiss', 'uphold') then
    perform private.raise('PT400', 'Quyết định báo cáo không hợp lệ');
  end if;
  select * into r from public.reports where id = p_report;
  if not found then perform private.raise('PT404', 'Không tìm thấy báo cáo'); end if;
  if r.status <> 'open' then perform private.raise('PT409', 'Báo cáo đã được xử lý'); end if;
  if p_action = 'dismiss' then
    if private.p4_dismiss_reports(p_actor, r.target_type, r.target_id, p_note, r.id) = 0 then
      perform private.raise('PT409', 'Báo cáo đã được xử lý');
    end if;
  else
    perform private.p4_lock_target(r.target_type, r.target_id);
    q := private.p4_pending_queue(r.target_type, r.target_id);
    -- Other staff actions take the target/queue locks before changing reports.
    perform 1 from public.reports where id = p_report and status = 'open' for update nowait;
    if not found then perform private.raise('PT409', 'Báo cáo đã được xử lý'); end if;
    if q.id is null then
      v_queue := private.enqueue(r.target_type, r.target_id, 'report', null, 8);
      select * into q from public.moderation_queue where id = v_queue;
    else
      v_queue := q.id;
      update public.moderation_queue set priority = greatest(priority, 8) where id = v_queue;
    end if;
    if r.target_type in ('comment', 'rating') then
      perform private.p4_assert_appeal_reviewer(q, p_actor);
      perform private.apply_decision(q, false, p_note, p_actor);
      perform private.p4_notify_queue_owner(q, p_actor, false, p_note);
    end if;
  end if;
  insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
  values (p_actor, 'REPORT_DECISION', 'reports', p_report::text,
    jsonb_build_object('action', p_action, 'note', p_note, 'queueId', v_queue));
exception when lock_not_available then
  perform private.raise('PT409', 'Báo cáo đang được xử lý, hãy tải lại');
end $$;

create function api.set_comment_visibility(p_actor uuid, p_comment uuid, p_visible boolean, p_reason text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.moderation_queue; c public.comments;
begin
  perform private.p4_assert_staff(p_actor, p_staff_session, true);
  if p_visible is null or nullif(btrim(p_reason), '') is null then
    perform private.raise('PT400', 'Cần ghi lý do');
  end if;
  perform private.p4_lock_target('comment', p_comment);
  select * into c from public.comments where id = p_comment;
  q := private.p4_pending_queue('comment', p_comment);
  if not p_visible and q.id is null then
    -- Direct hides also create a decision that the author can appeal.
    q.id := private.enqueue('comment', p_comment, 'report');
  end if;
  if q.id is not null then
    perform private.p4_assert_appeal_reviewer(q, p_actor);
    update public.moderation_queue
    set status = case when p_visible then 'approved' else 'rejected' end::public.queue_status,
      reviewer_id = p_actor, decision_reason = p_reason, decided_at = clock_timestamp()
    where id = q.id;
  end if;
  perform api.set_comment_visibility(p_actor, p_comment, p_visible, p_reason);
  if p_visible then
    perform private.p4_dismiss_reports(p_actor, 'comment', p_comment, p_reason);
  elsif c.moderation_status = 'rejected' then
    -- The existing trigger only fires a notification when the status changes.
    perform private.notify(c.user_id, 'comment_hidden', jsonb_build_object('status', 'rejected', 'reason', p_reason),
      c.novel_id, c.chapter_id, c.id, p_actor);
  end if;
exception when lock_not_available then
  perform private.raise('PT409', 'Bình luận đang được xử lý, hãy tải lại');
end $$;

create function api.list_mod_reports(p_actor uuid, p_staff_session boolean, p_status public.report_status,
  p_type public.target_type, p_after_at timestamptz, p_after_id uuid, p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.p4_assert_staff(p_actor, p_staff_session);
  return (
    with page as materialized (
      select r.* from public.reports r
      where (p_status is null or r.status = p_status)
        and (p_type is null or r.target_type = p_type)
        and (p_after_id is null or (r.created_at, r.id) < (p_after_at, p_after_id))
      order by r.created_at desc, r.id desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50) + 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'targetType', r.target_type, 'targetId', r.target_id, 'reason', r.reason, 'detail', r.detail,
      'weight', r.weight, 'status', r.status, 'reporter', private.p4_public_user(r.reporter_id),
      'handledBy', private.p4_public_user(r.handled_by), 'resolutionNote', r.resolution_note,
      'createdAt', r.created_at, 'handledAt', r.handled_at,
      'target', private.p4_target_preview(r.target_type, r.target_id)
    ) order by r.created_at desc, r.id desc), '[]'::jsonb)
    from page r
  );
end $$;

create index moderation_target_idx on public.moderation_queue(target_type, target_id);
create index moderation_audit_subject_idx on private.audit_log(table_name, row_id);

create function api.get_mod_user(p_actor uuid, p_user uuid, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  perform private.p4_assert_staff(p_actor, p_staff_session);
  select * into p from public.profiles where id = p_user and not is_system;
  if not found then perform private.raise('PT404', 'Không tìm thấy người dùng'); end if;
  return (
    with targets(type, id) as (
      select 'profile'::public.target_type, p_user
      union all select 'novel', n.id from public.novels n where n.uploader_id = p_user
      union all select 'chapter', c.id from public.chapters c join public.novels n on n.id = c.novel_id
        where n.uploader_id = p_user
      union all select 'comment', c.id from public.comments c where c.user_id = p_user
      union all select 'rating', r.id from public.novel_ratings r where r.user_id = p_user
      union all select 'glossary_term', t.id from public.glossary_terms t where t.proposed_by = p_user
    ), reports as (
      select r.* from targets t join public.reports r on r.target_type = t.type and r.target_id = t.id
    ), rejections as (
      select q.* from targets t join public.moderation_queue q on q.target_type = t.type and q.target_id = t.id
      where q.status = 'rejected'
    ), warnings as (
      select n.id, n.created_at, n.actor_id, n.data from public.notifications n
      where n.user_id = p_user and n.type = 'warning'
        and coalesce(n.data->>'event', 'warning') = 'warning'
    ), profile_audit as (
      select * from private.audit_log
      where table_name = 'profiles' and row_id = p_user::text
    ), audit_events as (
      select a.*, case
        when a.action = 'WARN' then 'warning'
        when a.action = 'MUTE' then 'mute'
        when a.action = 'BAN' then 'ban'
        when a.action = 'UNBAN' then 'unban'
        when a.action = 'UPDATE' and a.actor_id is not null
          and a.new_data->>'banned_until' is distinct from a.old_data->>'banned_until'
          and not exists (
            select 1 from profile_audit logged
            where logged.action = case when a.new_data->>'banned_until' is null then 'UNBAN' else 'BAN' end
              and logged.created_at = a.created_at and logged.actor_id = a.actor_id
          )
          then case when a.new_data->>'banned_until' is null then 'unban' else 'ban' end
      end as kind
      from profile_audit a
      -- Keep warnings even if their original notification was deleted.
      where a.action <> 'WARN' or not exists (
        select 1 from warnings w where w.created_at = a.created_at and w.actor_id = a.actor_id
          and w.data->>'message' = a.new_data->>'message'
      )
    ), history(at, kind, summary, actor_id, event_id) as (
      select r.created_at, 'report', coalesce(nullif(r.detail, ''), case r.reason
        when 'copyright' then 'Báo cáo bản quyền' when 'sexual' then 'Báo cáo nội dung tình dục'
        when 'violence' then 'Báo cáo nội dung bạo lực' when 'hate' then 'Báo cáo nội dung thù ghét'
        when 'spam' then 'Báo cáo spam' else 'Báo cáo vi phạm' end), r.reporter_id, r.id::text
      from reports r
      union all select coalesce(q.decided_at, q.created_at), 'decision',
        coalesce(q.decision_reason, 'Nội dung bị từ chối'), q.reviewer_id, q.id::text
      from rejections q
      union all select w.created_at, 'warning', coalesce(w.data->>'message', w.data->>'reason', 'Cảnh cáo'),
        w.actor_id, w.id::text from warnings w
      union all select a.created_at, a.kind, coalesce(a.new_data->>'message', a.new_data->>'reason', case a.kind
        when 'warning' then 'Cảnh cáo' when 'mute' then 'Hạn chế bình luận'
        when 'ban' then 'Khóa tài khoản' when 'unban' then 'Mở khóa tài khoản' end), a.actor_id, a.id::text
      from audit_events a where a.kind is not null
      union all select a.created_at, 'hide', coalesce(a.new_data->>'reason', 'Ẩn bình luận'), a.actor_id, a.id::text
      from targets t join private.audit_log a on a.table_name = 'comments' and a.row_id = t.id::text
      where t.type = 'comment' and a.action = 'HIDE'
    ), recent as (
      select * from history order by at desc, kind, event_id limit 50
    )
    select jsonb_build_object(
      'user', private.p4_public_user(p.id) || jsonb_build_object(
        'createdAt', p.created_at, 'trustLevel', p.trust_level, 'bannedUntil', p.banned_until, 'mutedUntil', p.muted_until,
        'roles', (select coalesce(jsonb_agg(role order by role), '[]'::jsonb) from public.user_roles where user_id = p_user)),
      'counts', jsonb_build_object('reportsAgainst', (select count(*) from reports),
        'rejectedContent', (select count(*) from rejections),
        'warnings', (select count(*) from warnings) + (select count(*) from audit_events where kind = 'warning')),
      'history', (select coalesce(jsonb_agg(jsonb_build_object(
        'at', at, 'kind', kind, 'summary', summary, 'actor', private.p4_public_user(actor_id)
      ) order by at desc, kind, event_id), '[]'::jsonb) from recent)
    )
  );
end $$;

create function private.p4_assert_user_action(p_actor uuid, p_user uuid, p_staff_session boolean, p_protect_staff boolean)
returns public.profiles language plpgsql set search_path = '' as $$
declare p public.profiles;
begin
  perform private.p4_assert_staff(p_actor, p_staff_session, true);
  select * into p from public.profiles where id = p_user and not is_system for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy người dùng'); end if;
  if p_protect_staff and private.is_staff(p_user) and not private.has_role(p_actor, 'admin') then
    perform private.raise('PT403', 'Chỉ quản trị viên được xử lý tài khoản KD/QT');
  end if;
  return p;
end $$;

create function api.warn_user(p_actor uuid, p_user uuid, p_message text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p4_assert_user_action(p_actor, p_user, p_staff_session, false);
  perform api.warn_user(p_actor, p_user, p_message);
end $$;

create function api.mute_user(p_actor uuid, p_user uuid, p_until timestamptz, p_reason text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.p4_assert_user_action(p_actor, p_user, p_staff_session, true);
  perform api.mute_user(p_actor, p_user, p_until, p_reason);
end $$;

create function private.p4_assert_ban_scope(p_actor uuid, p public.profiles)
returns void language plpgsql stable set search_path = '' as $$
declare v_ban_at timestamptz;
begin
  if p.banned_until is null or private.has_role(p_actor, 'admin') then return; end if;
  select a.created_at into v_ban_at from private.audit_log a
  where a.table_name = 'profiles' and a.row_id = p.id::text and a.action in ('BAN', 'UPDATE')
    and (a.new_data->>'banned_until')::timestamptz = p.banned_until
    and (a.action = 'BAN' or a.new_data->>'banned_until' is distinct from a.old_data->>'banned_until')
  order by a.id desc limit 1;
  if p.banned_until > coalesce(v_ban_at, now()) + interval '7 days' then
    perform private.raise('PT403', 'Chỉ quản trị viên được thay đổi lệnh khóa này');
  end if;
end $$;

create function api.ban_user(p_actor uuid, p_user uuid, p_until timestamptz, p_reason text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  p := private.p4_assert_user_action(p_actor, p_user, p_staff_session, true);
  if p.banned_until > now() then perform private.p4_assert_ban_scope(p_actor, p); end if;
  perform api.ban_user(p_actor, p_user, p_until, p_reason);
  insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
  values (p_actor, 'BAN', 'profiles', p_user::text, jsonb_build_object('banned_until', p.banned_until),
    jsonb_build_object('banned_until', coalesce(p_until, 'infinity'), 'reason', p_reason));
end $$;

create function api.unban_user(p_actor uuid, p_user uuid, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  p := private.p4_assert_user_action(p_actor, p_user, p_staff_session, true);
  perform private.p4_assert_ban_scope(p_actor, p);
  perform api.unban_user(p_actor, p_user);
end $$;

-- Preserve the public signature while putting rate limiting and serialized
-- duplicate checks in front of the existing appeal implementation.
alter function api.appeal(uuid, uuid, text) set schema private;
revoke all on function private.appeal(uuid, uuid, text) from public, anon, authenticated, service_role;
create function api.appeal(p_actor uuid, p_queue uuid, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare q public.moderation_queue;
begin
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('appeal:' || p_actor, 10, 3600);
  select * into q from public.moderation_queue where id = p_queue for update;
  if not found or q.status <> 'rejected' or q.source = 'appeal' then
    perform private.raise('PT409', 'Không thể kháng nghị mục này');
  end if;
  if private.target_owner(q.target_type, q.target_id) is distinct from p_actor then
    perform private.raise('PT403', 'Không phải nội dung của bạn');
  end if;
  if nullif(btrim(p_message), '') is null or char_length(p_message) > 1000 then
    perform private.raise('PT400', 'Nội dung kháng nghị không hợp lệ');
  end if;
  return private.appeal(p_actor, p_queue, p_message);
exception when unique_violation then
  perform private.raise('PT409', 'Nội dung này đang có mục chờ duyệt khác');
end $$;

revoke all on function
  private.p4_assert_staff(uuid, boolean, boolean),
  private.p4_public_user(uuid),
  private.p4_target_preview(public.target_type, uuid, uuid),
  private.queue_target_hash(public.moderation_queue),
  private.p4_previous_queue_target_hash(public.moderation_queue),
  private.p4_lock_target(public.target_type, uuid, uuid),
  private.p4_pending_queue(public.target_type, uuid),
  private.p4_notify_queue_owner(public.moderation_queue, uuid, boolean, text),
  private.p4_assert_appeal_reviewer(public.moderation_queue, uuid),
  private.p4_dismiss_reports(uuid, public.target_type, uuid, text, uuid),
  private.p4_assert_user_action(uuid, uuid, boolean, boolean),
  private.p4_assert_ban_scope(uuid, public.profiles)
from public, anon, authenticated, service_role;

revoke all on function
  api.list_mod_queue(uuid, boolean, public.target_type, public.queue_source, public.queue_status, int, timestamptz, uuid, int),
  api.list_mod_reports(uuid, boolean, public.report_status, public.target_type, timestamptz, uuid, int),
  api.get_mod_user(uuid, uuid, boolean),
  api.decide_moderation(uuid, uuid, boolean, text, text, boolean),
  api.decide_mod_report(uuid, uuid, text, text, boolean),
  api.set_comment_visibility(uuid, uuid, boolean, text, boolean),
  api.warn_user(uuid, uuid, text, boolean),
  api.mute_user(uuid, uuid, timestamptz, text, boolean),
  api.ban_user(uuid, uuid, timestamptz, text, boolean),
  api.unban_user(uuid, uuid, boolean),
  api.appeal(uuid, uuid, text)
from public, anon, authenticated;
grant execute on function
  api.list_mod_queue(uuid, boolean, public.target_type, public.queue_source, public.queue_status, int, timestamptz, uuid, int),
  api.list_mod_reports(uuid, boolean, public.report_status, public.target_type, timestamptz, uuid, int),
  api.get_mod_user(uuid, uuid, boolean),
  api.decide_moderation(uuid, uuid, boolean, text, text, boolean),
  api.decide_mod_report(uuid, uuid, text, text, boolean),
  api.set_comment_visibility(uuid, uuid, boolean, text, boolean),
  api.warn_user(uuid, uuid, text, boolean),
  api.mute_user(uuid, uuid, timestamptz, text, boolean),
  api.ban_user(uuid, uuid, timestamptz, text, boolean),
  api.unban_user(uuid, uuid, boolean),
  api.appeal(uuid, uuid, text)
to service_role;
