-- P5-01: Studio novel mutations, private previews and owner-only reads.

alter table public.novels add constraint novels_cover_own_directory
  check (cover_path is null or split_part(cover_path, '/', 1) = id::text);
alter table public.novel_revisions
  add constraint novel_revisions_cover_own_directory
    check (cover_path is null or split_part(cover_path, '/', 1) = novel_id::text),
  add column source_lang public.lang,
  add column origin_lang public.lang,
  add constraint novel_revisions_origin_lang_check
    check (origin_lang is null or source_lang is not distinct from 'vi'::public.lang);

create index studio_novels_page_idx on public.novels (uploader_id, created_at desc, id desc)
  where deleted_at is null;
create index studio_novel_decisions_idx on public.moderation_queue (target_id, decided_at desc, id desc)
  where target_type = 'novel' and status in ('approved', 'rejected') and decided_at is not null;

create function private.studio_novel_genres(p_data jsonb) returns smallint[]
language plpgsql stable set search_path = '' as $$
declare v_genres smallint[]; v_count int;
begin
  if not (p_data ? 'genre_slugs') then
    return array(select jsonb_array_elements_text(p_data -> 'genre_ids')::smallint);
  end if;
  select array_agg(distinct g.id), count(g.id)
    into v_genres, v_count
    from jsonb_array_elements_text(p_data -> 'genre_slugs') s(slug)
    join public.genres g on g.slug = s.slug and g.is_active;
  if v_count <> jsonb_array_length(p_data -> 'genre_slugs')
     or cardinality(v_genres) is distinct from v_count or v_count not between 1 and 5 then
    perform private.raise('PT400', 'Chọn từ 1 đến 5 thể loại hợp lệ');
  end if;
  return v_genres;
end $$;

-- Old revisions have no language override. Their queued hashes and approval behavior still apply.
create or replace function private.queue_target_hash(q public.moderation_queue) returns bytea
language sql stable security definer set search_path = '' as $$
  select case
    when q.target_type = 'glossary_term' then (
      select private.content_hash(jsonb_build_array(t.source_term, t.target_term, t.term_type,
        t.aliases, t.note, t.priority)::text)
      from public.glossary_terms t where t.id = q.target_id
    )
    when q.target_type = 'novel' and q.revision_id is not null then coalesce((
      select private.content_hash(jsonb_build_array(encode(private.p4_previous_queue_target_hash(q), 'hex'),
        r.source_lang, r.origin_lang)::text)
      from public.novel_revisions r where r.id = q.revision_id and r.source_lang is not null
    ), private.p4_previous_queue_target_hash(q))
    else private.p4_previous_queue_target_hash(q)
  end
$$;

create function private.studio_apply_revision_language() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.novels set source_lang = new.source_lang, origin_lang = new.origin_lang
  where id = new.novel_id;
  return null;
end $$;

create trigger studio_apply_revision_language after update of status on public.novel_revisions
for each row when (new.status = 'approved' and old.status <> 'approved' and new.source_lang is not null)
execute function private.studio_apply_revision_language();

create function private.studio_sync_glossary_language() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.glossaries (scope, novel_id, source_lang) values ('novel', new.id, new.source_lang)
  on conflict (novel_id) where scope = 'novel'
  do update set source_lang = excluded.source_lang;
  return null;
end $$;

create trigger studio_sync_glossary_language after update of source_lang on public.novels
for each row when (new.source_lang <> old.source_lang and new.source_lang <> 'vi')
execute function private.studio_sync_glossary_language();

create function private.studio_assert_novel_actor(p_actor uuid, p_owner uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.has_role(p_actor, 'admin')
     and (p_actor is distinct from p_owner or not private.has_role(p_actor, 'author')) then
    perform private.raise('PT403', 'Cần quyền tác giả của truyện hoặc quyền quản trị');
  end if;
end $$;

create function private.studio_lock_novel(p_actor uuid, p_novel uuid) returns public.novels
language plpgsql set search_path = '' as $$
declare n public.novels;
begin
  select * into n from public.novels where id = p_novel and deleted_at is null for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy truyện'); end if;
  perform private.studio_assert_novel_actor(p_actor, n.uploader_id);
  return n;
end $$;

create function private.studio_novel_pending_edit(n public.novels) returns boolean
language sql stable set search_path = '' as $$
  select n.moderation_status = 'pending'
    or exists (select 1 from public.novel_revisions where novel_id = n.id and status = 'pending')
    or exists (select 1 from public.moderation_queue
               where target_type = 'novel' and target_id = n.id and status = 'pending'
                 and source = 'appeal' and revision_id is null)
$$;

create function api.resolve_studio_novel(p_actor uuid, p_novel uuid, p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.novels;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  if p_novel is not null then
    select * into n from public.novels where id = p_novel and deleted_at is null;
  else
    select * into n from public.novels where slug = p_slug and deleted_at is null;
  end if;
  if not found then perform private.raise('PT404', 'Không tìm thấy truyện'); end if;
  perform private.studio_assert_novel_actor(p_actor, n.uploader_id);
  return jsonb_build_object('id', n.id, 'slug', n.slug, 'isPublished', n.moderation_status = 'approved',
    'pendingReview', private.studio_novel_pending_edit(n));
end $$;

create or replace function api.create_novel(p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_slug text; v_base text; i int := 0;
  v_day timestamptz := private.vn_today()::timestamp at time zone 'Asia/Ho_Chi_Minh';
  v_hits int;
  v_genres smallint[];
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  if not private.has_role(p_actor, 'author') and not private.has_role(p_actor, 'admin') then
    perform private.raise('PT403', 'Cần quyền tác giả');
  end if;
  if not coalesce((p_data ->> 'rights_confirmed')::boolean, false) then
    perform private.raise('PT400', 'Cần xác nhận có quyền đăng tải nội dung');
  end if;
  if p_data ->> 'origin_lang' is not null and p_data ->> 'source_lang' is distinct from 'vi' then
    perform private.raise('PT400', 'Ngôn ngữ gốc chỉ áp dụng cho bản truyện tiếng Việt');
  end if;
  v_genres := private.studio_novel_genres(p_data);
  -- Count API creations only. Seeded and imported rows do not consume the actor's quota.
  insert into private.rate_limit as r (key, window_start, hits)
  values ('novel_create:' || p_actor, v_day, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if v_hits > 5 then
    raise sqlstate 'PT429' using message = 'Đã hết lượt tạo truyện hôm nay',
      detail = greatest(1, ceil(extract(epoch from (v_day + interval '24 hours' - now())))::int)::text;
  end if;

  v_base := coalesce(nullif(private.slugify(p_data ->> 'title'), ''), 'truyen');
  v_slug := v_base;
  loop
    if not exists (select 1 from public.novel_slug_history where old_slug = v_slug) then
      insert into public.novels (slug, title, title_original, alt_titles, author_name, uploader_id, source_lang,
                                 origin_lang, status, is_mature, description, rights_confirmed_at)
      values (v_slug, normalize(trim(p_data ->> 'title'), NFC), p_data ->> 'title_original',
              coalesce(array(select jsonb_array_elements_text(p_data -> 'alt_titles')), '{}'),
              p_data ->> 'author_name', p_actor, (p_data ->> 'source_lang')::public.lang,
              (p_data ->> 'origin_lang')::public.lang, coalesce((p_data ->> 'status')::public.novel_status, 'ongoing'),
              coalesce((p_data ->> 'is_mature')::boolean, false), normalize(p_data ->> 'description', NFC), now())
      on conflict (slug) do nothing returning id into v_id;
      exit when found;
    end if;
    i := i + 1;
    v_slug := v_base || '-' || i;
  end loop;

  perform private.set_novel_genres(v_id, v_genres);
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end $$;

create or replace function api.update_novel(p_actor uuid, p_novel uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n public.novels; v_rev uuid; v_admin_edit boolean;
  v_source public.lang; v_origin public.lang;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  n := private.studio_lock_novel(p_actor, p_novel);
  v_admin_edit := n.uploader_id <> p_actor;
  if n.moderation_status = 'pending' then
    raise sqlstate 'PT409' using message = 'Truyện đang chờ duyệt', detail = 'PENDING_REVIEW';
  end if;
  if p_data ->> 'cover_path' is not null
     and p_data ->> 'cover_path' !~ ('^' || p_novel::text || '/[a-f0-9]{16,64}\.webp$') then
    perform private.raise('PT400', 'Đường dẫn ảnh bìa không hợp lệ');
  end if;
  if p_data ? 'status' then
    update public.novels set status = (p_data ->> 'status')::public.novel_status where id = p_novel;
  end if;
  if p_data ?| array['genre_ids', 'genre_slugs'] then
    perform private.set_novel_genres(p_novel, private.studio_novel_genres(p_data));
  end if;
  if not (p_data ?| array['title','title_original','alt_titles','author_name','description','cover_path',
                           'is_mature','source_lang','origin_lang']) then
    return jsonb_build_object('mode', 'direct');
  end if;
  if private.studio_novel_pending_edit(n) then
    raise sqlstate 'PT409' using message = 'Đã có nội dung đang chờ duyệt', detail = 'PENDING_REVIEW';
  end if;
  v_source := coalesce((p_data ->> 'source_lang')::public.lang, n.source_lang);
  v_origin := case when p_data ? 'origin_lang' then (p_data ->> 'origin_lang')::public.lang
                   when v_source = 'vi' then n.origin_lang end;
  if v_source <> 'vi' and v_origin is not null then
    perform private.raise('PT400', 'Ngôn ngữ gốc chỉ áp dụng cho bản truyện tiếng Việt');
  end if;

  -- A cover stored in covers-draft still needs review, including one uploaded by an administrator.
  if n.moderation_status in ('draft', 'rejected')
     or (v_admin_edit and not (p_data ? 'cover_path')) then
    update public.novels set
      title = coalesce(normalize(p_data ->> 'title', NFC), title),
      title_original = case when p_data ? 'title_original' then p_data ->> 'title_original' else title_original end,
      alt_titles = case when p_data ? 'alt_titles' then array(select jsonb_array_elements_text(p_data -> 'alt_titles')) else alt_titles end,
      author_name = case when p_data ? 'author_name' then p_data ->> 'author_name' else author_name end,
      description = case when p_data ? 'description' then normalize(p_data ->> 'description', NFC) else description end,
      cover_path = case when p_data ? 'cover_path' then p_data ->> 'cover_path' else cover_path end,
      is_mature = coalesce((p_data ->> 'is_mature')::boolean, is_mature),
      source_lang = v_source, origin_lang = v_origin
    where id = p_novel;
    if v_admin_edit then
      insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
      values (p_actor, 'STAFF_EDIT', 'novels', p_novel::text, to_jsonb(n), p_data);
      perform private.notify(n.uploader_id, 'moderation_result', jsonb_build_object('event', 'staff_edit'), p_novel);
    end if;
    return jsonb_build_object('mode', 'direct');
  end if;

  insert into public.novel_revisions (novel_id, proposed_by, title, title_original, alt_titles, author_name,
                                      description, cover_path, is_mature, source_lang, origin_lang)
  values (p_novel, p_actor,
          coalesce(normalize(p_data ->> 'title', NFC), n.title),
          case when p_data ? 'title_original' then p_data ->> 'title_original' else n.title_original end,
          case when p_data ? 'alt_titles' then array(select jsonb_array_elements_text(p_data -> 'alt_titles')) else n.alt_titles end,
          case when p_data ? 'author_name' then p_data ->> 'author_name' else n.author_name end,
          case when p_data ? 'description' then normalize(p_data ->> 'description', NFC) else n.description end,
          case when p_data ? 'cover_path' then p_data ->> 'cover_path' else n.cover_path end,
          coalesce((p_data ->> 'is_mature')::boolean, n.is_mature),
          case when p_data ?| array['source_lang','origin_lang'] then v_source end,
          case when p_data ?| array['source_lang','origin_lang'] then v_origin end)
  returning id into v_rev;
  perform private.enqueue('novel', p_novel, 'revision', v_rev, 1);
  return jsonb_build_object('mode', 'revision', 'revisionId', v_rev);
end $$;

create or replace function api.submit_novel(p_actor uuid, p_novel uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare n public.novels; v_check text; v_missing text[];
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  n := private.studio_lock_novel(p_actor, p_novel);
  if n.moderation_status not in ('draft', 'rejected') or exists (
    select 1 from public.moderation_queue where target_type = 'novel' and target_id = p_novel
      and status = 'pending' and source = 'appeal'
  ) then
    perform private.raise('PT409', 'Truyện không ở trạng thái có thể gửi duyệt');
  end if;
  v_missing := array_remove(array[
    case when nullif(btrim(n.description), '') is null then 'description' end,
    case when n.cover_path is null then 'cover' end,
    case when not exists (select 1 from public.novel_genres where novel_id = p_novel) then 'genres' end
  ], null);
  if cardinality(v_missing) > 0 then
    raise sqlstate 'PT400' using message = 'Cần có mô tả, ảnh bìa và ít nhất một thể loại',
      detail = to_json(v_missing)::text;
  end if;
  perform private.enforce_rate_limit('submit:' || p_actor, private.role_limit(p_actor, 'rate.submit_per_hour', 5), 3600);
  v_check := private.check_banned_terms(concat_ws(' ', n.title, n.author_name, n.description));
  if v_check = 'block' then perform private.raise('PT422', 'Nội dung chứa từ ngữ bị cấm'); end if;
  update public.novels set moderation_status = 'pending' where id = p_novel;
  return private.enqueue('novel', p_novel, 'submit', null, case when v_check = 'review' then 5 else 1 end,
                         case when v_check = 'review' then '{"keyword":"review"}'::jsonb end);
end $$;

create or replace function api.set_novel_hidden(p_actor uuid, p_novel uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_lock_novel(p_actor, p_novel);
  update public.novels set author_hidden = p_hidden where id = p_novel;
end $$;

create or replace function api.delete_novel(p_actor uuid, p_novel uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_lock_novel(p_actor, p_novel);
  update public.novels set deleted_at = now() where id = p_novel;
  delete from public.moderation_queue where target_type = 'novel' and target_id = p_novel and status = 'pending';
  update public.novel_revisions set status = 'withdrawn', decided_at = now()
  where novel_id = p_novel and status = 'pending';
end $$;

create function api.withdraw_studio_submission(p_actor uuid, p_target_type public.target_type, p_target uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_novel uuid; q public.moderation_queue;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  if p_target_type is null or p_target_type not in ('novel', 'chapter') then
    perform private.raise('PT400', 'Loại nội dung không hợp lệ');
  end if;
  if p_target_type = 'novel' then
    perform private.studio_lock_novel(p_actor, p_target);
  else
    select novel_id into v_novel from public.chapters where id = p_target and deleted_at is null;
    if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
    perform private.studio_lock_novel(p_actor, v_novel);
    perform 1 from public.chapters where id = p_target and deleted_at is null for update;
    if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  end if;

  select * into q from public.moderation_queue
    where target_type = p_target_type and target_id = p_target and status = 'pending' and source in ('submit','revision')
    order by (revision_id is not null), created_at, id limit 1 for update;
  if not found then perform private.raise('PT409', 'Không có nội dung chờ duyệt để rút lại'); end if;
  delete from public.moderation_queue where id = q.id;
  if q.revision_id is not null then
    if p_target_type = 'novel' then
      update public.novel_revisions set status = 'withdrawn', decided_at = now()
        where id = q.revision_id and novel_id = p_target and status = 'pending';
    else
      update public.chapter_revisions set status = 'withdrawn', decided_at = now()
        where id = q.revision_id and chapter_id = p_target and status = 'pending';
    end if;
    return 'revision';
  end if;
  if p_target_type = 'novel' then
    update public.novels set moderation_status = 'draft' where id = p_target and moderation_status = 'pending';
  else
    update public.chapters set moderation_status = 'draft' where id = p_target and moderation_status = 'pending';
  end if;
  return 'submission';
end $$;

-- Preserve the original RPC's void response for existing callers.
create or replace function api.withdraw_submission(p_actor uuid, p_target_type public.target_type, p_target uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform api.withdraw_studio_submission(p_actor, p_target_type, p_target);
end $$;

create function private.studio_novel_item(p_novel public.novels) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', n.id, 'slug', n.slug, 'title', n.title, 'status', n.status, 'state', n.moderation_status,
    'isMature', n.is_mature, 'isHidden', n.author_hidden, 'createdAt', n.created_at, 'updatedAt', n.updated_at,
    'coverPath', case when n.moderation_status = 'approved' then n.cover_path end,
    'coverPreviewPath', case
      when r.cover_path is distinct from n.cover_path and r.cover_path is not null then r.cover_path
      when n.moderation_status <> 'approved' then n.cover_path end,
    'genres', coalesce((
      select jsonb_agg(g.slug order by g.slug)
      from public.novel_genres ng join public.genres g on g.id = ng.genre_id where ng.novel_id = n.id
    ), '[]'::jsonb),
    'chapterCounts', ch.counts, 'viewsTotal', coalesce(s.view_count, 0),
    'pendingRevision', case when r.id is not null then jsonb_build_object('id', r.id, 'createdAt', r.created_at) end,
    'lastDecision', case when q.id is not null then jsonb_build_object(
      'queueId', q.id, 'approved', q.status = 'approved', 'reason', q.decision_reason, 'decidedAt', q.decided_at,
      'canAppeal', q.status = 'rejected' and q.source <> 'appeal'
        and not exists (select 1 from public.moderation_queue a where a.appeal_of = q.id)
        and not exists (
          select 1 from public.moderation_queue p
          where p.target_type = 'novel' and p.target_id = n.id and p.status = 'pending'
            and p.revision_id is not distinct from q.revision_id
        )
        and (q.revision_id is null or r.id is null)
    ) end
  )
  from (select (p_novel).*) n
  left join public.novel_stats s on s.novel_id = n.id
  left join public.novel_revisions r on r.novel_id = n.id and r.status = 'pending'
  left join lateral (
    select m.* from public.moderation_queue m
    where m.target_type = 'novel' and m.target_id = n.id
      and m.status in ('approved', 'rejected') and m.decided_at is not null
    order by m.decided_at desc, m.id desc limit 1
  ) q on true
  cross join lateral (
    select jsonb_build_object(
      'draft', count(*) filter (where c.moderation_status = 'draft'),
      'pending', count(*) filter (where c.moderation_status = 'pending'),
      'published', count(*) filter (where c.moderation_status = 'approved'),
      'rejected', count(*) filter (where c.moderation_status = 'rejected')
    ) as counts
    from public.chapters c where c.novel_id = n.id and c.deleted_at is null
  ) ch
$$;

create function api.list_studio_novels(p_actor uuid, p_state public.moderation_status,
  p_after_at timestamptz, p_after_id uuid, p_limit int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_items jsonb;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_assert_novel_actor(p_actor, p_actor);
  if p_limit is null or p_limit not between 1 and 50
     or (p_after_at is null) <> (p_after_id is null) then
    perform private.raise('PT400', 'Thông tin phân trang không hợp lệ');
  end if;

  select coalesce(jsonb_agg(private.studio_novel_item(page.novel) order by page.created_at desc, page.id desc), '[]'::jsonb)
  into v_items
  from (
    select n as novel, n.created_at, n.id from public.novels n
    where n.uploader_id = p_actor and n.deleted_at is null
      and (p_state is null or n.moderation_status = p_state)
      and (p_after_at is null or (n.created_at, n.id) < (p_after_at, p_after_id))
    order by n.created_at desc, n.id desc limit p_limit + 1
  ) page;
  return v_items;
end $$;

create function api.get_studio_novel(p_actor uuid, p_novel uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.novels;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into n from public.novels
  where id = p_novel and deleted_at is null
    and (private.has_role(p_actor, 'admin') or (uploader_id = p_actor and private.has_role(p_actor, 'author')));
  if not found then perform private.raise('PT404', 'Không tìm thấy truyện'); end if;

  perform private.enforce_rate_limit('studio_novel_detail:' || p_actor, 120, 60);
  return private.studio_novel_item(n) || jsonb_build_object(
    'titleOriginal', n.title_original, 'altTitles', n.alt_titles, 'authorName', n.author_name,
    'sourceLang', n.source_lang, 'originLang', n.origin_lang, 'description', n.description,
    'rightsConfirmedAt', n.rights_confirmed_at
  );
end $$;

create function api.get_studio_novel_stats(p_actor uuid, p_novel uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_stats jsonb;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_assert_novel_actor(p_actor, p_actor);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to - p_from > 89 then
    perform private.raise('PT400', 'Chọn khoảng thời gian từ 1 đến 90 ngày');
  end if;
  if not exists (select 1 from public.novels where id = p_novel and uploader_id = p_actor and deleted_at is null) then
    perform private.raise('PT404', 'Không tìm thấy truyện');
  end if;

  select jsonb_build_object(
    'days', jsonb_agg(jsonb_build_object('date', p_from + d.day_offset, 'views', coalesce(s.views, 0)) order by d.day_offset),
    'total', coalesce(sum(s.views), 0))
  into v_stats
  from generate_series(0, p_to - p_from) d(day_offset)
  left join public.novel_daily_stats s on s.novel_id = p_novel and s.day = p_from + d.day_offset;
  return v_stats;
end $$;

revoke all on function private.studio_novel_genres(jsonb), private.studio_apply_revision_language(),
  private.studio_sync_glossary_language(), private.studio_assert_novel_actor(uuid, uuid),
  private.studio_lock_novel(uuid, uuid), private.studio_novel_pending_edit(public.novels),
  private.studio_novel_item(public.novels)
  from public, anon, authenticated, service_role;

revoke all on function api.resolve_studio_novel(uuid, uuid, text),
  api.withdraw_studio_submission(uuid, public.target_type, uuid),
  api.list_studio_novels(uuid, public.moderation_status, timestamptz, uuid, int),
  api.get_studio_novel(uuid, uuid),
  api.get_studio_novel_stats(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function api.resolve_studio_novel(uuid, uuid, text),
  api.withdraw_studio_submission(uuid, public.target_type, uuid),
  api.list_studio_novels(uuid, public.moderation_status, timestamptz, uuid, int),
  api.get_studio_novel(uuid, uuid),
  api.get_studio_novel_stats(uuid, uuid, date, date) to service_role;
