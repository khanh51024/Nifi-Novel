create function api.sync_history(p_actor uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as
$$
declare
  v_entry jsonb;
  v_item record;
  v_synced int := 0;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);

  if jsonb_typeof(p_items) is distinct from 'array' then
    perform private.raise('PT400', 'Lịch sử đọc phải là một danh sách');
  end if;
  if jsonb_array_length(p_items) > 200 then
    perform private.raise('PT400', 'Chỉ có thể đồng bộ tối đa 200 mục lịch sử đọc');
  end if;
  perform private.enforce_rate_limit('history_sync:' || p_actor, 10, 3600);

  -- Use a consistent lock order across batches and keep input order for repeated novels.
  for v_entry in
    select entry.item
    from jsonb_array_elements(p_items) with ordinality as entry(item, ord)
    order by lower(entry.item ->> 'novelId'), entry.ord
  loop
    begin
      select * into v_item from jsonb_to_record(v_entry) as item(
        "novelId" uuid, "chapterId" uuid, "paragraphIndex" int, percent real, "clientTs" timestamptz
      );
    exception when data_exception then
      continue;
    end;

    if v_item."novelId" is null or v_item."chapterId" is null
      or v_item."paragraphIndex" is null or v_item."paragraphIndex" < 0
      or v_item.percent is null or v_item.percent not between 0 and 1
      or v_item."clientTs" is null or not isfinite(v_item."clientTs") then
      continue;
    end if;

    perform 1
      from public.chapters c join public.novels n on n.id = c.novel_id
      where c.id = v_item."chapterId" and c.novel_id = v_item."novelId"
        and c.moderation_status = 'approved' and c.deleted_at is null
      for share of c, n;
    if not found or not private.library_novel_visible(p_actor, v_item."novelId") then
      continue;
    end if;

    -- The five-argument overload shares the timestamp clamp and atomic upsert.
    if api.save_progress(p_actor, v_item."chapterId", v_item."paragraphIndex", v_item.percent,
      v_item."clientTs") then
      v_synced := v_synced + 1;
    end if;
  end loop;

  return v_synced;
end
$$;

revoke all on function api.sync_history(uuid, jsonb) from public, anon, authenticated;
grant execute on function api.sync_history(uuid, jsonb) to service_role;
