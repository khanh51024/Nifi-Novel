-- Studio chapter writes, read models and duplicate checks.
alter table private.chapter_fingerprints add column duplicate_warning jsonb;

create table private.chapter_revision_fingerprints (
  revision_id uuid primary key references public.chapter_revisions(id) on delete cascade,
  content_hash bytea not null,
  simhash bigint not null,
  duplicate_warning jsonb
);

create index studio_chapter_decisions_idx on public.moderation_queue (target_id, decided_at desc, id desc)
  where target_type = 'chapter' and status in ('approved', 'rejected') and decided_at is not null;

-- Exact matching also finds chapters created before SimHash was available.
create function private.chapter_duplicate_matches(p_chapter uuid, p_owner uuid, p_hash bytea,
  p_simhash bigint, p_distance int default 3)
returns table (chapter_id uuid, novel_id uuid, distance int, exact boolean)
language sql stable set search_path = '' as $$
  select x.chapter_id, x.novel_id, x.distance, x.exact
  from (
    select c.id as chapter_id, c.novel_id, 0 as distance, true as exact
    from public.chapters c join public.novels n on n.id = c.novel_id
    where c.content_hash = p_hash and c.id <> p_chapter and c.deleted_at is null
      and n.uploader_id <> p_owner and n.deleted_at is null
    union all
    select f.chapter_id, f.novel_id, bit_count((f.simhash # p_simhash)::bit(64))::int, false
    from private.chapter_fingerprints f
    join public.chapters c on c.id = f.chapter_id and c.content_hash = f.content_hash
    join public.novels n on n.id = f.novel_id
    where f.chapter_id <> p_chapter and f.content_hash <> p_hash and c.deleted_at is null
      and n.uploader_id <> p_owner and n.deleted_at is null
      and (f.b0 = (p_simhash & 65535)::int or f.b1 = ((p_simhash >> 16) & 65535)::int
        or f.b2 = ((p_simhash >> 32) & 65535)::int or f.b3 = ((p_simhash >> 48) & 65535)::int)
  ) x
  where x.distance <= least(greatest(coalesce(p_distance, 3), 0), 3)
  order by x.exact desc, x.distance, x.chapter_id
  limit 50
$$;

create function private.store_chapter_fingerprint(p_chapter uuid, p_novel uuid, p_hash bytea,
  p_simhash bigint, p_warning jsonb) returns void
language sql set search_path = '' as $$
  insert into private.chapter_fingerprints
    (chapter_id, novel_id, content_hash, simhash, b0, b1, b2, b3, duplicate_warning)
  values (p_chapter, p_novel, p_hash, p_simhash, (p_simhash & 65535)::int, ((p_simhash >> 16) & 65535)::int,
    ((p_simhash >> 32) & 65535)::int, ((p_simhash >> 48) & 65535)::int, p_warning)
  on conflict (chapter_id) do update set content_hash = excluded.content_hash, simhash = excluded.simhash,
    b0 = excluded.b0, b1 = excluded.b1, b2 = excluded.b2, b3 = excluded.b3,
    duplicate_warning = excluded.duplicate_warning, computed_at = now()
$$;

create function api.set_chapter_fingerprint(p_actor uuid, p_chapter uuid, p_content_hash bytea,
  p_simhash bigint, p_max_distance int, p_revision uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.chapters; n public.novels; r public.chapter_revisions; v_hash bytea; v_matches jsonb; v_warning jsonb;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into c from public.chapters where id = p_chapter and deleted_at is null for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  n := private.assert_author_of(p_actor, c.novel_id);
  v_hash := c.content_hash;
  if p_revision is not null then
    select * into r from public.chapter_revisions where id = p_revision and chapter_id = c.id and status = 'pending';
    if not found then perform private.raise('PT404', 'Không tìm thấy bản sửa'); end if;
    v_hash := private.content_hash(r.content);
  end if;
  if p_content_hash is distinct from v_hash then
    perform private.raise('PT409', 'Nội dung chương đã thay đổi, hãy tính lại');
  end if;
  if p_simhash is null then perform private.raise('PT400', 'Thiếu dấu vân tay chương'); end if;
  perform private.enforce_rate_limit('studio_chapter_fingerprint:' || p_actor, 16000, 3600);
  select coalesce(jsonb_agg(jsonb_build_object('chapterId', m.chapter_id, 'novelId', m.novel_id, 'distance', m.distance)
      order by m.exact desc, m.distance, m.chapter_id), '[]'::jsonb),
    case when count(*) > 0 then jsonb_build_object(
      'kind', case when bool_or(m.exact) then 'exact' else 'near' end, 'distance', min(m.distance)) end
  into v_matches, v_warning
  from private.chapter_duplicate_matches(c.id, n.uploader_id, v_hash, p_simhash, p_max_distance) m;

  if p_revision is null then
    perform private.store_chapter_fingerprint(c.id, n.id, v_hash, p_simhash, v_warning);
  else
    insert into private.chapter_revision_fingerprints (revision_id, content_hash, simhash, duplicate_warning)
    values (p_revision, v_hash, p_simhash, v_warning);
    if v_warning is not null then
      update public.moderation_queue
      set priority = greatest(priority, 6), auto_result = coalesce(auto_result, '{}') || jsonb_build_object('duplicate', v_matches)
      where target_type = 'chapter' and target_id = c.id and revision_id = p_revision and status = 'pending';
    end if;
  end if;
  return jsonb_build_object('matches', v_matches);
end $$;

create or replace function api.set_chapter_fingerprint(p_actor uuid, p_chapter uuid, p_content_hash bytea,
  p_simhash bigint, p_max_distance int default 3) returns jsonb
language sql security definer set search_path = '' as $$
  select api.set_chapter_fingerprint(p_actor, p_chapter, p_content_hash, p_simhash, p_max_distance, null)
$$;

create function private.promote_chapter_revision_fingerprint() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.store_chapter_fingerprint(c.id, c.novel_id, f.content_hash, f.simhash, f.duplicate_warning)
  from private.chapter_revision_fingerprints f
  join public.chapters c on c.id = new.chapter_id and c.content_hash = f.content_hash
  where f.revision_id = new.id and c.deleted_at is null;
  return new;
end $$;

create trigger studio_promote_chapter_revision_fingerprint after update of status on public.chapter_revisions
for each row when (new.status = 'approved' and old.status <> 'approved')
execute function private.promote_chapter_revision_fingerprint();

create or replace function api.create_chapters(p_actor uuid, p_novel uuid, p_chapters jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_day timestamptz := date_trunc('day', now(), 'Asia/Ho_Chi_Minh');
  v_ids uuid[] := '{}'; v_hits int; v_last bigint; v_number int; v_id uuid; v_item jsonb;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_lock_novel(p_actor, p_novel);
  if jsonb_typeof(p_chapters) is distinct from 'array' or jsonb_array_length(p_chapters) not between 1 and 200 then
    perform private.raise('PT400', 'Mỗi lần tạo từ 1 đến 200 chương');
  end if;
  insert into private.rate_limit as r (key, window_start, hits)
  values ('chapter_drafts:' || p_actor, v_day, jsonb_array_length(p_chapters))
  on conflict (key, window_start) do update set hits = r.hits + excluded.hits
  returning hits into v_hits;
  if v_hits > 2000 then
    raise sqlstate 'PT429' using message = 'Đã hết lượt tạo chương hôm nay',
      detail = greatest(1, ceil(extract(epoch from (v_day + interval '24 hours' - now())))::int)::text;
  end if;
  select greatest(
    (select max(number) from public.chapters where novel_id = p_novel),
    (select max((item->>'number')::int) from jsonb_array_elements(p_chapters) item), 0)
  into v_last;

  for v_item in select value from jsonb_array_elements(p_chapters) loop
    v_number := (v_item->>'number')::int;
    if v_number is null then
      v_last := v_last + 1;
      v_number := v_last::int;
    end if;
    insert into public.chapters (novel_id, number, title, content, label, volume)
    values (p_novel, v_number,
      coalesce(nullif(normalize(trim(v_item->>'title'), NFC), ''), 'Chương ' || v_number),
      normalize(v_item->>'content', NFC), v_item->>'label', (v_item->>'volume')::smallint)
    returning id into v_id;
    v_ids := array_append(v_ids, v_id);
    if v_item ? 'simhash' then
      perform api.set_chapter_fingerprint(p_actor, v_id, decode(v_item->>'content_hash', 'hex'),
        (v_item->>'simhash')::bigint);
    end if;
  end loop;
  return v_ids;
end $$;

create function api.update_chapter(p_actor uuid, p_chapter uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.chapters; n public.novels; v_novel uuid; v_title text; v_content text; v_result jsonb; v_revision uuid;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select novel_id into v_novel from public.chapters where id = p_chapter and deleted_at is null;
  if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  n := private.studio_lock_novel(p_actor, v_novel);
  select * into c from public.chapters where id = p_chapter and deleted_at is null for update;
  if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  if c.moderation_status = 'pending'
    or exists (select 1 from public.chapter_revisions where chapter_id = c.id and status = 'pending')
    or exists (select 1 from public.moderation_queue where target_type = 'chapter' and target_id = c.id
      and status = 'pending' and source = 'appeal') then
    raise sqlstate 'PT409' using message = 'Chương đang chờ duyệt', detail = 'PENDING_REVIEW';
  end if;
  perform private.enforce_rate_limit('studio_chapter_update:' || p_actor, 120, 60);

  v_title := c.title;
  if p_data ? 'title' then
    v_title := coalesce(nullif(normalize(trim(p_data->>'title'), NFC), ''), 'Chương ' || c.number);
  end if;
  if ((p_data ? 'title' and private.check_banned_terms(v_title) = 'block')
      or (p_data ? 'label' and private.check_banned_terms(p_data->>'label') = 'block')) then
    perform private.raise('PT422', 'Tiêu đề hoặc nhãn chương không phù hợp');
  end if;
  if p_data ?| array['title', 'label', 'volume'] then
    update public.chapters set title = v_title,
      label = case when p_data ? 'label' then p_data->>'label' else c.label end,
      volume = case when p_data ? 'volume' then (p_data->>'volume')::smallint else c.volume end
    where id = c.id;
    if n.uploader_id is distinct from p_actor then
      insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
      values (p_actor, 'STAFF_EDIT', 'chapters', c.id::text,
        jsonb_build_object('title', c.title, 'label', c.label, 'volume', c.volume),
        jsonb_build_object('title', v_title,
          'label', case when p_data ? 'label' then p_data->>'label' else c.label end,
          'volume', case when p_data ? 'volume' then (p_data->>'volume')::smallint else c.volume end));
    end if;
  end if;

  v_content := p_data->>'content';
  v_result := jsonb_build_object('mode', 'direct');
  if v_content is not null and v_content is distinct from c.content then
    if c.moderation_status = 'approved' and private.check_banned_terms(v_content) = 'block' then
      perform private.raise('PT422', 'Nội dung chương không phù hợp');
    end if;
    v_result := api.update_chapter(p_actor, c.id, null, v_content);
    v_revision := (v_result->>'revisionId')::uuid;
    if v_revision is not null then
      perform api.set_chapter_fingerprint(p_actor, c.id, decode(p_data->>'content_hash', 'hex'),
        (p_data->>'simhash')::bigint, 3, v_revision);
    else
      perform api.set_chapter_fingerprint(p_actor, c.id, decode(p_data->>'content_hash', 'hex'),
        (p_data->>'simhash')::bigint);
    end if;
  end if;
  return jsonb_build_object('applied', v_result->>'mode', 'revisionId', v_revision,
    'novelId', n.id, 'isPublished', n.moderation_status = 'approved');
end $$;

create function api.submit_chapters(p_actor uuid, p_novel uuid, p_chapter_ids uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.chapters; n public.novels; f private.chapter_fingerprints;
  v_n int := 0; v_check text; v_matches jsonb; v_duplicate boolean; v_trust int;
begin
  perform private.set_actor(p_actor);
  select trust_level into v_trust from private.assert_active(p_actor);
  n := private.studio_lock_novel(p_actor, p_novel);
  if coalesce(cardinality(p_chapter_ids), 0) not between 1 and 200
    or (select count(*) from public.chapters where novel_id = n.id and deleted_at is null
        and id = any(p_chapter_ids)) <> cardinality(p_chapter_ids) then
    perform private.raise('PT400', 'Danh sách có chương trùng hoặc không thuộc truyện');
  end if;
  if n.moderation_status <> 'approved' and not (n.moderation_status = 'pending' and exists (
    select 1 from public.moderation_queue where target_type = 'novel' and target_id = n.id
      and status = 'pending' and source = 'submit' and revision_id is null
  )) then
    perform private.raise('PT409', 'Truyện phải được gửi duyệt trước hoặc cùng với chương');
  end if;
  perform private.enforce_rate_limit('submit:' || p_actor, 5, 3600);
  for c in select * from public.chapters where novel_id = n.id and id = any(p_chapter_ids)
    and deleted_at is null order by id for update
  loop
    if c.moderation_status not in ('draft', 'rejected') then continue; end if;
    v_check := private.check_banned_terms(concat_ws(' ', c.title, c.label, c.content));
    if v_check = 'block' then perform private.raise('PT422', 'Chương ' || c.number || ' chứa từ ngữ bị cấm'); end if;
    select * into f from private.chapter_fingerprints where chapter_id = c.id and content_hash = c.content_hash;
    if found then
      v_matches := api.set_chapter_fingerprint(p_actor, c.id, c.content_hash, f.simhash)->'matches';
    else
      select coalesce(jsonb_agg(jsonb_build_object('chapterId', m.chapter_id, 'novelId', m.novel_id, 'distance', m.distance)), '[]')
      into v_matches from private.chapter_duplicate_matches(c.id, n.uploader_id, c.content_hash, null) m;
    end if;
    v_duplicate := jsonb_array_length(v_matches) > 0;
    update public.chapters set moderation_status = 'pending' where id = c.id;
    perform private.enqueue('chapter', c.id, 'submit', null,
      case when v_duplicate or v_check = 'review' then 6 when v_trust = 0 then 2 else 0 end,
      jsonb_strip_nulls(jsonb_build_object('duplicate', case when v_duplicate then v_matches end, 'keyword', v_check)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function api.submit_chapters(p_actor uuid, p_chapter_ids uuid[]) returns int
language sql security definer set search_path = '' as $$
  select api.submit_chapters(p_actor, (select novel_id from public.chapters where id = p_chapter_ids[1]), p_chapter_ids)
$$;

create or replace function api.reorder_chapters(p_actor uuid, p_novel uuid, p_order uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_lock_novel(p_actor, p_novel);
  if p_order is null or (select count(*) from public.chapters where novel_id = p_novel and deleted_at is null)
      <> cardinality(p_order)
    or (select count(*) from public.chapters where novel_id = p_novel and deleted_at is null and id = any(p_order))
      <> cardinality(p_order) then
    perform private.raise('PT400', 'Danh sách phải gồm đúng mọi chương của truyện');
  end if;
  perform private.enforce_rate_limit('studio_chapter_order:' || p_actor, 60, 60);
  set constraints public.chapters_novel_number_key deferred;
  update public.chapters c set number = o.ord
    from unnest(p_order) with ordinality o(id, ord) where c.id = o.id and c.number <> o.ord;
  update public.chapters c set number = cardinality(p_order) + q.rn
    from (select id, row_number() over (order by number) rn from public.chapters
          where novel_id = p_novel and deleted_at is not null) q where c.id = q.id;
  set constraints public.chapters_novel_number_key immediate;
end $$;

create function api.delete_studio_chapter(p_actor uuid, p_chapter uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.novels; v_novel uuid;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select novel_id into v_novel from public.chapters where id = p_chapter and deleted_at is null;
  if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  n := private.studio_lock_novel(p_actor, v_novel);
  perform private.enforce_rate_limit('studio_chapter_delete:' || p_actor, 120, 60);
  perform api.delete_chapter(p_actor, p_chapter);
  update public.chapter_revisions set status = 'withdrawn', decided_at = now()
    where chapter_id = p_chapter and status = 'pending';
  return jsonb_build_object('novelId', n.id, 'isPublished', n.moderation_status = 'approved');
end $$;

create function api.limit_studio_chapter_import(p_actor uuid, p_novel uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.studio_lock_novel(p_actor, p_novel);
  perform private.enforce_rate_limit('studio_chapter_import:' || p_actor, 20, 3600);
end $$;

create function private.studio_chapter_item(p_chapter public.chapters, p_detail boolean default false) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'number', c.number, 'title', c.title, 'label', c.label, 'volume', c.volume,
    'publishedAt', c.published_at, 'state', c.moderation_status, 'charCount', c.char_count, 'updatedAt', c.updated_at,
    'duplicateWarning', case when r.id is not null then rf.duplicate_warning else f.duplicate_warning end,
    'pendingRevision', case when r.id is not null then jsonb_build_object('id', r.id, 'createdAt', r.created_at) end,
    'lastDecision', case when q.id is not null then jsonb_build_object(
      'queueId', q.id, 'approved', q.status = 'approved', 'reason', q.decision_reason, 'decidedAt', q.decided_at,
      'canAppeal', q.status = 'rejected' and q.source <> 'appeal'
        and not exists (select 1 from public.moderation_queue a where a.appeal_of = q.id)
        and not exists (select 1 from public.moderation_queue p
          where p.target_type = 'chapter' and p.target_id = c.id and p.status = 'pending'
            and p.revision_id is not distinct from q.revision_id)
        and (q.revision_id is null or r.id is null)
    ) end
  ) || case when p_detail then jsonb_build_object('content', c.content, 'pendingRevisionContent', r.content)
    else '{}'::jsonb end
  from (select (p_chapter).*) c
  left join public.chapter_revisions r on r.chapter_id = c.id and r.status = 'pending'
  left join private.chapter_revision_fingerprints rf on rf.revision_id = r.id
  left join private.chapter_fingerprints f on f.chapter_id = c.id and f.content_hash = c.content_hash
  left join lateral (
    select m.* from public.moderation_queue m where m.target_type = 'chapter' and m.target_id = c.id
      and m.status in ('approved', 'rejected') and m.decided_at is not null
    order by m.decided_at desc, m.id desc limit 1
  ) q on true
$$;

create function api.get_studio_chapter(p_actor uuid, p_chapter uuid, p_staff_session boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.chapters;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select ch.* into c from public.chapters ch join public.novels n on n.id = ch.novel_id
  where ch.id = p_chapter and ch.deleted_at is null and n.deleted_at is null
    and (n.uploader_id = p_actor or (p_staff_session is true and private.is_staff(p_actor)));
  if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
  perform private.enforce_rate_limit('studio_chapter_detail:' || p_actor, 120, 60);
  return private.studio_chapter_item(c, true);
end $$;

create function api.list_studio_chapters(p_actor uuid, p_novel uuid, p_status public.moderation_status,
  p_after int, p_limit int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select uploader_id into v_owner from public.novels where id = p_novel and deleted_at is null;
  if not found then perform private.raise('PT404', 'Không tìm thấy truyện'); end if;
  perform private.studio_assert_novel_actor(p_actor, v_owner);
  perform private.enforce_rate_limit('studio_chapter_list:' || p_actor, 120, 60);
  if p_limit is null or p_limit not between 1 and 200 or p_after <= 0 then
    perform private.raise('PT400', 'Phân trang không hợp lệ');
  end if;
  return (
    select coalesce(jsonb_agg(private.studio_chapter_item(page.chapter) order by page.number), '[]'::jsonb)
    from (
      select c as chapter, c.number from public.chapters c where novel_id = p_novel and deleted_at is null
        and number > coalesce(p_after, 0) and (p_status is null or moderation_status = p_status)
      order by number limit p_limit + 1
    ) page
  );
end $$;

revoke all on private.chapter_revision_fingerprints from public, anon, authenticated;
revoke execute on function
  private.chapter_duplicate_matches(uuid, uuid, bytea, bigint, int),
  private.store_chapter_fingerprint(uuid, uuid, bytea, bigint, jsonb),
  private.promote_chapter_revision_fingerprint(),
  private.studio_chapter_item(public.chapters, boolean)
from public, anon, authenticated;

revoke execute on function
  api.create_chapters(uuid, uuid, jsonb),
  api.set_chapter_fingerprint(uuid, uuid, bytea, bigint, int),
  api.set_chapter_fingerprint(uuid, uuid, bytea, bigint, int, uuid),
  api.update_chapter(uuid, uuid, jsonb),
  api.submit_chapters(uuid, uuid[]),
  api.submit_chapters(uuid, uuid, uuid[]),
  api.reorder_chapters(uuid, uuid, uuid[]),
  api.delete_studio_chapter(uuid, uuid),
  api.limit_studio_chapter_import(uuid, uuid),
  api.get_studio_chapter(uuid, uuid, boolean),
  api.list_studio_chapters(uuid, uuid, public.moderation_status, int, int)
from public, anon, authenticated;

grant execute on function
  api.create_chapters(uuid, uuid, jsonb),
  api.set_chapter_fingerprint(uuid, uuid, bytea, bigint, int),
  api.set_chapter_fingerprint(uuid, uuid, bytea, bigint, int, uuid),
  api.update_chapter(uuid, uuid, jsonb),
  api.submit_chapters(uuid, uuid[]),
  api.submit_chapters(uuid, uuid, uuid[]),
  api.reorder_chapters(uuid, uuid, uuid[]),
  api.delete_studio_chapter(uuid, uuid),
  api.limit_studio_chapter_import(uuid, uuid),
  api.get_studio_chapter(uuid, uuid, boolean),
  api.list_studio_chapters(uuid, uuid, public.moderation_status, int, int)
to service_role;
