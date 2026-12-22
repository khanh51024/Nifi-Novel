create or replace function private.job_cleanup() returns void
language plpgsql security definer set search_path = '' as
$$
declare
  v_cutoff timestamptz := now() - make_interval(days => greatest(7, private.config_int('db.translation_retention_days', 30)));
  v_candidates uuid[];
begin
  delete from private.rate_limit where window_start < now() - interval '2 days';
  delete from private.idempotency_keys where created_at < now() - interval '24 hours';
  delete from public.notifications where read_at is not null and read_at < now() - interval '90 days';
  delete from public.ai_usage where created_at < now() - interval '90 days';
  delete from private.ai_quota_charges where day < private.vn_today() - 7;
  delete from private.ai_quota_daily where day < private.vn_today() - 30;
  -- T6: gợi ý thuật ngữ quá 30 ngày chưa xử lý
  delete from public.glossary_terms where status = 'proposed' and created_at < now() - interval '30 days';

  v_candidates := array(
    select t.id
    from public.chapter_translations t
    where not t.is_canonical
      and t.updated_at < v_cutoff
      and (t.lease_until is null or t.lease_until <= now())
      and (t.status = 'superseded' or (
        t.status = 'failed' and exists (
          select 1 from public.chapter_translations canonical
          where canonical.chapter_id = t.chapter_id and canonical.is_canonical
        )
      ))
      and not exists (
        select 1 from public.translation_feedback f where f.translation_id = t.id and f.status = 'open'
      )
    order by t.updated_at, t.id
    limit 500
    for update of t skip locked
  );

  -- Recheck related rows after locking. A feedback insert can commit between
  -- the candidate query's snapshot and acquisition of the translation lock.
  delete from public.chapter_translations t
  where t.id = any(v_candidates)
    and (t.status = 'superseded' or exists (
      select 1 from public.chapter_translations canonical
      where canonical.chapter_id = t.chapter_id and canonical.is_canonical
    ))
    and not exists (
      select 1 from public.translation_feedback f where f.translation_id = t.id and f.status = 'open'
    );
end $$;

create or replace function api.import_terms(p_actor uuid, p_glossary uuid, p_rows jsonb, p_staff_session boolean)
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
  if jsonb_array_length(p_rows) > 2000 then perform private.raise('PT400', 'Quá 2.000 dòng'); end if;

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
