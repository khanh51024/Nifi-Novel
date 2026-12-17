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

revoke execute on function private.rating_novel(uuid, uuid, text), private.rating_json(public.novel_ratings, uuid)
  from public, anon, authenticated;
revoke execute on function api.save_novel_rating(uuid, uuid, text, int, text), api.delete_rating(uuid, uuid),
  api.remove_novel_rating(uuid, uuid, text), api.list_novel_ratings(uuid, text, timestamptz, uuid, int)
  from public, anon, authenticated;
grant execute on function api.save_novel_rating(uuid, uuid, text, int, text), api.delete_rating(uuid, uuid),
  api.remove_novel_rating(uuid, uuid, text), api.list_novel_ratings(uuid, text, timestamptz, uuid, int)
  to service_role;
