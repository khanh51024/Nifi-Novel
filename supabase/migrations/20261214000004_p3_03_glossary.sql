-- P3-03: novel glossary and translation feedback APIs.
create function private.p3_can_view_novel(p_actor uuid, p_novel public.novels)
returns boolean language sql stable set search_path = '' as $$
  select private.novel_public(p_novel.id) and
    (not p_novel.is_mature or exists (
      select 1 from public.user_settings s where s.user_id = p_actor and s.show_mature
    ))
$$;

create function private.p3_can_manage(p_actor uuid, p_glossary uuid, p_staff_session boolean)
returns boolean language sql stable set search_path = '' as $$
  select (p_staff_session is true and private.is_staff(p_actor)) or exists (
    select 1 from public.glossaries g join public.novels n on n.id = g.novel_id
    where g.id = p_glossary and n.uploader_id = p_actor
  )
$$;

create function private.p3_assert_novel_manager(p_actor uuid, p_novel uuid, p_staff_session boolean)
returns public.novels language plpgsql stable set search_path = '' as $$
declare
  n public.novels;
begin
  select * into n from public.novels where id = p_novel and deleted_at is null;
  if not found then perform private.raise('PT404', 'Không tìm thấy truyện'); end if;
  if (n.uploader_id = p_actor) is not true
     and not (p_staff_session is true and private.is_staff(p_actor)) then
    perform private.raise('PT403', 'Bạn không phải chủ truyện');
  end if;
  return n;
end $$;

create function api.get_novel_glossary(p_actor uuid, p_slug text, p_staff_session boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  n public.novels;
  g public.glossaries;
begin
  if p_actor is not null then perform private.assert_active(p_actor); end if;
  select * into n from public.novels where slug = p_slug and deleted_at is null;
  if not found or not private.translation_novel_visible(n, p_actor, p_staff_session) then
    perform private.raise('PT404', 'Không tìm thấy truyện');
  end if;
  select * into g from public.glossaries where scope = 'novel' and novel_id = n.id;
  return jsonb_build_object('glossaryId', g.id, 'sourceLang', n.source_lang, 'version', g.version);
end $$;

create index glossary_terms_creation_idx
  on public.glossary_terms (glossary_id, created_at desc, id desc);

create function api.list_novel_terms(p_actor uuid, p_glossary uuid, p_status public.term_status,
  p_after_at timestamptz, p_after_id uuid, p_limit int, p_staff_session boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  n public.novels;
  v_manage boolean;
begin
  if p_actor is not null then perform private.assert_active(p_actor); end if;
  if coalesce(p_limit, 0) not between 1 and 101 or (p_after_at is null) <> (p_after_id is null) then
    perform private.raise('PT400', 'Phân trang không hợp lệ');
  end if;
  select n1.* into n from public.glossaries g join public.novels n1 on n1.id = g.novel_id
    where g.id = p_glossary and g.scope = 'novel' and n1.deleted_at is null;
  if not found then perform private.raise('PT404', 'Không tìm thấy bảng thuật ngữ'); end if;
  v_manage := private.p3_can_manage(p_actor, p_glossary, p_staff_session);
  if not v_manage then
    if not private.p3_can_view_novel(p_actor, n) then
      perform private.raise('PT404', 'Không tìm thấy bảng thuật ngữ');
    end if;
    if p_status is not null and p_status <> 'approved' then
      perform private.raise('PT403', 'Không có quyền xem đề xuất');
    end if;
    p_status := 'approved';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'glossaryId', t.glossary_id, 'sourceTerm', t.source_term, 'targetTerm', t.target_term,
      'termType', t.term_type, 'aliases', t.aliases, 'status', t.status, 'replacesTermId', t.replaces_term_id,
      'proposedBy', case when p.id is not null then jsonb_build_object('username', p.username, 'displayName', p.display_name) end,
      'note', t.note, 'priority', t.priority, 'createdAt', t.created_at, 'decidedAt', t.decided_at
    ) order by t.created_at desc, t.id desc), '[]'::jsonb)
    from (
      select * from public.glossary_terms
      where glossary_id = p_glossary and (p_status is null or status = p_status)
        and (p_after_at is null or (created_at, id) < (p_after_at, p_after_id))
      order by created_at desc, id desc limit p_limit
    ) t left join public.profiles p on p.id = t.proposed_by
  );
end $$;

create or replace function private.tg_glossary_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' and new.status = 'approved')
     or (tg_op = 'DELETE' and old.status = 'approved')
     or (tg_op = 'UPDATE' and (old.status = 'approved' or new.status = 'approved')
         and (old.status, old.target_term, old.source_term, old.aliases, old.term_type, old.priority)
             is distinct from (new.status, new.target_term, new.source_term, new.aliases, new.term_type, new.priority)) then
    update public.glossaries set version = version + 1, updated_at = now()
      where id = coalesce(new.glossary_id, old.glossary_id);
  end if;
  return null;
end $$;

create function private.p3_check_term(p_source text, p_target text, p_aliases text[], p_note text, p_priority int)
returns void language plpgsql stable set search_path = '' as $$
begin
  if coalesce(char_length(p_source), 0) not between 1 and 100
     or coalesce(char_length(p_target), 0) not between 1 and 100
     or coalesce(char_length(p_note), 0) > 300 or coalesce(cardinality(p_aliases), 0) > 10
     or array_position(p_aliases, null) is not null or coalesce(p_priority, -1) not between 0 and 100 then
    perform private.raise('PT400', 'Thuật ngữ không hợp lệ');
  end if;
  if private.check_banned_terms(concat_ws(' ', p_source, p_target, array_to_string(p_aliases, ' '), p_note)) = 'block' then
    perform private.raise('PT422', 'Nội dung không phù hợp');
  end if;
end $$;

create function private.p3_decide_term(p_actor uuid, p_term uuid, p_approve boolean, p_note text,
  p_novel_only boolean, p_staff_session boolean)
returns void language plpgsql set search_path = '' as $$
declare
  t public.glossary_terms;
  g public.glossaries;
  v_replaced int := 0;
begin
  select g1.* into g from public.glossaries g1 join public.glossary_terms t1 on t1.glossary_id = g1.id
    where t1.id = p_term for no key update of g1;
  if not found or (p_novel_only and g.scope <> 'novel') then
    perform private.raise('PT404', 'Không tìm thấy đề xuất');
  end if;
  if not private.p3_can_manage(p_actor, g.id, p_staff_session) then
    perform private.raise('PT403', 'Không có quyền duyệt');
  end if;
  if g.scope = 'novel' then
    perform private.p3_assert_novel_manager(p_actor, g.novel_id, p_staff_session);
  end if;
  select * into t from public.glossary_terms where id = p_term and glossary_id = g.id for update;
  if not found or t.status <> 'proposed' then perform private.raise('PT409', 'Đề xuất đã được xử lý'); end if;
  if p_approve is null or coalesce(char_length(p_note), 0) > 300 then
    perform private.raise('PT400', 'Quyết định không hợp lệ');
  end if;
  if p_approve then
    perform private.p3_check_term(t.source_term, t.target_term, t.aliases, coalesce(p_note, t.note), t.priority);
    update public.glossary_terms set status = 'superseded', decided_at = now()
      where glossary_id = t.glossary_id and status = 'approved'
        and (id = t.replaces_term_id or lower(source_term) = lower(t.source_term));
    get diagnostics v_replaced = row_count;
  end if;
  update public.glossary_terms set status = case when p_approve then 'approved' else 'rejected' end::public.term_status,
    note = coalesce(p_note, note), decided_by = p_actor, decided_at = now() where id = p_term;
  -- The trigger observes both row changes. A replacement is one glossary version.
  if v_replaced > 0 then
    update public.glossaries set version = version - v_replaced where id = g.id;
  end if;
end $$;

create or replace function api.decide_term(p_actor uuid, p_term uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('term-decision:' || p_actor, 200, 3600);
  perform private.p3_decide_term(p_actor, p_term, p_approve, null, false, true);
end $$;

create function api.decide_term(p_actor uuid, p_term uuid, p_approve boolean, p_note text, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('term-decision:' || p_actor, 200, 3600);
  perform private.p3_decide_term(p_actor, p_term, p_approve, p_note, true, p_staff_session);
end $$;

create function private.p3_propose_term(p_actor uuid, p_glossary uuid, p_source text, p_target text,
  p_type public.term_type, p_note text, p_replaces uuid, p_aliases text[], p_priority int,
  p_novel_only boolean, p_staff_session boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  g public.glossaries;
  n public.novels;
  v_id uuid;
  v_manage boolean;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into g from public.glossaries where id = p_glossary for no key update;
  if not found then
    -- With no glossary ID yet, the manager sends the novel UUID as the path ID.
    n := private.p3_assert_novel_manager(p_actor, p_glossary, p_staff_session);
    if n.source_lang = 'vi' then perform private.raise('PT400', 'Truyện tiếng Việt không có bảng dịch'); end if;
    insert into public.glossaries (scope, novel_id, source_lang) values ('novel', n.id, n.source_lang)
      on conflict (novel_id) where scope = 'novel' do nothing;
    select * into g from public.glossaries where novel_id = n.id and scope = 'novel' for no key update;
  end if;
  if p_novel_only and g.scope <> 'novel' then
    perform private.raise('PT404', 'Không tìm thấy bảng thuật ngữ');
  end if;
  v_manage := private.p3_can_manage(p_actor, g.id, p_staff_session);
  if g.scope = 'novel' then
    select * into n from public.novels where id = g.novel_id and deleted_at is null;
    if not found or (not v_manage and not private.p3_can_view_novel(p_actor, n)) then
      perform private.raise('PT404', 'Không tìm thấy bảng thuật ngữ');
    end if;
  elsif not v_manage then
    perform private.raise('PT403', 'Không có quyền thêm thuật ngữ');
  end if;
  if v_manage then
    perform private.enforce_rate_limit('term-manage:' || p_actor, 200, 3600);
  else
    perform private.enforce_rate_limit('term:' || p_actor, 20, 3600);
  end if;
  p_source := normalize(btrim(p_source), NFC);
  p_target := normalize(btrim(p_target), NFC);
  select coalesce(array_agg(normalize(btrim(entry), NFC) order by ordinal), '{}'::text[])
    into p_aliases from unnest(p_aliases) with ordinality a(entry, ordinal);
  p_note := normalize(p_note, NFC);
  perform private.p3_check_term(p_source, p_target, p_aliases, p_note, p_priority);
  if p_replaces is not null and not exists (
    select 1 from public.glossary_terms where glossary_id = g.id and id = p_replaces and status = 'approved'
  ) then
    perform private.raise('PT400', 'Thuật ngữ được thay thế không hợp lệ');
  end if;
  insert into public.glossary_terms
    (glossary_id, source_term, target_term, term_type, note, replaces_term_id, proposed_by, aliases, priority)
  values (g.id, p_source, p_target, coalesce(p_type, 'other'), p_note, p_replaces, p_actor, p_aliases, p_priority)
    returning id into v_id;
  if v_manage then
    perform private.p3_decide_term(p_actor, v_id, true, null, p_novel_only, p_staff_session);
  end if;
  return jsonb_build_object('id', v_id, 'glossaryId', g.id,
    'status', case when v_manage then 'approved' else 'proposed' end);
end $$;

create or replace function api.propose_term(p_actor uuid, p_glossary uuid, p_source text, p_target text,
  p_type public.term_type, p_note text, p_replaces uuid default null)
returns uuid language sql security definer set search_path = '' as $$
  select (private.p3_propose_term(p_actor, p_glossary, p_source, p_target, p_type, p_note, p_replaces, '{}', 50, false, true)->>'id')::uuid
$$;

create function api.propose_term(p_actor uuid, p_glossary uuid, p_source text, p_target text,
  p_type public.term_type, p_note text, p_replaces uuid, p_aliases text[], p_priority int, p_staff_session boolean)
returns jsonb language sql security definer set search_path = '' as $$
  select private.p3_propose_term(p_actor, p_glossary, p_source, p_target, p_type, p_note, p_replaces,
    p_aliases, p_priority, true, p_staff_session)
$$;

create function private.p3_delete_term(p_actor uuid, p_term uuid, p_novel_only boolean, p_staff_session boolean)
returns void language plpgsql set search_path = '' as $$
declare
  g public.glossaries;
  t public.glossary_terms;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('term-delete:' || p_actor, 200, 3600);
  select g1.* into g from public.glossaries g1 join public.glossary_terms t1 on t1.glossary_id = g1.id
    where t1.id = p_term for no key update of g1;
  if not found then return; end if;
  if (p_novel_only and g.scope <> 'novel') or (g.scope = 'novel' and not exists (
    select 1 from public.novels where id = g.novel_id and deleted_at is null
  )) then
    perform private.raise('PT404', 'Không tìm thấy thuật ngữ');
  end if;
  select * into t from public.glossary_terms where id = p_term and glossary_id = g.id for update;
  if not found then return; end if;
  if not private.p3_can_manage(p_actor, g.id, p_staff_session)
     and not (t.proposed_by is not distinct from p_actor and t.status = 'proposed') then
    perform private.raise('PT403', 'Không có quyền xóa');
  end if;
  delete from public.glossary_terms where id = p_term;
end $$;

create or replace function api.delete_term(p_actor uuid, p_term uuid)
returns void language sql security definer set search_path = '' as $$
  select private.p3_delete_term(p_actor, p_term, false, true)
$$;

create function api.delete_term(p_actor uuid, p_term uuid, p_staff_session boolean)
returns void language sql security definer set search_path = '' as $$
  select private.p3_delete_term(p_actor, p_term, true, p_staff_session)
$$;

create function api.import_terms(p_actor uuid, p_glossary uuid, p_rows jsonb, p_staff_session boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g public.glossaries;
  r jsonb;
  v_line int;
  v_source text;
  v_target text;
  v_aliases text[];
  v_type public.term_type;
  v_priority int;
  v_note text;
  v_inserted int := 0;
  v_skipped int := 0;
  v_errors jsonb := '[]';
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into g from public.glossaries where id = p_glossary and scope = 'novel' for no key update;
  if not found then perform private.raise('PT404', 'Không tìm thấy bảng thuật ngữ'); end if;
  perform private.p3_assert_novel_manager(p_actor, g.novel_id, p_staff_session);
  perform private.enforce_rate_limit('term-import:' || p_actor, 10, 3600);
  if jsonb_typeof(p_rows) is distinct from 'array' then
    perform private.raise('PT400', 'Danh sách thuật ngữ không hợp lệ');
  end if;
  if jsonb_array_length(p_rows) > 1000 then perform private.raise('PT400', 'Quá 1.000 dòng'); end if;

  for r, v_line in select value, (ordinality + 1)::int from jsonb_array_elements(p_rows) with ordinality loop
    begin
      if jsonb_typeof(r) <> 'object' then perform private.raise('PT400', 'Dòng CSV không hợp lệ'); end if;
      v_line := coalesce((r->>'line')::int, v_line);
      if v_line < 1 then perform private.raise('PT400', 'Dòng CSV không hợp lệ'); end if;
      v_source := normalize(btrim(r->>'sourceTerm'), NFC);
      v_target := normalize(btrim(r->>'targetTerm'), NFC);
      v_type := coalesce((r->>'termType')::public.term_type, 'other');
      v_priority := coalesce((r->>'priority')::int, 50);
      v_note := normalize(btrim(r->>'note'), NFC);
      select coalesce(array_agg(normalize(btrim(entry), NFC) order by ordinal), '{}'::text[])
        into v_aliases from jsonb_array_elements_text(coalesce(r->'aliases', '[]'::jsonb)) with ordinality a(entry, ordinal);
      perform private.p3_check_term(v_source, v_target, v_aliases, v_note, v_priority);
      if exists (select 1 from unnest(array[v_source, v_target, v_note] || v_aliases) as inputs(cell)
                 where cell ~ '^[[:space:]]*[=+@-]') then
        perform private.raise('PT400', 'Ô CSV bắt đầu bằng ký tự công thức');
      end if;
      insert into public.glossary_terms
        (glossary_id, source_term, target_term, term_type, aliases, note, priority, status, proposed_by, decided_by, decided_at)
      values (g.id, v_source, v_target, v_type, v_aliases, v_note, v_priority, 'approved', p_actor, p_actor, now())
      on conflict (glossary_id, lower(source_term)) where status = 'approved' do nothing;
      if found then v_inserted := v_inserted + 1; else v_skipped := v_skipped + 1; end if;
    exception when data_exception or check_violation or sqlstate 'PT400' or sqlstate 'PT422' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'line', greatest(v_line, 1), 'message', 'Thuật ngữ hoặc thuộc tính không hợp lệ.'
      ));
    end;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped, 'errors', v_errors);
end $$;

-- Keep the legacy four-argument feedback RPC for existing callers.
create function api.create_translation_feedback(p_actor uuid, p_translation uuid, p_index int,
  p_message text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t public.chapter_translations;
  v_id uuid;
  v_key text;
  v_request jsonb;
  v_saved jsonb;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  if coalesce(char_length(p_message), 0) not between 1 and 500 or btrim(p_message) = '' then
    perform private.raise('PT400', 'Báo lỗi không hợp lệ');
  end if;
  if p_idempotency_key is not null then
    if char_length(p_idempotency_key) not between 8 and 100 then
      perform private.raise('PT400', 'Khóa lũy đẳng không hợp lệ');
    end if;
    v_key := 'tfeedback:' || encode(sha256(convert_to(p_idempotency_key, 'UTF8')), 'hex');
    v_request := jsonb_build_object('translationId', p_translation, 'index', p_index,
      'messageHash', encode(sha256(convert_to(p_message, 'UTF8')), 'hex'));
    perform pg_advisory_xact_lock(hashtextextended(p_actor::text || v_key, 0));
    select response into v_saved from private.idempotency_keys
      where user_id = p_actor and key = v_key and created_at > now() - interval '24 hours';
    if found then
      if v_saved->'request' is distinct from v_request then
        perform private.raise('PT409', 'Khóa lũy đẳng đã dùng với nội dung khác');
      end if;
      return (v_saved->>'id')::uuid;
    end if;
  end if;

  select t1.* into t from public.chapter_translations t1
    join public.chapters c on c.id = t1.chapter_id join public.novels n on n.id = c.novel_id
    where t1.id = p_translation and t1.status = 'done' and c.moderation_status = 'approved' and c.deleted_at is null
      and private.p3_can_view_novel(p_actor, n)
    for share of t1;
  if not found then perform private.raise('PT404', 'Không tìm thấy bản dịch'); end if;
  if p_index is null or p_index < 0 or p_index >= t.total_paragraphs then
    perform private.raise('PT400', 'Chỉ số đoạn không hợp lệ');
  end if;
  perform private.enforce_rate_limit('tfeedback:' || p_actor, 20, 3600);
  insert into public.translation_feedback (translation_id, user_id, paragraph_index, message)
    values (p_translation, p_actor, p_index, p_message) returning id into v_id;
  if v_key is not null then
    insert into private.idempotency_keys (user_id, key, response)
      values (p_actor, v_key, jsonb_build_object('id', v_id, 'request', v_request))
      on conflict (user_id, key) do update set response = excluded.response, created_at = now();
  end if;
  return v_id;
end $$;

create function api.resolve_translation_feedback(p_actor uuid, p_feedback uuid, p_status public.feedback_status,
  p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_novel uuid;
  v_status public.feedback_status;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  if p_status is null or p_status = 'open' then perform private.raise('PT400', 'Trạng thái không hợp lệ'); end if;
  select c.novel_id, f.status into v_novel, v_status from public.translation_feedback f
    join public.chapter_translations t on t.id = f.translation_id join public.chapters c on c.id = t.chapter_id
    where f.id = p_feedback for update of f;
  perform private.p3_assert_novel_manager(p_actor, v_novel, p_staff_session);
  if v_status = p_status then return; end if;
  if v_status <> 'open' then perform private.raise('PT409', 'Báo lỗi đã được xử lý'); end if;
  perform private.enforce_rate_limit('tfeedback-resolve:' || p_actor, 200, 3600);
  update public.translation_feedback set status = p_status, handled_by = p_actor, handled_at = now() where id = p_feedback;
end $$;

create or replace function api.resolve_translation_feedback(p_actor uuid, p_feedback uuid, p_status public.feedback_status)
returns void language sql security definer set search_path = '' as $$
  select api.resolve_translation_feedback(p_actor, p_feedback, p_status, true)
$$;

create function private.p3_source_paragraph(p_content text, p_index int)
returns text language sql immutable set search_path = '' as $$
  -- Match splitParagraphs: normalize CRs, split at blank lines and ignore empty paragraphs.
  select btrim(paragraph, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    from regexp_split_to_table(replace(replace(p_content, E'\r\n', E'\n'), E'\r', E'\n'),
      U&'\000A([\0009\000B\000C\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF]*\000A)+') with ordinality as s(paragraph, ordinal)
    where btrim(paragraph, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> ''
    order by ordinal offset p_index limit 1
$$;

create function api.list_translation_feedback(p_actor uuid, p_novel uuid, p_status public.feedback_status,
  p_after_at timestamptz, p_after_id uuid, p_limit int, p_staff_session boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  perform private.p3_assert_novel_manager(p_actor, p_novel, p_staff_session);
  if coalesce(p_limit, 0) not between 1 and 101 or (p_after_at is null) <> (p_after_id is null) then
    perform private.raise('PT400', 'Phân trang không hợp lệ');
  end if;
  return (
    with page as materialized (
      select f.*, c.id as chapter_id
        from public.chapters c join public.chapter_translations t on t.chapter_id = c.id
        join public.translation_feedback f on f.translation_id = t.id
        where c.novel_id = p_novel and (p_status is null or f.status = p_status)
          and (p_after_at is null or (f.created_at, f.id) < (p_after_at, p_after_id))
        order by f.created_at desc, f.id desc limit p_limit
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'translationId', f.translation_id,
      'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title),
      'paragraphIndex', f.paragraph_index, 'message', f.message, 'status', f.status,
      'reporter', case when p.id is not null then jsonb_build_object('username', p.username, 'displayName', p.display_name) end,
      'createdAt', f.created_at, 'handledAt', f.handled_at,
      'sourceParagraph', private.p3_source_paragraph(
        case when t.source_hash = c.content_hash then c.content else r.content end, f.paragraph_index
      ),
      'translatedParagraph', t.paragraphs->>(f.paragraph_index::text)
    ) order by f.created_at desc, f.id desc), '[]'::jsonb)
    from page f
      join public.chapter_translations t on t.id = f.translation_id
      join public.chapters c on c.id = f.chapter_id
      left join public.profiles p on p.id = f.user_id
      left join lateral (
        select content from public.chapter_revisions
          where chapter_id = c.id and content_hash = t.source_hash and t.source_hash <> c.content_hash
          order by created_at desc limit 1
      ) r on true
  );
end $$;

create function private.p3_translation_edit_context(p_actor uuid, p_translation uuid, p_index int,
  p_staff_session boolean)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  t public.chapter_translations;
begin
  perform private.assert_active(p_actor);
  select t1.* into t from public.chapter_translations t1 join public.chapters c on c.id = t1.chapter_id
    where t1.id = p_translation and t1.status = 'done' and c.deleted_at is null;
  if not found then perform private.raise('PT404', 'Không tìm thấy bản dịch'); end if;
  perform private.p3_assert_novel_manager(p_actor, private.chapter_novel(t.chapter_id), p_staff_session);
  if p_index is null or p_index < 0 or p_index >= t.total_paragraphs then
    perform private.raise('PT400', 'Chỉ số đoạn không hợp lệ');
  end if;
  return t.chapter_id;
end $$;

create function api.check_translation_edit(p_actor uuid, p_translation uuid, p_index int, p_staff_session boolean)
returns uuid language sql stable security definer set search_path = '' as $$
  select private.p3_translation_edit_context(p_actor, p_translation, p_index, p_staff_session)
$$;

create function api.edit_translation_paragraph(p_actor uuid, p_translation uuid, p_index int, p_text text,
  p_review boolean, p_staff_session boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_chapter uuid;
  t public.chapter_translations;
  v_check text;
begin
  perform private.set_actor(p_actor);
  select * into t from public.chapter_translations where id = p_translation for update;
  v_chapter := private.p3_translation_edit_context(p_actor, p_translation, p_index, p_staff_session);
  perform private.enforce_rate_limit('tedit:' || p_actor, 200, 3600);
  p_text := normalize(trim(p_text), NFC);
  if coalesce(char_length(p_text), 0) not between 1 and 5000 then
    perform private.raise('PT400', 'Đoạn dịch phải từ 1 đến 5.000 ký tự');
  end if;
  v_check := private.check_banned_terms(p_text);
  if v_check = 'block' then perform private.raise('PT422', 'Đoạn dịch chứa từ ngữ bị cấm'); end if;
  if private.contains_link(p_text) or p_text ~ '<[a-zA-Z/!]' then
    perform private.raise('PT422', 'Đoạn dịch không được chứa liên kết hoặc thẻ HTML');
  end if;
  update public.chapter_translations
    set paragraphs = jsonb_set(paragraphs, array[p_index::text], to_jsonb(p_text))
    where id = p_translation;
  insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
  values (p_actor, 'EDIT_TRANSLATION', 'chapter_translations', p_translation::text,
    jsonb_build_object('index', p_index, 'text', t.paragraphs -> p_index::text),
    jsonb_build_object('index', p_index, 'text', p_text));
  if v_check = 'review' or p_review is true then
    perform private.enqueue('chapter', v_chapter, 'ai_flag', null, 5,
      jsonb_build_object('translationEdit', jsonb_build_object('translationId', p_translation, 'index', p_index)));
  end if;
  update public.translation_feedback set status = 'resolved', handled_by = p_actor, handled_at = now()
    where translation_id = p_translation and paragraph_index = p_index and status = 'open';
  return v_chapter;
end $$;

create or replace function api.edit_translation_paragraph(p_actor uuid, p_translation uuid, p_index int, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform api.edit_translation_paragraph(p_actor, p_translation, p_index, p_text, false, true);
end $$;

create function api.get_keyword_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'terms', coalesce(jsonb_agg(jsonb_build_object('term', term, 'matchType', match_type, 'severity', severity) order by id)
      filter (where match_type <> 'regex'), '[]'::jsonb),
    'hasRegex', coalesce(bool_or(match_type = 'regex'), false)
  ) from private.banned_terms
$$;

create function api.match_keyword_regex(p_text text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('term', term, 'severity', severity) order by id), '[]'::jsonb)
    from private.banned_terms where match_type = 'regex' and normalize(p_text, NFC) ~* term
$$;

revoke all on function
  private.p3_can_view_novel(uuid, public.novels),
  private.p3_can_manage(uuid, uuid, boolean),
  private.p3_assert_novel_manager(uuid, uuid, boolean),
  private.p3_check_term(text, text, text[], text, int),
  private.p3_decide_term(uuid, uuid, boolean, text, boolean, boolean),
  private.p3_propose_term(uuid, uuid, text, text, public.term_type, text, uuid, text[], int, boolean, boolean),
  private.p3_delete_term(uuid, uuid, boolean, boolean),
  private.p3_source_paragraph(text, int),
  private.p3_translation_edit_context(uuid, uuid, int, boolean)
  from public, anon, authenticated, service_role;

revoke all on function
  api.get_novel_glossary(uuid, text, boolean),
  api.list_novel_terms(uuid, uuid, public.term_status, timestamptz, uuid, int, boolean),
  api.decide_term(uuid, uuid, boolean, text, boolean),
  api.propose_term(uuid, uuid, text, text, public.term_type, text, uuid, text[], int, boolean),
  api.delete_term(uuid, uuid, boolean),
  api.import_terms(uuid, uuid, jsonb, boolean),
  api.create_translation_feedback(uuid, uuid, int, text, text),
  api.list_translation_feedback(uuid, uuid, public.feedback_status, timestamptz, uuid, int, boolean),
  api.resolve_translation_feedback(uuid, uuid, public.feedback_status, boolean),
  api.check_translation_edit(uuid, uuid, int, boolean),
  api.edit_translation_paragraph(uuid, uuid, int, text, boolean, boolean),
  api.get_keyword_rules(),
  api.match_keyword_regex(text)
  from public, anon, authenticated;

grant execute on function
  api.get_novel_glossary(uuid, text, boolean),
  api.list_novel_terms(uuid, uuid, public.term_status, timestamptz, uuid, int, boolean),
  api.decide_term(uuid, uuid, boolean, text, boolean),
  api.propose_term(uuid, uuid, text, text, public.term_type, text, uuid, text[], int, boolean),
  api.delete_term(uuid, uuid, boolean),
  api.import_terms(uuid, uuid, jsonb, boolean),
  api.create_translation_feedback(uuid, uuid, int, text, text),
  api.list_translation_feedback(uuid, uuid, public.feedback_status, timestamptz, uuid, int, boolean),
  api.resolve_translation_feedback(uuid, uuid, public.feedback_status, boolean),
  api.check_translation_edit(uuid, uuid, int, boolean),
  api.edit_translation_paragraph(uuid, uuid, int, text, boolean, boolean),
  api.get_keyword_rules(),
  api.match_keyword_regex(text)
  to service_role;
