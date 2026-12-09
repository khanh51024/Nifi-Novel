-- A unique marker at Vietnamese midnight makes deduplication exact and concurrent-safe.
-- The existing rate_limit cleanup job removes these markers after two days.
create or replace function api.record_view(p_novel uuid, p_viewer_key text) returns boolean
language plpgsql security definer set search_path = '' as
$$
declare
  v_day date := private.vn_today();
begin
  perform 1 from public.novels where id = p_novel and moderation_status = 'approved'
    and deleted_at is null and not author_hidden for share;
  if not found then
    perform private.raise('PT404', 'Không tìm thấy truyện');
  end if;

  insert into private.rate_limit (key, window_start, hits)
  values ('view:' || p_novel || ':' || p_viewer_key, v_day::timestamp at time zone 'Asia/Ho_Chi_Minh', 1)
  on conflict (key, window_start) do nothing;
  if not found then return false; end if;

  update public.novel_stats set view_count = view_count + 1 where novel_id = p_novel;
  insert into public.novel_daily_stats as d (novel_id, day, views) values (p_novel, v_day, 1)
  on conflict (novel_id, day) do update set views = d.views + 1;
  return true;
end
$$;
