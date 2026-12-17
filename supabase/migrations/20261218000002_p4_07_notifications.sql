create index notifications_user_keyset_idx on public.notifications(user_id, created_at desc, id desc);

create function api.list_notifications(p_actor uuid, p_type public.notification_type,
  p_unread_only boolean, p_after_created_at timestamptz, p_after_id bigint, p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  if p_limit is null or p_limit not between 1 and 50
    or (p_after_id is null) <> (p_after_created_at is null) or p_after_id <= 0 then
    perform private.raise('PT400', 'Tham số phân trang thông báo không hợp lệ');
  end if;
  perform private.enforce_rate_limit('notifications_list:' || p_actor, 60, 60);

  return (
    with page as materialized (
      select n.*, v.id as visible_novel_id, v.slug, v.title as novel_title,
        ch.id as visible_chapter_id, ch.number, ch.title as chapter_title
      from public.notifications n
      left join public.comments c on c.id = n.comment_id
      left join public.comments parent on parent.id = c.parent_id
      -- Existing moderation writers store a chapter target in data rather than chapter_id.
      left join public.chapters ch on ch.id = coalesce(n.chapter_id, c.chapter_id,
        case when n.type = 'moderation_result' and n.data->>'targetType' = 'chapter'
          and pg_input_is_valid(n.data->>'targetId', 'uuid') then (n.data->>'targetId')::uuid end)
      left join public.novels v on v.id = coalesce(n.novel_id, c.novel_id, ch.novel_id)
      where n.user_id = p_actor
        and (p_type is null or n.type = p_type)
        and (not coalesce(p_unread_only, false) or n.read_at is null)
        and (p_after_id is null or (n.created_at, n.id) < (p_after_created_at, p_after_id))
        and (c.id is null or (c.novel_id = v.id and private.community_comment_visible(c, p_actor)
          and (c.chapter_id is null or c.chapter_id = ch.id)
          and (c.parent_id is null or private.community_comment_visible(parent, p_actor))))
        and (ch.id is null or ch.novel_id = v.id)
        and (v.id is null or private.community_scope_visible(p_actor, v.id, ch.id)
          -- Novel owners can read their moderation targets in Studio, including rejected work.
          or (n.type = 'moderation_result' and v.uploader_id = p_actor and c.id is null))
        and (n.type <> 'moderation_result' or case n.data->>'targetType'
          when 'chapter' then ch.id::text = n.data->>'targetId'
          when 'novel' then v.id::text = n.data->>'targetId'
          else true end)
      order by n.created_at desc, n.id desc
      limit p_limit + 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'type', n.type, 'createdAt', n.created_at, 'readAt', n.read_at,
      'commentId', n.comment_id, 'data', n.data,
      'actor', case when p.id is not null then jsonb_build_object(
        'id', p.id, 'username', p.username, 'displayName', p.display_name, 'avatarUrl', p.avatar_path) end,
      'novel', case when n.visible_novel_id is not null then jsonb_build_object(
        'id', n.visible_novel_id, 'slug', n.slug, 'title', n.novel_title) end,
      'chapter', case when n.visible_chapter_id is not null then jsonb_build_object(
        'id', n.visible_chapter_id, 'number', n.number, 'title', n.chapter_title) end)
      order by n.created_at desc, n.id desc), '[]'::jsonb)
    from page n left join public.profiles p on p.id = n.actor_id
  );
end $$;

create function api.count_unread_notifications(p_actor uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('notifications_unread:' || p_actor, 120, 60);
  return (select count(*) from public.notifications where user_id = p_actor and read_at is null);
end $$;

create function api.mark_notifications_read_checked(p_actor uuid, p_ids bigint[])
returns int language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  if p_ids is not null and (cardinality(p_ids) not between 1 and 100
    or exists (select 1 from unnest(p_ids) id where id is null or id <= 0)) then
    perform private.raise('PT400', 'Danh sách mã thông báo không hợp lệ');
  end if;
  perform private.enforce_rate_limit('notifications_read:' || p_actor, 30, 60);
  return api.mark_notifications_read(p_actor, p_ids);
end $$;

revoke execute on function api.list_notifications(uuid, public.notification_type, boolean, timestamptz, bigint, int),
  api.count_unread_notifications(uuid), api.mark_notifications_read_checked(uuid, bigint[])
  from public, anon, authenticated;
grant execute on function api.list_notifications(uuid, public.notification_type, boolean, timestamptz, bigint, int),
  api.count_unread_notifications(uuid), api.mark_notifications_read_checked(uuid, bigint[])
  to service_role;
