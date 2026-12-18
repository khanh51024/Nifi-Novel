-- Keep owner deletion available on regular sessions. Staff override requires verified aal2.
create function api.delete_comment(p_actor uuid, p_comment uuid, p_staff_session boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.comments;
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  select * into c from public.comments where id = p_comment for update;
  if not found then return; end if;

  if c.user_id is distinct from p_actor and not private.owns_novel(p_actor, c.novel_id) then
    perform private.p4_assert_staff(p_actor, p_staff_session, true);
    insert into private.audit_log (actor_id, action, table_name, row_id)
    values (p_actor, 'DELETE_COMMENT', 'comments', p_comment::text);
  end if;
  if c.reply_count = 0 then
    delete from public.comments where id = p_comment;
  else
    update public.comments set deleted_at = now(), body = null, gif = null, sticker_id = null where id = p_comment;
  end if;
end $$;

create or replace function api.delete_comment(p_actor uuid, p_comment uuid)
returns void language sql security definer set search_path = '' as $$
  select api.delete_comment(p_actor, p_comment, false)
$$;

revoke all on function api.delete_comment(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function api.delete_comment(uuid, uuid, boolean) to service_role;
