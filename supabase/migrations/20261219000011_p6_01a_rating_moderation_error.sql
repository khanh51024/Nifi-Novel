-- Hide a rating after its current review fails automated moderation.
-- The original function verifies the snapshot and holds the rating lock until commit.
alter function api.record_auto_moderation_target(public.target_type, uuid, public.auto_decision, jsonb) set schema private;
revoke all on function private.record_auto_moderation_target(public.target_type, uuid, public.auto_decision, jsonb)
  from public, anon, authenticated, service_role;

create function api.record_auto_moderation_target(p_target_type public.target_type, p_target uuid,
  p_decision public.auto_decision, p_result jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text;
begin
  v_result := private.record_auto_moderation_target(p_target_type, p_target, p_decision, p_result);
  if p_target_type = 'rating' and p_decision in ('review', 'error') and v_result = 'manual' then
    update public.novel_ratings set moderation_status = 'pending'
    where id = p_target and moderation_status = 'approved';
  end if;
  return v_result;
end $$;

revoke all on function api.record_auto_moderation_target(public.target_type, uuid, public.auto_decision, jsonb)
  from public, anon, authenticated;
grant execute on function api.record_auto_moderation_target(public.target_type, uuid, public.auto_decision, jsonb)
  to service_role;
