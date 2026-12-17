-- P4-01. Public thread visibility with the verified actor passed explicitly by the server.
create function private.community_scope_visible(p_actor uuid, p_novel uuid, p_chapter uuid)
returns boolean language sql stable set search_path = '' as $$
  select private.novel_public(p_novel)
    and exists (select 1 from public.novels n where n.id = p_novel
      and (not n.is_mature or exists (select 1 from public.user_settings s
        where s.user_id = p_actor and s.show_mature)))
    and (p_chapter is null or exists (select 1 from public.chapters ch
      where ch.id = p_chapter and ch.novel_id = p_novel
        and ch.moderation_status = 'approved' and ch.deleted_at is null))
$$;

-- A removed root remains visible only when this viewer has a reply to read.
create function private.community_comment_visible(c public.comments, p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select (c.moderation_status = 'approved' or c.user_id = p_actor)
    and (c.deleted_at is null or (c.reply_count > 0 and exists (
      select 1 from public.comments r where r.parent_id = c.id and r.deleted_at is null
        and (r.moderation_status = 'approved' or r.user_id = p_actor))))
$$;

create function private.community_comment_json(c public.comments, p_actor uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'novelId', c.novel_id, 'chapterId', c.chapter_id, 'parentId', c.parent_id,
    'author', case when p.id is not null then jsonb_build_object(
      'id', p.id, 'username', p.username, 'displayName', p.display_name, 'avatarUrl', p.avatar_path) end,
    'body', case when c.deleted_at is null then c.body end,
    'gif', case when c.deleted_at is null and c.gif is not null
      and c.gif->>'width' ~ '^([1-9][0-9]{0,2}|1[0-9]{3}|2000)$'
      and c.gif->>'height' ~ '^([1-9][0-9]{0,2}|1[0-9]{3}|2000)$' then jsonb_build_object(
      'provider', c.gif->>'provider', 'id', c.gif->>'id', 'url', c.gif->>'url',
      'width', (c.gif->>'width')::int, 'height', (c.gif->>'height')::int) end,
    'sticker', case when s.id is not null then jsonb_build_object(
      'id', s.id, 'pack', s.pack, 'name', s.name, 'url', s.storage_path) end,
    'isSpoiler', c.is_spoiler, 'moderationStatus', c.moderation_status,
    'hiddenReason', q.decision_reason,
    'canAppeal', appeal.allowed, 'appealQueueId', case when appeal.allowed then q.id end,
    'replyCount', case when c.reply_count = 0 then 0 else (
      select count(*) from public.comments r where r.parent_id = c.id and r.deleted_at is null
        and (r.moderation_status = 'approved' or r.user_id = p_actor)) end,
    'reactionCounts', c.reaction_counts, 'reactionTotal', c.reaction_total,
    'myReaction', cr.reaction,
    'isMine', coalesce(c.deleted_at is null and c.user_id = p_actor, false),
    'canDelete', c.deleted_at is null and p_actor is not null and (
      coalesce(c.user_id = p_actor, false) or private.owns_novel(p_actor, c.novel_id) or private.is_staff(p_actor)),
    'editableUntil', case when c.deleted_at is null and c.user_id = p_actor then c.created_at + interval '15 minutes' end,
    'isDeleted', c.deleted_at is not null, 'createdAt', c.created_at, 'editedAt', c.edited_at)
  from (values (1)) as singleton(n)
  left join public.profiles p on p.id = c.user_id and c.deleted_at is null
  left join public.stickers s on s.id = c.sticker_id and s.is_active and c.deleted_at is null
  left join public.comment_reactions cr on cr.comment_id = c.id and cr.user_id = p_actor and c.deleted_at is null
  left join lateral (
    select mq.id, mq.source, mq.decision_reason from public.moderation_queue mq
    where c.user_id = p_actor and c.deleted_at is null and c.moderation_status = 'rejected'
      and mq.target_type = 'comment' and mq.target_id = c.id and mq.status = 'rejected'
    order by mq.decided_at desc nulls last, mq.created_at desc, mq.id
    limit 1
  ) q on true
  cross join lateral (select q.id is not null and q.source <> 'appeal'
    and not exists (select 1 from public.moderation_queue m where m.appeal_of = q.id)
    and not exists (select 1 from public.moderation_queue m where m.target_type = 'comment'
      and m.target_id = c.id and m.status = 'pending') as allowed) appeal
$$;

create function api.list_comments(p_actor uuid, p_novel uuid, p_chapter uuid, p_parent uuid, p_sort text,
  p_after_created_at timestamptz, p_after_id uuid, p_after_reaction_total int, p_limit int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_parent public.comments;
begin
  if p_limit is null or p_limit not between 1 and 50 or p_sort is null or p_sort not in ('newest', 'top')
    or (p_after_id is null) <> (p_after_created_at is null)
    or (p_sort = 'top' and p_after_id is not null and (p_after_reaction_total is null or p_after_reaction_total < 0))
    or (p_parent is not null and (p_novel is not null or p_chapter is not null or p_sort <> 'newest'))
    or (p_parent is null and p_novel is null) then
    perform private.raise('PT400', 'Tham số phân trang bình luận không hợp lệ');
  end if;

  if p_parent is not null then
    select * into v_parent from public.comments c where c.id = p_parent and c.parent_id is null;
    if not found or not coalesce(private.community_comment_visible(v_parent, p_actor), false)
      or not private.community_scope_visible(p_actor, v_parent.novel_id, v_parent.chapter_id) then
      perform private.raise('PT404', 'Không tìm thấy bình luận');
    end if;
  elsif not private.community_scope_visible(p_actor, p_novel, p_chapter) then
    return '[]'::jsonb;
  end if;

  return (
    with page as materialized (
      select c as comment, c.id, c.created_at, c.reaction_total from public.comments c
      where ((p_parent is not null and c.parent_id = p_parent)
        or (p_parent is null and c.parent_id is null and c.novel_id = p_novel and c.chapter_id is not distinct from p_chapter))
        and private.community_comment_visible(c, p_actor)
        and (p_after_id is null or (p_sort = 'top' and c.reaction_total < p_after_reaction_total)
          or ((p_sort = 'newest' or c.reaction_total = p_after_reaction_total)
            and ((p_parent is null and c.created_at < p_after_created_at)
              or (p_parent is not null and c.created_at > p_after_created_at)
              or (c.created_at = p_after_created_at and c.id > p_after_id))))
      -- Replies read oldest first (thread order, §6.5 "2 trả lời đầu"); top-level lists newest/top first.
      order by case when p_sort = 'top' then c.reaction_total end desc,
        case when p_parent is null then c.created_at end desc, case when p_parent is not null then c.created_at end, c.id
      limit p_limit + 1
    )
    select coalesce(jsonb_agg(private.community_comment_json(c.comment, p_actor)
      || case when p_parent is not null then '{}'::jsonb else jsonb_build_object('firstReplies', (
        select coalesce(jsonb_agg(private.community_comment_json(r.comment, p_actor) order by r.created_at, r.id), '[]')
        from (select r as comment, r.id, r.created_at from public.comments r
          where r.parent_id = c.id and private.community_comment_visible(r, p_actor)
          order by r.created_at, r.id limit 2) r
      )) end order by case when p_sort = 'top' then c.reaction_total end desc,
        case when p_parent is null then c.created_at end desc, case when p_parent is not null then c.created_at end, c.id), '[]')
    from page c
  );
end $$;

revoke all on function private.community_scope_visible(uuid, uuid, uuid),
  private.community_comment_visible(public.comments, uuid), private.community_comment_json(public.comments, uuid)
  from public, anon, authenticated;
revoke all on function api.list_comments(uuid, uuid, uuid, uuid, text, timestamptz, uuid, int, int)
  from public, anon, authenticated;
grant execute on function api.list_comments(uuid, uuid, uuid, uuid, text, timestamptz, uuid, int, int) to service_role;

-- Keep the create/edit signatures and return the complete projection in the write transaction.
create or replace function api.create_comment(p_actor uuid, p_novel uuid, p_chapter uuid, p_parent uuid, p_body text,
  p_gif jsonb, p_sticker int, p_spoiler boolean, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; c public.comments; v_saved jsonb; v_key text; v_check text;
  v_status public.moderation_status := 'approved';
begin
  perform private.set_actor(p_actor);
  p := private.assert_active(p_actor);
  if p_idempotency_key is not null then
    if char_length(p_idempotency_key) not between 8 and 100 then
      perform private.raise('PT400', 'Khóa chống gửi trùng không hợp lệ');
    end if;
    v_key := 'comment:' || encode(private.content_hash(p_idempotency_key), 'hex');
    perform pg_advisory_xact_lock(hashtextextended(p_actor::text || v_key, 0));
    select response into v_saved from private.idempotency_keys
      where user_id = p_actor and key in (v_key, p_idempotency_key)
      order by (key = v_key) desc limit 1;
    if found then
      select * into c from public.comments where id = (v_saved->>'id')::uuid
        and user_id = p_actor and deleted_at is null;
      if not found then perform private.raise('PT404', 'Không tìm thấy bình luận'); end if;
      return private.community_comment_json(c, p_actor) || jsonb_build_object('needsModeration', false);
    end if;
  end if;
  if p.muted_until > now() then
    raise sqlstate 'PT403' using message = 'Bạn đang bị hạn chế bình luận', detail = to_jsonb(p.muted_until) #>> '{}';
  end if;
  perform private.enforce_rate_limit('comment:' || p_actor, private.config_int('rate.comment_per_minute', 5), 60);
  perform private.enforce_rate_limit('comment_day:' || p_actor, private.config_int('rate.comment_per_day', 100), 86400);
  if p_chapter is not null and exists (select 1 from public.chapters ch where ch.id = p_chapter
    and ch.novel_id <> p_novel and ch.moderation_status = 'approved' and ch.deleted_at is null
    and private.community_scope_visible(p_actor, ch.novel_id, ch.id)) then
    perform private.raise('PT400', 'Chương không thuộc truyện');
  end if;
  if not private.community_scope_visible(p_actor, p_novel, p_chapter) then
    perform private.raise('PT404', 'Không tìm thấy truyện hoặc chương');
  end if;
  if p_parent is not null then
    perform 1 from public.comments parent where parent.id = p_parent
      and private.community_scope_visible(p_actor, parent.novel_id, parent.chapter_id) for update;
    if not found then perform private.raise('PT404', 'Không tìm thấy bình luận gốc'); end if;
  end if;
  if p_sticker is not null and not exists (select 1 from public.stickers where id = p_sticker and is_active) then
    perform private.raise('PT400', 'Nhãn dán không hợp lệ');
  end if;
  p_body := nullif(normalize(trim(p_body), NFC), '');
  v_check := private.check_banned_terms(p_body);
  if v_check = 'block' then perform private.raise('PT422', 'Bình luận chứa từ ngữ bị cấm'); end if;
  if p.trust_level = 0 and private.contains_link(p_body) then
    perform private.raise('PT422', 'Tài khoản mới chưa được gửi liên kết');
  end if;
  if v_check = 'review' then v_status := 'pending'; end if;
  insert into public.comments (novel_id, chapter_id, parent_id, user_id, body, gif, sticker_id, is_spoiler, moderation_status)
  values (p_novel, p_chapter, p_parent, p_actor, p_body, p_gif, p_sticker, coalesce(p_spoiler, false), v_status)
  returning * into c;
  if v_status = 'pending' then perform private.enqueue('comment', c.id, 'ai_flag', null, 3); end if;
  if v_key is not null then
    insert into private.idempotency_keys (user_id, key, response)
    values (p_actor, v_key, jsonb_build_object('id', c.id));
  end if;
  return private.community_comment_json(c, p_actor) || jsonb_build_object('needsModeration', c.body is not null);
end $$;

create or replace function api.edit_comment(p_actor uuid, p_comment uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; c public.comments; v_check text;
begin
  perform private.set_actor(p_actor);
  p := private.assert_active(p_actor);
  if p.muted_until > now() then
    raise sqlstate 'PT403' using message = 'Bạn đang bị hạn chế bình luận', detail = to_jsonb(p.muted_until) #>> '{}';
  end if;
  perform private.enforce_rate_limit('comment_edit:' || p_actor, 10, 60);
  select * into c from public.comments where id = p_comment and user_id = p_actor and deleted_at is null for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy bình luận'); end if;
  if c.created_at < now() - interval '15 minutes' then perform private.raise('PT409', 'Chỉ sửa được trong 15 phút'); end if;
  p_body := nullif(normalize(trim(p_body), NFC), '');
  v_check := private.check_banned_terms(p_body);
  if v_check = 'block' then perform private.raise('PT422', 'Bình luận chứa từ ngữ bị cấm'); end if;
  if p.trust_level = 0 and private.contains_link(p_body) then
    perform private.raise('PT422', 'Tài khoản mới chưa được gửi liên kết');
  end if;
  update public.comments set body = p_body, edited_at = clock_timestamp(),
    moderation_status = case when v_check = 'review' and moderation_status = 'approved'
      then 'pending'::public.moderation_status else moderation_status end
  where id = p_comment returning * into c;
  if v_check = 'review' then perform private.enqueue('comment', p_comment, 'ai_flag', null, 3); end if;
  return private.community_comment_json(c, p_actor);
end $$;

-- Return counts in the reaction write transaction, using the existing mutation RPC.
create function api.set_reaction(p_actor uuid, p_comment uuid, p_reaction public.reaction_type, p_return_snapshot boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.comments; v_mine public.reaction_type;
begin
  perform private.assert_active(p_actor);
  if p_return_snapshot is distinct from true then perform private.raise('PT400', 'Tham số biểu cảm không hợp lệ'); end if;
  select * into c from public.comments where id = p_comment for update;
  if not found or c.deleted_at is not null or c.moderation_status <> 'approved'
    or not private.community_scope_visible(p_actor, c.novel_id, c.chapter_id) then
    perform private.raise('PT404', 'Không tìm thấy bình luận');
  end if;
  if p_reaction is null then perform private.enforce_rate_limit('reaction:' || p_actor, 30, 60); end if;
  perform api.set_reaction(p_actor, p_comment, p_reaction);
  select * into c from public.comments where id = p_comment;
  select reaction into v_mine from public.comment_reactions where comment_id = p_comment and user_id = p_actor;
  return jsonb_build_object('reactionCounts', c.reaction_counts, 'reactionTotal', c.reaction_total, 'myReaction', v_mine);
end $$;

-- Report retries may supply an idempotency key; reports without one still reject duplicates.
create function api.create_report(p_actor uuid, p_target_type public.target_type, p_target uuid,
  p_reason public.report_reason, p_detail text, p_idempotency_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_key text; v_id uuid;
begin
  perform private.assert_active(p_actor);
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    perform private.raise('PT400', 'Khóa chống gửi trùng không hợp lệ');
  end if;
  v_key := 'report:' || encode(private.content_hash(p_idempotency_key), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text || v_key, 0));
  select (response->>'id')::uuid into v_id from private.idempotency_keys where user_id = p_actor and key = v_key;
  if found then return v_id; end if;
  v_id := api.create_report(p_actor, p_target_type, p_target, p_reason, p_detail);
  insert into private.idempotency_keys (user_id, key, response) values (p_actor, v_key, jsonb_build_object('id', v_id));
  return v_id;
end $$;

revoke all on function api.set_reaction(uuid, uuid, public.reaction_type, boolean),
  api.create_report(uuid, public.target_type, uuid, public.report_reason, text, text) from public, anon, authenticated;
grant execute on function api.set_reaction(uuid, uuid, public.reaction_type, boolean),
  api.create_report(uuid, public.target_type, uuid, public.report_reason, text, text) to service_role;

create or replace function api.create_report(p_actor uuid, p_target_type public.target_type, p_target uuid,
  p_reason public.report_reason, p_detail text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v uuid; v_weight int;
begin
  perform private.set_actor(p_actor);
  p := private.assert_active(p_actor);
  perform private.enforce_rate_limit('report:' || p_actor, 10, 3600);
  if exists (select 1 from public.reports where reporter_id = p_actor and target_type = p_target_type
    and target_id = p_target and status = 'open') then
    perform private.raise('PT409', 'Bạn đã báo cáo nội dung này');
  end if;
  if not (case p_target_type
    when 'novel' then private.community_scope_visible(p_actor, p_target, null)
    when 'chapter' then private.community_scope_visible(p_actor, private.chapter_novel(p_target), p_target)
    when 'comment' then exists (select 1 from public.comments c where c.id = p_target and c.deleted_at is null
      and c.moderation_status = 'approved' and private.community_scope_visible(p_actor, c.novel_id, c.chapter_id))
    when 'rating' then exists (select 1 from public.novel_ratings r where r.id = p_target
      and r.moderation_status = 'approved' and private.community_scope_visible(p_actor, r.novel_id, null))
    when 'glossary_term' then exists (select 1 from public.glossary_terms t join public.glossaries g on g.id = t.glossary_id
      where t.id = p_target and t.status = 'approved'
        and (g.scope <> 'novel' or private.community_scope_visible(p_actor, g.novel_id, null)))
    when 'profile' then exists (select 1 from public.profiles pf where pf.id = p_target and not pf.is_system)
  end) then
    perform private.raise('PT404', 'Không tìm thấy nội dung');
  end if;
  v_weight := case when p.created_at > now() - interval '7 days' then 0
                   when p.trust_level = 0 then 1 else least(p.trust_level + 1, 3) end;
  begin
    insert into public.reports (reporter_id, target_type, target_id, reason, detail, weight)
    values (p_actor, p_target_type, p_target, p_reason, p_detail, v_weight) returning id into v;
  exception when unique_violation then perform private.raise('PT409', 'Bạn đã báo cáo nội dung này');
  end;
  return v;
end $$;

create or replace function api.record_auto_moderation_target(p_target_type public.target_type, p_target uuid,
  p_decision public.auto_decision, p_result jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_q uuid; c public.comments;
begin
  perform private.set_actor(null);
  if p_target_type not in ('comment','rating','profile') then
    perform private.raise('PT400', 'Truyện, chương dùng api.record_auto_moderation với mã hàng chờ');
  end if;
  if p_target_type = 'comment' then
    select * into c from public.comments where id = p_target and deleted_at is null for update;
    if not found then return 'skipped'; end if;
    if (p_result ? 'bodyHash' and (p_result->>'bodyHash') is distinct from encode(private.content_hash(c.body), 'hex'))
      or (p_result ? 'editedAt' and (p_result->>'editedAt')::timestamptz is distinct from c.edited_at) then
      return 'skipped';
    end if;
    if p_result ? 'bodyHash' and exists (select 1 from public.moderation_queue q
      where q.target_type = 'comment' and q.target_id = p_target and q.status <> 'pending'
        and q.decided_at >= coalesce(c.edited_at, c.created_at)) then
      return 'skipped';
    end if;
    p_result := p_result - 'bodyHash' - 'editedAt';
  end if;
  select id into v_q from public.moderation_queue
   where target_type = p_target_type and target_id = p_target and status = 'pending' and revision_id is null;
  if v_q is null then
    if p_decision = 'approve' then return 'ok'; end if;
    if p_target_type <> 'comment' and private.target_owner(p_target_type, p_target) is null then return 'skipped'; end if;
    v_q := private.enqueue(p_target_type, p_target, 'ai_flag', null, 3, p_result);
  elsif p_target_type = 'comment' then
    -- Staff decisions lock the queue before the comment. Yield when a decision is already in progress.
    perform 1 from public.moderation_queue where id = v_q and status = 'pending' for update skip locked;
    if not found then return 'skipped'; end if;
  end if;
  if p_target_type = 'comment' and p_decision in ('review', 'error') and c.moderation_status = 'approved' then
    update public.comments set moderation_status = 'pending' where id = p_target;
  end if;
  return api.record_auto_moderation(v_q, p_decision, p_result);
end $$;

-- The existing trigger owns notification cleanup and now includes the decision reason.
create or replace function private.tg_comment_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_target uuid; v_owner uuid; v_reason text;
begin
  if tg_op = 'INSERT' then
    if new.parent_id is not null then
      update public.comments set reply_count = reply_count + 1 where id = new.parent_id returning user_id into v_target;
      if v_target is not null and v_target <> new.user_id and private.notify_enabled(v_target, 'comment_reply') then
        insert into public.notifications (user_id, type, actor_id, novel_id, chapter_id, comment_id)
        values (v_target, 'comment_reply', new.user_id, new.novel_id, new.chapter_id, new.id);
      end if;
    else
      select uploader_id into v_owner from public.novels where id = new.novel_id;
      if v_owner is not null and v_owner <> new.user_id and private.notify_enabled(v_owner, 'novel_comment') then
        insert into public.notifications as n (user_id, type, actor_id, novel_id, data)
        values (v_owner, 'novel_comment', new.user_id, new.novel_id, '{"count":1}')
        on conflict (user_id, novel_id) where type = 'novel_comment' and read_at is null
        do update set actor_id = excluded.actor_id, created_at = now(),
                      data = jsonb_build_object('count', coalesce((n.data ->> 'count')::int, 1) + 1);
      end if;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.moderation_status <> old.moderation_status and (new.moderation_status = 'rejected'
      or (old.moderation_status = 'approved' and new.moderation_status in ('pending','flagged'))) then
      delete from public.notifications where comment_id = new.id and type in ('comment_reply','comment_reaction');
      if new.user_id is not null and new.moderation_status in ('flagged','rejected') then
        if new.moderation_status = 'rejected' then
          select decision_reason into v_reason from public.moderation_queue q
          where q.target_type = 'comment' and q.target_id = new.id and q.status = 'rejected'
          order by q.decided_at desc nulls last, q.created_at desc, q.id limit 1;
        end if;
        insert into public.notifications (user_id, type, novel_id, chapter_id, comment_id, data)
        values (new.user_id, 'comment_hidden', new.novel_id, new.chapter_id, new.id,
          jsonb_build_object('status', new.moderation_status, 'reason', coalesce(v_reason,
            case when new.moderation_status = 'flagged' then 'Bình luận đang được xem xét sau khi có báo cáo'
              else 'Bình luận đã bị ẩn' end)));
      end if;
    end if;
    if new.deleted_at is not null and old.deleted_at is null and new.parent_id is not null then
      update public.comments set reply_count = greatest(reply_count - 1, 0) where id = new.parent_id;
    end if;
  elsif tg_op = 'DELETE' then
    if old.parent_id is not null and old.deleted_at is null then
      update public.comments set reply_count = greatest(reply_count - 1, 0) where id = old.parent_id;
    end if;
    delete from public.reports where target_type = 'comment' and target_id = old.id;
    delete from public.moderation_queue where target_type = 'comment' and target_id = old.id;
  end if;
  return null;
end $$;
