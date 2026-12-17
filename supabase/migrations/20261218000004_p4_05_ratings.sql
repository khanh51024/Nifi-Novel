create function private.rating_novel(p_actor uuid, p_novel uuid, p_slug text)
returns public.novels language plpgsql stable set search_path = '' as $$
declare v_novel public.novels;
begin
  if p_novel is not null then
    select * into v_novel from public.novels where id = p_novel;
  else
    select * into v_novel from public.novels where slug = p_slug;
  end if;
  if not private.community_scope_visible(p_actor, v_novel.id, null) then
    perform private.raise('PT404', 'Không tìm thấy truyện');
  end if;
  return v_novel;
end $$;

create function private.rating_json(r public.novel_ratings, p_actor uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'novelId', r.novel_id, 'user', private.p4_public_user(r.user_id),
    'score', r.score, 'review', r.review, 'moderationStatus', r.moderation_status,
    'isMine', coalesce(r.user_id = p_actor, false), 'createdAt', r.created_at, 'updatedAt', r.updated_at)
$$;

-- Wrap the existing mutation so the response is read in the transaction that saved it.
create function api.save_novel_rating(p_actor uuid, p_novel uuid, p_slug text, p_score int, p_review text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_novel public.novels; v_profile public.profiles; v_rating public.novel_ratings;
begin
  perform private.set_actor(p_actor);
  v_profile := private.assert_active(p_actor);
  v_novel := private.rating_novel(p_actor, p_novel, p_slug);
  p_review := nullif(normalize(trim(p_review), NFC), '');
  if p_review is not null and v_profile.muted_until > now() then
    raise exception using errcode = 'PT403', message = 'Bạn đang bị hạn chế viết bình luận, nhận xét',
      detail = case when isfinite(v_profile.muted_until)
        then to_jsonb(v_profile.muted_until) #>> '{}' else 'infinity' end;
  end if;
  perform api.rate_novel(p_actor, v_novel.id, p_score, p_review);
  select * into strict v_rating from public.novel_ratings where user_id = p_actor and novel_id = v_novel.id;
  return jsonb_build_object('slug', v_novel.slug, 'rating', private.rating_json(v_rating, p_actor));
end $$;

create or replace function api.delete_rating(p_actor uuid, p_novel uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.rating_novel(p_actor, p_novel, null);
  perform private.enforce_rate_limit('rating:' || p_actor, 20, 3600);
  delete from public.novel_ratings where user_id = p_actor and novel_id = p_novel;
end $$;

create function api.remove_novel_rating(p_actor uuid, p_novel uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_novel public.novels;
begin
  v_novel := private.rating_novel(p_actor, p_novel, p_slug);
  perform api.delete_rating(p_actor, v_novel.id);
  return jsonb_build_object('novelId', v_novel.id, 'slug', v_novel.slug);
end $$;

create function api.list_novel_ratings(p_actor uuid, p_slug text, p_after_created_at timestamptz,
  p_after_id uuid, p_limit int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_novel public.novels;
begin
  v_novel := private.rating_novel(p_actor, null, p_slug);
  if p_limit is null or p_limit not between 1 and 50
      or (p_after_created_at is null) <> (p_after_id is null) then
    perform private.raise('PT400', 'Phân trang không hợp lệ');
  end if;
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(private.rating_json(page.rating, p_actor) order by page.created_at desc, page.id desc)
      from (
        select r as rating, r.created_at, r.id from public.novel_ratings r
        where r.novel_id = v_novel.id and r.moderation_status = 'approved'
          and (p_after_id is null or (r.created_at, r.id) < (p_after_created_at, p_after_id))
        order by r.created_at desc, r.id desc
        limit p_limit + 1
      ) page
    ), '[]'::jsonb),
    'mine', (select private.rating_json(r, p_actor) from public.novel_ratings r
      where r.user_id = p_actor and r.novel_id = v_novel.id)
  );
end $$;

create or replace function api.record_auto_moderation_target(p_target_type public.target_type, p_target uuid,
  p_decision public.auto_decision, p_result jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_q uuid; c public.comments; r public.novel_ratings;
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
  elsif p_target_type = 'rating' then
    select * into r from public.novel_ratings where id = p_target for update;
    if not found then return 'skipped'; end if;
    if (p_result->>'bodyHash') is distinct from encode(private.content_hash(r.review), 'hex')
      or (p_result->>'updatedAt')::timestamptz is distinct from r.updated_at then
      return 'skipped';
    end if;
    -- A staff decision and its rating update can share the same transaction timestamp.
    if exists (select 1 from public.moderation_queue q
      where q.target_type = 'rating' and q.target_id = p_target and q.status <> 'pending'
        and q.reviewer_id is not null and q.decided_at >= r.updated_at) then
      return 'skipped';
    end if;
    p_result := p_result - 'bodyHash' - 'updatedAt';
  end if;
  select id into v_q from public.moderation_queue
   where target_type = p_target_type and target_id = p_target and status = 'pending' and revision_id is null;
  if v_q is null then
    if p_decision = 'approve' then return 'ok'; end if;
    if p_target_type <> 'comment' and private.target_owner(p_target_type, p_target) is null then return 'skipped'; end if;
    v_q := private.enqueue(p_target_type, p_target, 'ai_flag', null, 3, p_result);
  elsif p_target_type in ('comment','rating') then
    -- Some staff decisions lock the queue first. Yield when one is already in progress.
    perform 1 from public.moderation_queue where id = v_q and status = 'pending' for update skip locked;
    if not found then return 'skipped'; end if;
  end if;
  if p_target_type = 'comment' and p_decision in ('review', 'error') and c.moderation_status = 'approved' then
    update public.comments set moderation_status = 'pending' where id = p_target;
  end if;
  return api.record_auto_moderation(v_q, p_decision, p_result);
end $$;

revoke execute on function private.rating_novel(uuid, uuid, text), private.rating_json(public.novel_ratings, uuid)
  from public, anon, authenticated;
revoke execute on function api.save_novel_rating(uuid, uuid, text, int, text), api.delete_rating(uuid, uuid),
  api.remove_novel_rating(uuid, uuid, text), api.list_novel_ratings(uuid, text, timestamptz, uuid, int),
  api.record_auto_moderation_target(public.target_type, uuid, public.auto_decision, jsonb)
  from public, anon, authenticated;
grant execute on function api.save_novel_rating(uuid, uuid, text, int, text), api.delete_rating(uuid, uuid),
  api.remove_novel_rating(uuid, uuid, text), api.list_novel_ratings(uuid, text, timestamptz, uuid, int),
  api.record_auto_moderation_target(public.target_type, uuid, public.auto_decision, jsonb)
  to service_role;
