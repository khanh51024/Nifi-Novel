-- Người dùng luôn xóa được hồ sơ dịch của mình, kể cả khi truyện đã bị ẩn hoặc gỡ.
-- Không báo truyện có tồn tại hay không: xóa hồ sơ không có cũng thành công như trước.
create or replace function api.delete_translation_profile(p_actor uuid, p_novel uuid, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('translation_profile_write:' || p_actor,
    private.config_int('rate.translation_profile_write_per_minute', 20), 60);
  perform pg_advisory_xact_lock(hashtextextended('translation_profile:' || p_actor, 0));
  delete from public.translation_profiles where (user_id, novel_id) = (p_actor, p_novel);
end $$;

revoke all on function api.delete_translation_profile(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function api.delete_translation_profile(uuid, uuid, boolean) to service_role;
