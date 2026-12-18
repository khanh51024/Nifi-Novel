-- P5-04: snapshots for background moderation, publication and content status.
alter table public.moderation_queue
  add column ai_chapter_eligible boolean not null default false,
  add column ai_claimed boolean not null default false,
  add column novel_submission_id uuid references public.moderation_queue(id) on delete set null,
  add column revision_before jsonb;

create index moderation_chapters_by_submission_idx on public.moderation_queue(novel_submission_id)
  where novel_submission_id is not null;

create function private.p5_mark_chapter_submission() returns trigger
language plpgsql set search_path = '' as $$
declare v_count int;
begin
  if new.target_type <> 'chapter' or new.source <> 'submit' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.source = 'submit' then return new; end if;
  end if;
  -- Count only actual inserts and promotions, including when enqueue merges a report.
  v_count := coalesce(nullif(current_setting('nifi.chapter_moderation_count', true), '')::int, 0) + 1;
  perform set_config('nifi.chapter_moderation_count', v_count::text, true);
  update public.moderation_queue set ai_chapter_eligible = v_count <= 10,
    novel_submission_id = (
      select nq.id from public.chapters c
      join public.moderation_queue nq on nq.target_id = c.novel_id and nq.target_type = 'novel'
        and nq.source = 'submit' and nq.status = 'pending'
      where c.id = new.target_id
    )
  where id = new.id;
  return null;
end $$;

create trigger p5_mark_chapter_submission
  after insert or update of source on public.moderation_queue
  for each row execute function private.p5_mark_chapter_submission();

create function private.p5_moderation_base_hash(q public.moderation_queue) returns text
language sql stable set search_path = '' as $$
  select case q.target_type
    when 'novel' then (select encode(private.novel_hash(n), 'hex') from public.novels n where n.id = q.target_id)
    when 'chapter' then (select encode(private.content_hash(c.title || E'\x1f' || c.content), 'hex')
      from public.chapters c where c.id = q.target_id)
  end
$$;

-- Exactly one selector is supplied by the submitting Route Handler.
create function api.claim_publication_moderation(p_actor uuid, p_queue uuid, p_revision uuid, p_chapters uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('publication_moderation:' || p_actor, 120, 60);
  with picked as (
      select q.id
      from public.moderation_queue q
      where q.status = 'pending' and q.auto_decision is null and not q.ai_claimed
        and q.content_hash is not null and q.content_hash = private.queue_target_hash(q)
        and q.target_type in ('novel','chapter')
        and ((q.id = p_queue and q.target_type = 'novel' and q.source = 'submit')
          or (q.revision_id = p_revision and q.source = 'revision')
          or (q.target_id = any(p_chapters) and q.target_type = 'chapter' and q.source = 'submit'
              and q.ai_chapter_eligible))
        and (private.target_owner(q.target_type, q.target_id) = p_actor
          or private.has_role(p_actor, 'admin'))
      order by q.created_at, q.id
      limit 10 for update of q skip locked
    ), claimed as (
      update public.moderation_queue q set ai_claimed = true from picked where q.id = picked.id
      returning q.*
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'queueId', q.id, 'targetId', q.target_id, 'targetType', q.target_type,
      'contentHash', encode(q.content_hash, 'hex'),
      'baseHash', case when q.revision_id is not null then private.p5_moderation_base_hash(q) end,
      'before', case when nr.id is not null then jsonb_build_object('title', n.title,
          'originalTitle', n.title_original, 'altTitles', n.alt_titles, 'description', n.description,
          'coverPath', n.cover_path, 'isMature', n.is_mature)
        when cr.id is not null then jsonb_build_object('title', c.title, 'content', c.content) end,
      'after', case q.target_type
        when 'novel' then case when nr.id is not null then jsonb_build_object('title', nr.title,
          'originalTitle', nr.title_original, 'altTitles', nr.alt_titles, 'description', nr.description,
          'coverPath', nr.cover_path, 'isMature', nr.is_mature)
        else jsonb_build_object('title', n.title, 'originalTitle', n.title_original, 'altTitles', n.alt_titles,
          'description', n.description, 'coverPath', n.cover_path, 'isMature', n.is_mature) end
        else jsonb_build_object('title', coalesce(cr.title, c.title), 'content', coalesce(cr.content, c.content))
      end
    ) order by q.created_at, q.id), '[]'::jsonb) into v_result
    from claimed q
    left join public.novels n on q.target_type = 'novel' and n.id = q.target_id
    left join public.novel_revisions nr on nr.id = q.revision_id and nr.novel_id = n.id
    left join public.chapters c on q.target_type = 'chapter' and c.id = q.target_id
    left join public.chapter_revisions cr on cr.id = q.revision_id and cr.chapter_id = c.id;
  return v_result;
end $$;

-- The worker claims each publication before calling AI and must return its snapshot.
-- Keep the legacy queue API for unclaimed rows and existing community callers.
alter function api.record_auto_moderation(uuid, public.auto_decision, jsonb) set schema private;
create function api.record_auto_moderation(p_queue uuid, p_decision public.auto_decision, p_result jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare q public.moderation_queue;
begin
  select * into q from public.moderation_queue where id = p_queue and status = 'pending';
  if not found then return 'skipped'; end if;
  if q.target_type in ('novel','chapter') then
    if q.source not in ('submit','revision') then return 'skipped'; end if;
    perform private.p4_lock_target(q.target_type, q.target_id, q.revision_id);
    select * into q from public.moderation_queue where id = p_queue and status = 'pending' for update nowait;
    if not found or q.source not in ('submit','revision') then return 'skipped'; end if;
    if (q.ai_claimed or p_result ? 'contentHash') and (q.auto_decision is not null or q.content_hash is null
      or p_result->>'contentHash' is distinct from encode(q.content_hash, 'hex')
      or q.content_hash is distinct from private.queue_target_hash(q)
      or (q.revision_id is not null and p_result->>'baseHash' is distinct from private.p5_moderation_base_hash(q))) then
      return 'skipped';
    end if;
  end if;
  return private.record_auto_moderation(p_queue, p_decision, p_result);
exception when lock_not_available or sqlstate 'PT404' or sqlstate 'PT409' then
  return 'skipped';
end $$;

-- Keep the draft key available to the publisher while readers see a null cover.
create table private.moderation_cover_publications (
  novel_id uuid primary key references public.novels(id) on delete cascade,
  queue_id uuid not null references public.moderation_queue(id) on delete cascade,
  cover_path text not null
);

alter function private.apply_decision(public.moderation_queue, boolean, text, uuid, jsonb)
  rename to p5_previous_apply_decision;
create function private.p5_revision_before(q public.moderation_queue) returns jsonb
language sql stable set search_path = '' as $$
  select case q.target_type
    when 'novel' then (select jsonb_build_object('title', n.title, 'description', n.description,
      'coverPath', coalesce(n.cover_path, p.cover_path), 'content', null)
      from public.novels n left join private.moderation_cover_publications p on p.novel_id = n.id
      where n.id = q.target_id)
    when 'chapter' then (select jsonb_build_object('title', c.title, 'description', null,
      'content', left(c.content, 20000)) from public.chapters c where c.id = q.target_id)
  end
$$;

create function private.apply_decision(q public.moderation_queue, p_approve boolean, p_reason text,
  p_reviewer uuid, p_extra jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin
  if q.revision_id is not null and q.target_type in ('novel','chapter') then
    update public.moderation_queue set revision_before = private.p5_revision_before(q) where id = q.id;
  end if;
  perform private.p5_previous_apply_decision(q, p_approve, p_reason, p_reviewer, p_extra);
  if q.target_type <> 'novel' then return; end if;
  if not p_approve then
    if q.revision_id is null then
      delete from private.moderation_cover_publications where novel_id = q.target_id;
    end if;
    return;
  end if;
  if q.source not in ('submit','revision','appeal') then return; end if;

  select n.cover_path into v_path from public.novels n where n.id = q.target_id and n.moderation_status = 'approved';
  delete from private.moderation_cover_publications where novel_id = q.target_id;
  if v_path is null or exists (select 1 from storage.objects o where o.bucket_id = 'covers' and o.name = v_path) then
    return;
  end if;
  insert into private.moderation_cover_publications(novel_id, queue_id, cover_path)
    values (q.target_id, q.id, v_path);
  update public.novels set cover_path = null where id = q.target_id;
end $$;

-- These two RPCs are internal continuations of an already authorized staff/AI decision.
create function api.get_moderation_publication(p_queue uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('novelId', n.id, 'slug', n.slug, 'chapterId', c.id,
    'coverPath', p.cover_path)
  from public.moderation_queue q
  left join public.chapters c on q.target_type = 'chapter' and c.id = q.target_id
  join public.novels n on n.id = case when q.target_type = 'novel' then q.target_id else c.novel_id end
  left join private.moderation_cover_publications p on p.novel_id = n.id and p.queue_id = q.id
  where q.id = p_queue and q.status = 'approved'
$$;

create function api.finish_moderation_cover(p_queue uuid, p_novel uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Lock the novel before touching publication state, matching approval order.
  perform 1 from public.novels where id = p_novel and moderation_status = 'approved'
    and deleted_at is null and cover_path is null for update;
  if not found then return; end if;
  if exists (select 1 from storage.objects where bucket_id = 'covers' and name = p_path) then
    delete from private.moderation_cover_publications
    where novel_id = p_novel and queue_id = p_queue and cover_path = p_path;
    if found then update public.novels set cover_path = p_path where id = p_novel; end if;
  end if;
end $$;

-- Enrich only the queue preview and associate chapters with the exact submission row.
create function private.p5_queue_preview(q public.moderation_queue, p_preview jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare n public.novels; nr public.novel_revisions; c public.chapters; cr public.chapter_revisions;
  v_cover text; v_before jsonb; v_chapters jsonb;
begin
  if q.revision_id is not null then
    v_before := coalesce(q.revision_before, private.p5_revision_before(q));
  end if;
  if q.target_type = 'novel' then
    select * into n from public.novels where id = q.target_id;
    select * into nr from public.novel_revisions where id = q.revision_id and novel_id = n.id;
    select coalesce(book.cover_path, p.cover_path) into v_cover
    from public.novels book left join private.moderation_cover_publications p on p.novel_id = book.id
    where book.id = q.target_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'number', x.number, 'title', x.title)
      order by x.number, x.id), '[]') into v_chapters
    from (
      select x.id, x.number, x.title from public.chapters x
      where x.novel_id = n.id and x.deleted_at is null and exists (
        select 1 from public.moderation_queue cq
        where cq.target_id = x.id and cq.novel_submission_id = coalesce(q.appeal_of, q.id)
      )
      order by x.number, x.id limit 50
    ) x;
    return p_preview || jsonb_build_object('coverPath', case when nr.id is not null then nr.cover_path else v_cover end,
      'chapters', case when q.revision_id is null then v_chapters end,
      'revision', case when nr.id is not null then jsonb_build_object(
        'before', v_before,
        'after', jsonb_build_object('title', nr.title, 'description', nr.description, 'coverPath', nr.cover_path, 'content', null)
      ) end);
  elsif q.target_type = 'chapter' then
    select * into c from public.chapters where id = q.target_id;
    select coalesce(book.cover_path, p.cover_path) into v_cover
    from public.novels book left join private.moderation_cover_publications p on p.novel_id = book.id
    where book.id = c.novel_id;
    select * into cr from public.chapter_revisions where id = q.revision_id and chapter_id = c.id;
    return p_preview || jsonb_build_object('coverPath', v_cover,
      'revision', case when cr.id is not null then jsonb_build_object(
        'before', v_before,
        'after', jsonb_build_object('title', cr.title, 'description', null, 'content', left(cr.content, 20000))
      ) end);
  end if;
  return p_preview;
end $$;

alter function api.list_mod_queue(uuid, boolean, public.target_type, public.queue_source, public.queue_status,
  int, timestamptz, uuid, int) set schema private;
create function api.list_mod_queue(p_actor uuid, p_staff_session boolean, p_type public.target_type,
  p_source public.queue_source, p_status public.queue_status, p_after_priority int,
  p_after_at timestamptz, p_after_id uuid, p_limit int)
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_set(item, '{target}', private.p5_queue_preview(q, item->'target')) order by pos), '[]')
  from jsonb_array_elements(private.list_mod_queue(p_actor, p_staff_session, p_type, p_source, p_status,
    p_after_priority, p_after_at, p_after_id, p_limit)) with ordinality page(item, pos)
  join public.moderation_queue q on q.id = (item->>'id')::uuid
$$;

-- Keep the staff decision's checks and return only the effects needed by the
-- Route Handler after the database transaction commits.
alter function api.decide_moderation(uuid, uuid, boolean, text, text, boolean) set schema private;
create function api.decide_moderation(p_actor uuid, p_queue uuid, p_approve boolean, p_reason text,
  p_content_hash text, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.decide_moderation(p_actor, p_queue, p_approve, p_reason, p_content_hash, p_staff_session);
  return api.get_moderation_publication(p_queue);
end $$;

create function api.explain_content_status(p_actor uuid, p_type public.target_type, p_id uuid, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_unavailable constant jsonb := '{"visible":false,"reasons":["NOT_AVAILABLE"]}';
  v_owner uuid; v_status public.moderation_status; v_reasons text[] := '{}';
  n public.novels; c public.chapters; cm public.comments; r public.novel_ratings; q public.moderation_queue;
  v_public boolean := false; v_novel uuid; v_prefix text; v_pending boolean;
begin
  perform private.set_actor(p_actor);
  if p_actor is null then return v_unavailable; end if;
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('explain:' || p_actor, private.config_int('rate.explain_per_minute', 30), 60);
  if p_type is null or p_type not in ('novel', 'chapter', 'comment', 'rating') then
    perform private.raise('PT400', 'Loại đối tượng không hỗ trợ');
  end if;
  v_owner := private.target_owner(p_type, p_id);
  if v_owner is distinct from p_actor and not (p_staff_session is true and private.is_staff(p_actor)) then
    return v_unavailable;
  end if;

  v_prefix := upper(p_type::text);
  case p_type
    when 'novel' then v_novel := p_id;
    when 'chapter' then
      select * into c from public.chapters where id = p_id;
      if not found then return v_unavailable; end if;
      v_novel := c.novel_id;
      v_status := c.moderation_status;
      if c.deleted_at is not null then v_reasons := array_append(v_reasons, 'CHAPTER_DELETED'); end if;
      if exists (select 1 from public.chapter_revisions where chapter_id = p_id and status = 'pending') then
        v_reasons := array_append(v_reasons, 'CHAPTER_REVISION_PENDING');
      end if;
    when 'comment' then
      select * into cm from public.comments where id = p_id;
      if not found then return v_unavailable; end if;
      v_status := cm.moderation_status;
      v_public := cm.moderation_status = 'approved' and cm.deleted_at is null
        and private.novel_public(cm.novel_id) and (cm.chapter_id is null or exists (
          select 1 from public.chapters where id = cm.chapter_id and moderation_status = 'approved' and deleted_at is null));
      if cm.deleted_at is not null then v_reasons := array_append(v_reasons, 'COMMENT_DELETED'); end if;
    when 'rating' then
      select * into r from public.novel_ratings where id = p_id;
      if not found then return v_unavailable; end if;
      v_status := r.moderation_status;
      v_public := v_status = 'approved' and private.novel_public(r.novel_id);
  end case;

  if v_novel is not null then
    select * into n from public.novels where id = v_novel;
    if not found then return v_unavailable; end if;
    if n.deleted_at is not null then v_reasons := array_append(v_reasons, 'NOVEL_DELETED'); end if;
    if n.author_hidden then v_reasons := array_append(v_reasons, 'NOVEL_HIDDEN_BY_AUTHOR'); end if;
    if n.moderation_status <> 'approved' then
      v_reasons := array_append(v_reasons, 'NOVEL_' || upper(n.moderation_status::text));
    end if;
    if n.is_mature then v_reasons := array_append(v_reasons, 'MATURE_ONLY'); end if;
    if p_type = 'novel' and not exists (select 1 from public.chapters where novel_id = n.id
      and moderation_status = 'approved' and deleted_at is null) then
      v_reasons := array_append(v_reasons, 'NO_PUBLIC_CHAPTER');
    end if;
    if exists (select 1 from public.novel_revisions where novel_id = n.id and status = 'pending') then
      v_reasons := array_append(v_reasons, 'NOVEL_REVISION_PENDING');
    end if;
    v_public := private.novel_public(n.id) and
      (p_type = 'novel' or (c.moderation_status = 'approved' and c.deleted_at is null));
  end if;
  if v_status <> 'approved' then
    v_reasons := array_append(v_reasons, v_prefix || '_' || upper(v_status::text));
  end if;

  select * into q from public.moderation_queue
  where target_type = p_type and target_id = p_id and status <> 'pending'
  order by decided_at desc nulls last, created_at desc, id desc limit 1;
  if q.status = 'rejected' and q.revision_id is not null and not (v_prefix || '_REJECTED' = any(v_reasons)) then
    v_reasons := array_append(v_reasons, v_prefix || '_REJECTED');
  end if;
  v_pending := exists (select 1 from public.moderation_queue where target_type = p_type and target_id = p_id
    and status = 'pending' and revision_id is not distinct from q.revision_id);
  if not v_public and cardinality(v_reasons) = 0 then return v_unavailable; end if;
  return jsonb_build_object('visible', v_public, 'reasons', to_jsonb(v_reasons), 'pendingReview', v_pending,
    'lastDecision', case when q.status = 'rejected' then
      jsonb_build_object('queueId', q.id, 'status', q.status, 'source', q.source, 'reason', q.decision_reason) end,
    'canAppeal', v_owner is not distinct from p_actor and q.status is not distinct from 'rejected' and q.source <> 'appeal'
      and not v_pending and not exists (select 1 from public.moderation_queue a where a.appeal_of = q.id));
end $$;

create or replace function api.explain_content_status(p_actor uuid, p_type public.target_type, p_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select api.explain_content_status(p_actor, p_type, p_id, false)
$$;

revoke execute on function private.p5_mark_chapter_submission(), private.p5_moderation_base_hash(public.moderation_queue),
  private.record_auto_moderation(uuid, public.auto_decision, jsonb),
  private.decide_moderation(uuid, uuid, boolean, text, text, boolean),
  private.list_mod_queue(uuid, boolean, public.target_type, public.queue_source, public.queue_status, int, timestamptz, uuid, int),
  private.p5_revision_before(public.moderation_queue),
  private.p5_previous_apply_decision(public.moderation_queue, boolean, text, uuid, jsonb),
  private.apply_decision(public.moderation_queue, boolean, text, uuid, jsonb),
  private.p5_queue_preview(public.moderation_queue, jsonb)
from public, anon, authenticated, service_role;

revoke execute on function api.claim_publication_moderation(uuid, uuid, uuid, uuid[]),
  api.record_auto_moderation(uuid, public.auto_decision, jsonb),
  api.get_moderation_publication(uuid), api.finish_moderation_cover(uuid, uuid, text),
  api.decide_moderation(uuid, uuid, boolean, text, text, boolean),
  api.list_mod_queue(uuid, boolean, public.target_type, public.queue_source, public.queue_status, int, timestamptz, uuid, int),
  api.explain_content_status(uuid, public.target_type, uuid, boolean),
  api.explain_content_status(uuid, public.target_type, uuid)
from public, anon, authenticated;

grant execute on function api.claim_publication_moderation(uuid, uuid, uuid, uuid[]),
  api.record_auto_moderation(uuid, public.auto_decision, jsonb),
  api.get_moderation_publication(uuid), api.finish_moderation_cover(uuid, uuid, text),
  api.decide_moderation(uuid, uuid, boolean, text, text, boolean),
  api.list_mod_queue(uuid, boolean, public.target_type, public.queue_source, public.queue_status, int, timestamptz, uuid, int),
  api.explain_content_status(uuid, public.target_type, uuid, boolean),
  api.explain_content_status(uuid, public.target_type, uuid)
to service_role;
