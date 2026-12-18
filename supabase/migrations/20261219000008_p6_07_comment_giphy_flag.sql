alter function api.create_comment(uuid, uuid, uuid, uuid, text, jsonb, int, boolean, text)
  set schema private;
revoke execute on function private.create_comment(uuid, uuid, uuid, uuid, text, jsonb, int, boolean, text)
  from public, anon, authenticated, service_role;

create function api.create_comment(p_actor uuid, p_novel uuid, p_chapter uuid, p_parent uuid, p_body text,
  p_gif jsonb, p_sticker int, p_spoiler boolean, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_gif is not null and exists (
    select 1 from public.app_config
    where key = 'feature.giphy' and value = 'false'::jsonb
  ) then
    perform private.assert_active(p_actor);
    raise sqlstate 'PT400' using message = 'Tính năng gửi GIF đang tắt.', detail = 'gif';
  end if;
  return private.create_comment(p_actor, p_novel, p_chapter, p_parent, p_body,
    p_gif, p_sticker, p_spoiler, p_idempotency_key);
end $$;

revoke execute on function api.create_comment(uuid, uuid, uuid, uuid, text, jsonb, int, boolean, text)
  from public, anon, authenticated;
grant execute on function api.create_comment(uuid, uuid, uuid, uuid, text, jsonb, int, boolean, text)
  to service_role;
