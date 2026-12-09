-- The service session has no end-user JWT. Apply the reader's maturity setting explicitly.
create function private.library_novel_visible(p_actor uuid, p_novel uuid)
returns boolean language sql stable set search_path = '' as
$$
  select exists (
    select 1 from public.novels n
    where n.id = p_novel and private.novel_public(n.id)
      and (not n.is_mature or exists (
        select 1 from public.user_settings s where s.user_id = p_actor and s.show_mature
      ))
  )
$$;

revoke all on function private.library_novel_visible(uuid, uuid) from public, anon, authenticated;

-- Keep the original signature for existing callers. This overload binds the route's novel
-- to the chapter before delegating to the existing client_ts upsert.
create function api.save_progress(p_actor uuid, p_novel uuid, p_chapter uuid, p_paragraph int,
  p_percent real, p_client_ts timestamptz) returns boolean
language plpgsql security definer set search_path = '' as
$$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('progress:' || p_actor, 30, 60);

  perform 1
    from public.chapters c join public.novels n on n.id = c.novel_id
    where c.id = p_chapter and c.novel_id = p_novel
      and c.moderation_status = 'approved' and c.deleted_at is null
      and private.library_novel_visible(p_actor, n.id)
    for share of c, n;
  if not found then
    perform private.raise('PT404', 'Không tìm thấy chương');
  end if;
  return api.save_progress(p_actor, p_chapter, p_paragraph, p_percent, p_client_ts);
end
$$;

create or replace function api.delete_progress(p_actor uuid, p_novel uuid) returns void
language plpgsql security definer set search_path = '' as
$$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('progress_delete:' || p_actor, 30, 60);

  if p_novel is null then
    delete from public.reading_progress where user_id = p_actor;
  else
    delete from public.reading_progress where user_id = p_actor and novel_id = p_novel;
  end if;
end
$$;

create or replace function api.set_favorite(p_actor uuid, p_novel uuid, p_on boolean, p_notify boolean default true)
returns void language plpgsql security definer set search_path = '' as
$$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('favorite:' || p_actor, 30, 60);

  if p_on then
    if not private.library_novel_visible(p_actor, p_novel) then
      perform private.raise('PT404', 'Không tìm thấy truyện');
    end if;
    insert into public.favorites as f (user_id, novel_id, notify_new_chapter)
    values (p_actor, p_novel, coalesce(p_notify, true))
    on conflict (user_id, novel_id) do update set notify_new_chapter = p_notify
    where p_notify is not null and f.notify_new_chapter is distinct from p_notify;
  else
    delete from public.favorites where user_id = p_actor and novel_id = p_novel;
  end if;
end
$$;

create or replace function api.add_bookmark(p_actor uuid, p_chapter uuid, p_paragraph int, p_excerpt text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as
$$
declare
  v_novel uuid;
  v_bookmark uuid;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('bookmark_create:' || p_actor, 30, 60);

  select c.novel_id into v_novel
    from public.chapters c join public.novels n on n.id = c.novel_id
    where c.id = p_chapter and c.moderation_status = 'approved' and c.deleted_at is null
      and private.library_novel_visible(p_actor, n.id)
    for share of c, n;
  if not found then
    perform private.raise('PT404', 'Không tìm thấy chương');
  end if;

  insert into public.bookmarks (user_id, novel_id, chapter_id, paragraph_index, excerpt, note)
  values (p_actor, v_novel, p_chapter, p_paragraph, left(p_excerpt, 80), p_note)
  returning id into v_bookmark;
  return v_bookmark;
end
$$;

create function api.update_bookmark_note(p_actor uuid, p_bookmark uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as
$$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('bookmark_note:' || p_actor, 30, 60);

  update public.bookmarks set note = p_note
  where id = p_bookmark and user_id = p_actor;
  if not found then
    perform private.raise('PT404', 'Không tìm thấy dấu trang');
  end if;
end
$$;

create function api.delete_bookmark(p_actor uuid, p_bookmark uuid, p_require_existing boolean)
returns void language plpgsql security definer set search_path = '' as
$$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('bookmark_delete:' || p_actor, 30, 60);

  delete from public.bookmarks where id = p_bookmark and user_id = p_actor;
  if not found and p_require_existing then
    perform private.raise('PT404', 'Không tìm thấy dấu trang');
  end if;
end
$$;

create or replace function api.delete_bookmark(p_actor uuid, p_bookmark uuid)
returns void language sql security definer set search_path = '' as
$$ select api.delete_bookmark(p_actor, p_bookmark, false) $$;

create or replace function api.update_settings(p_actor uuid, p_reader jsonb, p_voice jsonb, p_notify jsonb,
  p_show_mature boolean, p_birth_year_confirmed boolean default false) returns void
language plpgsql security definer set search_path = '' as
$$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('reader_settings:' || p_actor, 30, 60);
  if p_show_mature and not coalesce(p_birth_year_confirmed, false) then
    perform private.raise('PT400', 'Cần xác nhận đủ 18 tuổi để xem nội dung 18+');
  end if;

  insert into public.user_settings as s (user_id, reader, voice, notify, show_mature)
  values (p_actor, coalesce(p_reader, '{}'), coalesce(p_voice, '{}'), coalesce(p_notify, '{}'),
    coalesce(p_show_mature, false))
  on conflict (user_id) do update set
    reader = coalesce(p_reader, s.reader),
    voice = coalesce(p_voice, s.voice),
    notify = coalesce(p_notify, s.notify),
    show_mature = coalesce(p_show_mature, s.show_mature);
end
$$;

revoke all on function api.save_progress(uuid, uuid, uuid, int, real, timestamptz),
  api.update_bookmark_note(uuid, uuid, text),
  api.delete_bookmark(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function api.save_progress(uuid, uuid, uuid, int, real, timestamptz),
  api.update_bookmark_note(uuid, uuid, text),
  api.delete_bookmark(uuid, uuid, boolean)
  to service_role;
